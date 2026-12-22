//! Server-side basket. The cart lives in the database keyed by the signed-in
//! customer, so it survives reloads and devices and the backend owns price and
//! availability. A cart belongs to exactly one shop; switching shops replaces
//! the basket (the UI confirms first).

use axum::{Json, Router, extract::State, http::HeaderMap, routing::get};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Row;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    routes::{
        bundle::{self, Pick},
        public::customer_from_headers,
    },
};

pub fn router() -> Router<AppState> {
    Router::new().route("/", get(get_cart).put(set_cart).delete(clear_cart))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LineInput {
    #[serde(default)]
    product_id: i64,
    #[serde(default)]
    qty: i32,
    #[serde(default)]
    note: String,
    /// Set instead of `product_id` for a bundle line, together with `picks`.
    #[serde(default)]
    bundle_id: Option<i64>,
    #[serde(default)]
    picks: Vec<Pick>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CartInput {
    shop_id: i64,
    items: Vec<LineInput>,
}

/// Resolves the customer session or returns the sign-in error.
async fn require_customer(state: &AppState, headers: &HeaderMap) -> Result<i64, ApiError> {
    customer_from_headers(state, headers).ok_or_else(ApiError::unauthorized_customer)
}

/// Canonical cart JSON: joins products for current price/name/image, so a
/// sold-out or removed item simply disappears from the basket. Bundles are
/// priced again from their current rules and disappear the same way when the
/// picks no longer fit.
pub async fn cart_json(pool: &sqlx::PgPool, customer_id: i64) -> ApiResult<Value> {
    let rows = sqlx::query(
        "SELECT c.shop_id, c.product_id, c.qty, c.note, c.pos, p.name, p.price, p.image, p.is_available,
                s.slug AS shop_slug, s.name AS shop_name
         FROM cart_items c
         JOIN products p ON p.id = c.product_id
         JOIN shops s ON s.id = c.shop_id
         WHERE c.customer_id = $1
         ORDER BY c.pos, c.added_at",
    )
    .bind(customer_id)
    .fetch_all(pool)
    .await?;
    let mut shop_id: Option<i64> = None;
    let mut shop_slug = String::new();
    let mut shop_name = String::new();
    let mut lines = Vec::new();
    for row in rows {
        if !row.get::<bool, _>("is_available") {
            continue;
        }
        shop_id = Some(row.get("shop_id"));
        shop_slug = row.get("shop_slug");
        shop_name = row.get("shop_name");
        let qty: i32 = row.get("qty");
        let price: i32 = row.get("price");
        let line = json!({
            "productId": row.get::<i64, _>("product_id"),
            "name": row.get::<String, _>("name"),
            "price": price,
            "image": row.get::<Option<String>, _>("image"),
            "qty": qty,
            "note": row.get::<String, _>("note"),
        });
        lines.push((row.get::<i32, _>("pos"), line));
    }
    let rows = sqlx::query(
        "SELECT c.shop_id, c.bundle_id, c.qty, c.note, c.pos, c.picks::text AS picks,
                s.slug AS shop_slug, s.name AS shop_name
         FROM cart_bundles c JOIN shops s ON s.id = c.shop_id
         WHERE c.customer_id = $1 ORDER BY c.pos, c.id",
    )
    .bind(customer_id)
    .fetch_all(pool)
    .await?;
    if let Some(first) = rows.first() {
        // A basket belongs to one shop, so one menu covers every bundle.
        let shop: i64 = first.get("shop_id");
        let ids: Vec<i64> = rows.iter().map(|r| r.get("bundle_id")).collect();
        let mut conn = pool.acquire().await?;
        let bundles = bundle::load(&mut conn, shop, &ids).await?;
        let menu = bundle::menu(&mut conn, shop).await?;
        for row in &rows {
            let picks: Vec<Pick> =
                serde_json::from_str(&row.get::<String, _>("picks")).unwrap_or_default();
            let Some(b) = bundles.get(&row.get::<i64, _>("bundle_id")) else {
                continue;
            };
            let Ok(priced) = b.priced(&menu, &picks) else {
                continue;
            };
            shop_id = Some(shop);
            shop_slug = row.get("shop_slug");
            shop_name = row.get("shop_name");
            let line = json!({
                "bundleId": b.id,
                "picks": priced.picks,
                "name": b.name,
                "price": priced.price,
                "image": b.image,
                "qty": row.get::<i32, _>("qty"),
                "note": row.get::<String, _>("note"),
            });
            lines.push((row.get::<i32, _>("pos"), line));
        }
    }
    lines.sort_by_key(|(pos, _)| *pos);
    let lines: Vec<Value> = lines.into_iter().map(|(_, line)| line).collect();
    let subtotal: i64 = lines
        .iter()
        .map(|l| l["price"].as_i64().unwrap_or(0) * l["qty"].as_i64().unwrap_or(0))
        .sum();
    Ok(json!({
        "shopId": shop_id,
        "shopSlug": if shop_id.is_some() { shop_slug } else { String::new() },
        "shopName": if shop_id.is_some() { shop_name } else { String::new() },
        "lines": lines,
        "count": lines.iter().map(|l| l["qty"].as_i64().unwrap_or(0)).sum::<i64>(),
        "subtotal": subtotal,
    }))
}

async fn get_cart(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let customer_id = require_customer(&state, &headers).await?;
    Ok(Json(cart_json(state.store.pool(), customer_id).await?))
}

async fn clear(conn: &mut sqlx::PgConnection, customer_id: i64) -> ApiResult<()> {
    for table in ["cart_items", "cart_bundles"] {
        sqlx::query(&format!("DELETE FROM {table} WHERE customer_id = $1"))
            .bind(customer_id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// Replaces the whole basket. Validates every product against the shop and
/// against availability, so the browser cannot inject prices.
async fn set_cart(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<CartInput>,
) -> ApiResult<Json<Value>> {
    let customer_id = require_customer(&state, &headers).await?;
    if input.items.len() > 50 {
        return Err(ApiError::invalid("That is too many lines for one order"));
    }
    let mut tx = state.store.tx().await?;
    let shop = sqlx::query("SELECT id FROM shops WHERE id = $1")
        .bind(input.shop_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| ApiError::not_found("This cafe could not be found"))?;
    clear(&mut tx, customer_id).await?;
    let bundle_ids: Vec<i64> = input.items.iter().filter_map(|i| i.bundle_id).collect();
    let (bundles, menu) = if bundle_ids.is_empty() {
        Default::default()
    } else {
        (
            bundle::load(&mut tx, input.shop_id, &bundle_ids).await?,
            bundle::menu(&mut tx, input.shop_id).await?,
        )
    };
    for (pos, item) in (0i32..).zip(&input.items) {
        let qty = item.qty.clamp(0, 50);
        if qty == 0 {
            continue;
        }
        let note = item.note.trim().chars().take(200).collect::<String>();
        if let Some(id) = item.bundle_id {
            let b = bundles
                .get(&id)
                .ok_or_else(|| ApiError::invalid("A bundle is not on this shop's menu"))?;
            b.priced(&menu, &item.picks).map_err(ApiError::invalid)?;
            sqlx::query(
                "INSERT INTO cart_bundles (customer_id, shop_id, bundle_id, picks, qty, note, pos)
                 VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)",
            )
            .bind(customer_id)
            .bind(input.shop_id)
            .bind(id)
            .bind(serde_json::to_string(&item.picks).expect("serializable"))
            .bind(qty)
            .bind(&note)
            .bind(pos)
            .execute(&mut *tx)
            .await?;
            continue;
        }
        let ok = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM products WHERE id = $1 AND shop_id = $2 AND is_available)",
        )
        .bind(item.product_id)
        .bind(shop.get::<i64, _>("id"))
        .fetch_one(&mut *tx)
        .await?;
        if !ok {
            return Err(ApiError::invalid("A product is not on this shop's menu"));
        }
        sqlx::query(
            "INSERT INTO cart_items (customer_id, shop_id, product_id, qty, note, pos)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (customer_id, product_id, note) DO UPDATE SET qty = EXCLUDED.qty",
        )
        .bind(customer_id)
        .bind(input.shop_id)
        .bind(item.product_id)
        .bind(qty)
        .bind(&note)
        .bind(pos)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(Json(cart_json(state.store.pool(), customer_id).await?))
}

/// Clears the customer's basket.
async fn clear_cart(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let customer_id = require_customer(&state, &headers).await?;
    let mut tx = state.store.tx().await?;
    clear(&mut tx, customer_id).await?;
    tx.commit().await?;
    Ok(Json(cart_json(state.store.pool(), customer_id).await?))
}
