//! Super-admin console API. One shared key signs in (ADMIN_PASSWORD), every
//! seller, shop, product, order and customer on the platform is visible.
//! Disabled entirely when ADMIN_PASSWORD / ADMIN_TOKEN_SECRET are not set.

use axum::{
    Json, Router,
    extract::{Query, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::Response,
    routing::get,
    routing::post,
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Row;
use sqlx::postgres::PgRow;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    models::{self, ORDER_SELECT, PRODUCT_SELECT},
    now,
};

const VALID_STATUS: &[&str] = &["pending", "preparing", "ready", "completed", "cancelled"];

pub fn router(state: AppState) -> Router<AppState> {
    let protected = Router::new()
        .route("/overview", get(overview))
        .route("/shops", get(list_shops))
        .route("/orders", get(list_orders))
        .route("/products", get(list_products))
        .route("/customers", get(list_customers))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_admin));
    Router::new()
        .route("/auth/login", post(login))
        .merge(protected)
        .route_layer(middleware::from_fn_with_state(state, admin_enabled))
}

/// With no admin configured, the whole API is invisible.
async fn admin_enabled(State(state): State<AppState>, request: Request, next: Next) -> Response {
    if state.config.admin.is_none() {
        return axum::response::IntoResponse::into_response(ApiError::not_found("Not found"));
    }
    next.run(request).await
}

async fn require_admin(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let secret = state
        .config
        .admin
        .as_ref()
        .map(|a| a.token_secret.as_str())
        .unwrap_or("");
    let token = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("")
        .to_owned();
    if auth::verify_admin(&token, secret, now()) {
        next.run(request).await
    } else {
        axum::response::IntoResponse::into_response(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "Your admin session has expired. Sign in again.",
        ))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LoginInput {
    key: String,
}

/// Ten attempts per minute across the service: enough for a human, slow for
/// a script guessing keys.
async fn login(
    State(state): State<AppState>,
    Json(input): Json<LoginInput>,
) -> ApiResult<Json<Value>> {
    {
        let mut gate = state.admin_gate.lock().expect("admin gate");
        let minute = crate::now() / 60;
        if gate.0 != minute {
            *gate = (minute, 0);
        }
        gate.1 += 1;
        if gate.1 > 10 {
            return Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many attempts. Try again in a minute.",
            ));
        }
    }
    let admin = state
        .config
        .admin
        .as_ref()
        .ok_or_else(|| ApiError::not_found("Not found"))?;
    if !auth::safe_equal(input.key.trim(), &admin.password) {
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "That key is not valid.",
        ));
    }
    let token = auth::issue_admin(&admin.token_secret, now());
    Ok(Json(json!({
        "token": token,
        "expiresIn": auth::SESSION_SECONDS,
    })))
}

fn day_rows(rows: &[PgRow]) -> Vec<Value> {
    rows.iter()
        .map(|r| {
            json!({
                "day": r.get::<String, _>("day"),
                "revenue": r.get::<i64, _>("revenue"),
                "orders": r.get::<i64, _>("orders"),
            })
        })
        .collect()
}

