//! Platform-wide loyalty: 2 points per RM 1 paid (2% cashback), 100 points =
//! RM 1, so 1 point = 1 sen. Balances live on the customer; every change is
//! an append-only ledger row. Points are earned when an order completes and
//! reversed if it is later cancelled; redemptions at checkout are shop-funded
//! (they reduce the payable amount the shop's QR asks for).

use axum::{
    Json, Router,
    extract::{Query, State},
    http::HeaderMap,
    routing::get,
};
use serde_json::{Value, json};
use sqlx::Row;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    routes::public::customer_from_headers,
};

pub const POINTS_PER_RM: i64 = 2;
pub const POINTS_PER_SEN: i64 = 1; // redemption value: 1 point = 1 sen
/// Smallest redemption allowed at checkout (RM 0.10).
pub const MIN_REDEEM_POINTS: i64 = 10;

pub fn router() -> Router<AppState> {
    Router::new().route("/", get(my_loyalty))
}

/// Apply a signed delta to the balance and record it. Runs inside the
/// caller's transaction so money and points commit together.
pub async fn adjust<'e>(
    tx: &mut sqlx::Transaction<'e, sqlx::Postgres>,
    customer_id: i64,
    delta: i64,
    reason: &str,
    order_id: Option<&str>,
) -> ApiResult<()> {
    let balance: Option<i64> =
        sqlx::query_scalar("SELECT points_balance FROM customers WHERE id = $1 FOR UPDATE")
            .bind(customer_id)
            .fetch_optional(&mut **tx)
            .await?;
    let current = balance.ok_or_else(|| ApiError::not_found("Customer not found"))?;
    if current + delta < 0 {
        return Err(ApiError::invalid("Not enough loyalty points"));
    }
    sqlx::query("UPDATE customers SET points_balance = points_balance + $2 WHERE id = $1")
        .bind(customer_id)
        .bind(delta)
        .execute(&mut **tx)
        .await?;
    sqlx::query(
        "INSERT INTO loyalty_ledger (customer_id, delta, reason, order_id) VALUES ($1, $2, $3, $4)",
    )
    .bind(customer_id)
    .bind(delta)
    .bind(reason)
    .bind(order_id)
    .execute(tx.as_mut())
    .await?;
    Ok(())
}

/// Points earned for an order: 2 per RM 1 of the amount actually paid.
pub fn earned_for(payable_sen: i64) -> i64 {
    (payable_sen / 100) * POINTS_PER_RM
}

#[derive(serde::Deserialize)]
struct HistoryQuery {
    #[serde(default)]
    limit: Option<i64>,
}

/// GET /v1/loyalty — balance + recent ledger, for the signed-in customer.
async fn my_loyalty(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<HistoryQuery>,
) -> ApiResult<Json<Value>> {
    let customer_id =
        customer_from_headers(&state, &headers).ok_or_else(ApiError::unauthorized_customer)?;
    let limit = query.limit.unwrap_or(20).clamp(1, 100);
    let row = sqlx::query("SELECT name, email, points_balance FROM customers WHERE id = $1")
        .bind(customer_id)
        .fetch_optional(state.store.pool())
        .await?
        .ok_or_else(ApiError::unauthorized_customer)?;
    let balance: i64 = row.get("points_balance");
    let rows = sqlx::query(
        "SELECT l.delta, l.reason, l.created_at, o.code FROM loyalty_ledger l
         LEFT JOIN orders o ON o.id = l.order_id
         WHERE l.customer_id = $1 ORDER BY l.id DESC LIMIT $2",
    )
    .bind(customer_id)
    .bind(limit)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(json!({
        "name": row.get::<String, _>("name"),
        "email": row.get::<Option<String>, _>("email"),
        "balance": balance,
        "valueSen": balance, // 1 point = 1 sen
        "history": rows.iter().map(|r| json!({
            "delta": r.get::<i64, _>("delta"),
            "reason": r.get::<String, _>("reason"),
            "orderCode": r.get::<Option<String>, _>("code"),
            "createdAt": r.get::<i64, _>("created_at"),
        })).collect::<Vec<_>>(),
    })))
}