async fn overview(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let pool = state.store.pool();
    let totals = sqlx::query(
        "SELECT
           (SELECT COUNT(*) FROM shops) AS shops,
           (SELECT COUNT(*) FROM sellers) AS sellers,
           (SELECT COUNT(*) FROM customers) AS customers,
           (SELECT COUNT(*) FROM products) AS products,
           (SELECT COUNT(*) FROM orders) AS orders,
           (SELECT COUNT(*) FROM orders WHERE status IN ('pending','preparing','ready')) AS active,
           (SELECT COUNT(*) FROM orders WHERE status = 'cancelled') AS cancelled,
           (SELECT COALESCE(SUM(total - points_discount), 0)::BIGINT FROM orders WHERE status = 'completed') AS revenue_all,
           (SELECT COALESCE(SUM(total - points_discount), 0)::BIGINT FROM orders
             WHERE status = 'completed' AND (to_timestamp(created_at) AT TIME ZONE $1)::date = (CURRENT_DATE)::date) AS revenue_today,
           (SELECT COALESCE(SUM(points_balance), 0)::BIGINT FROM customers) AS points_outstanding,
           (SELECT COALESCE(SUM(delta), 0)::BIGINT FROM loyalty_ledger WHERE reason = 'earned') AS points_issued,
           (SELECT COALESCE(-SUM(delta), 0)::BIGINT FROM loyalty_ledger WHERE reason = 'redeemed') AS points_redeemed",
    )
    .bind(&state.config.timezone)
    .fetch_one(pool)
    .await?;

    let week = sqlx::query(
        "SELECT d::date::text AS day,
           COALESCE(SUM(o.total - o.points_discount), 0)::BIGINT AS revenue,
           COUNT(o.id) AS orders
         FROM generate_series(CURRENT_DATE - 6, CURRENT_DATE, '1 day') d
         LEFT JOIN orders o ON o.status = 'completed'
           AND (to_timestamp(o.created_at) AT TIME ZONE $1)::date = d::date
         GROUP BY d ORDER BY d",
    )
    .bind(&state.config.timezone)
    .fetch_all(pool)
    .await?;

    let status_rows = sqlx::query("SELECT status, COUNT(*) AS n FROM orders GROUP BY status")
        .fetch_all(pool)
        .await?;

    let top = sqlx::query(
        "SELECT s.id, s.slug, s.name,
           COUNT(o.id) AS orders,
           COALESCE(SUM(o.total - o.points_discount) FILTER (WHERE o.status = 'completed'), 0)::BIGINT AS revenue
         FROM shops s LEFT JOIN orders o ON o.shop_id = s.id
         GROUP BY s.id ORDER BY revenue DESC, s.id LIMIT 5",
    )
    .fetch_all(pool)
    .await?;

    let recent_rows = sqlx::query(&format!(
        "{ORDER_SELECT} ORDER BY o.created_at DESC LIMIT 10"
    ))
    .fetch_all(pool)
    .await?;
    let recent = models::orders(pool, &recent_rows).await?;

    Ok(Json(json!({
        "totals": {
            "shops": totals.get::<i64, _>("shops"),
            "sellers": totals.get::<i64, _>("sellers"),
            "customers": totals.get::<i64, _>("customers"),
            "products": totals.get::<i64, _>("products"),
            "orders": totals.get::<i64, _>("orders"),
            "activeOrders": totals.get::<i64, _>("active"),
            "cancelledOrders": totals.get::<i64, _>("cancelled"),
            "revenueToday": totals.get::<i64, _>("revenue_today"),
            "revenueAll": totals.get::<i64, _>("revenue_all"),
            "pointsOutstanding": totals.get::<i64, _>("points_outstanding"),
            "pointsIssued": totals.get::<i64, _>("points_issued"),
            "pointsRedeemed": totals.get::<i64, _>("points_redeemed"),
        },
        "week": day_rows(&week),
        "byStatus": status_rows.iter().map(|r| json!({
            "status": r.get::<String, _>("status"),
            "count": r.get::<i64, _>("n"),
        })).collect::<Vec<_>>(),
        "topShops": top.iter().map(|r| json!({
            "id": r.get::<i64, _>("id"),
            "slug": r.get::<String, _>("slug"),
            "name": r.get::<String, _>("name"),
            "orders": r.get::<i64, _>("orders"),
            "revenue": r.get::<i64, _>("revenue"),
        })).collect::<Vec<_>>(),
        "recentOrders": recent,
    })))
}

async fn list_shops(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let rows = sqlx::query(
        "SELECT s.id, s.slug, s.name, s.is_open, s.created_at,
           se.name AS seller_name, se.email AS seller_email,
           (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id) AS product_count,
           (SELECT COUNT(*) FROM orders o WHERE o.shop_id = s.id) AS order_count,
           (SELECT COALESCE(SUM(o.total - o.points_discount), 0)::BIGINT FROM orders o
             WHERE o.shop_id = s.id AND o.status = 'completed') AS revenue
         FROM shops s LEFT JOIN sellers se ON se.id = s.seller_id
         ORDER BY revenue DESC, s.id",
    )
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(
        rows.iter()
            .map(|r| {
                json!({
                    "id": r.get::<i64, _>("id"),
                    "slug": r.get::<String, _>("slug"),
                    "name": r.get::<String, _>("name"),
                    "isOpen": r.get::<bool, _>("is_open"),
                    "sellerName": r.get::<Option<String>, _>("seller_name"),
                    "sellerEmail": r.get::<Option<String>, _>("seller_email"),
                    "productCount": r.get::<i64, _>("product_count"),
                    "orderCount": r.get::<i64, _>("order_count"),
                    "revenue": r.get::<i64, _>("revenue"),
                    "createdAt": r.get::<i64, _>("created_at"),
                })
            })
            .collect::<Vec<_>>(),
    )))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OrdersQuery {
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    shop_id: Option<i64>,
    #[serde(default)]
    q: Option<String>,
}

async fn list_orders(
    State(state): State<AppState>,
    Query(query): Query<OrdersQuery>,
) -> ApiResult<Json<Value>> {
    let status = query.status.filter(|s| s != "all");
    if status
        .as_ref()
        .is_some_and(|s| !VALID_STATUS.contains(&s.as_str()))
    {
        return Err(ApiError::invalid("Unknown order status"));
    }
    let q = query
        .q
        .map(|v| v.trim().chars().take(80).collect::<String>())
        .filter(|v| !v.is_empty());
    let mut sql = sqlx::QueryBuilder::new(format!("{ORDER_SELECT} WHERE 1=1"));
    if let Some(s) = &status {
        sql.push(" AND o.status = ");
        sql.push_bind(s);
    }
    if let Some(id) = query.shop_id {
        sql.push(" AND o.shop_id = ");
        sql.push_bind(id);
    }
    if let Some(term) = &q {
        let like = format!("%{term}%");
        sql.push(" AND (o.code ILIKE ").push_bind(like.clone());
        sql.push(" OR o.customer_name ILIKE ")
            .push_bind(like.clone());
        sql.push(" OR o.customer_phone ILIKE ").push_bind(like);
        sql.push(")");
    }
    sql.push(" ORDER BY o.created_at DESC LIMIT 100");
    let rows = sql.build().fetch_all(state.store.pool()).await?;
    Ok(Json(Value::Array(
        models::orders(state.store.pool(), &rows).await?,
    )))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProductsQuery {
    #[serde(default)]
    shop_id: Option<i64>,
    #[serde(default)]
    q: Option<String>,
}

async fn list_products(
    State(state): State<AppState>,
    Query(query): Query<ProductsQuery>,
) -> ApiResult<Json<Value>> {
    let q = query
        .q
        .map(|v| v.trim().chars().take(80).collect::<String>())
        .filter(|v| !v.is_empty());
    let mut sql = sqlx::QueryBuilder::new(format!("{PRODUCT_SELECT} WHERE 1=1"));
    if let Some(id) = query.shop_id {
        sql.push(" AND p.shop_id = ");
        sql.push_bind(id);
    }
    if let Some(term) = &q {
        sql.push(" AND p.name ILIKE ");
        sql.push_bind(format!("%{term}%"));
    }
    sql.push(" ORDER BY p.id DESC LIMIT 200");
    let rows = sql.build().fetch_all(state.store.pool()).await?;
    Ok(Json(Value::Array(
        rows.iter().map(models::product).collect::<Vec<_>>(),
    )))
}

#[derive(Deserialize)]
struct CustomersQuery {
    #[serde(default)]
    q: Option<String>,
}

async fn list_customers(
    State(state): State<AppState>,
    Query(query): Query<CustomersQuery>,
) -> ApiResult<Json<Value>> {
    let q = query
        .q
        .map(|v| v.trim().chars().take(80).collect::<String>())
        .filter(|v| !v.is_empty());
    let mut sql = sqlx::QueryBuilder::new(
        "SELECT c.id, c.name, c.email, c.points_balance, c.created_at,
           (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS orders,
           (SELECT COALESCE(SUM(o.total - o.points_discount), 0)::BIGINT FROM orders o
             WHERE o.customer_id = c.id AND o.status = 'completed') AS spent
         FROM customers c WHERE 1=1",
    );
    if let Some(term) = &q {
        let like = format!("%{term}%");
        sql.push(" AND (c.name ILIKE ").push_bind(like.clone());
        sql.push(" OR c.email ILIKE ").push_bind(like);
        sql.push(")");
    }
    sql.push(" ORDER BY c.points_balance DESC, c.id DESC LIMIT 200");
    let rows = sql.build().fetch_all(state.store.pool()).await?;
    Ok(Json(Value::Array(
        rows.iter()
            .map(|r| {
                json!({
                    "id": r.get::<i64, _>("id"),
                    "name": r.get::<String, _>("name"),
                    "email": r.get::<Option<String>, _>("email"),
                    "pointsBalance": r.get::<i64, _>("points_balance"),
                    "orders": r.get::<i64, _>("orders"),
                    "spent": r.get::<i64, _>("spent"),
                    "createdAt": r.get::<i64, _>("created_at"),
                })
            })
            .collect::<Vec<_>>(),
    )))
}
