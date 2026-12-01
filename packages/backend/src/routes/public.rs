use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Multipart, Path, Query, State},
    http::StatusCode,
    routing::{get, post},
};
use rand::Rng;
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Row;
use std::collections::HashMap;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    models::{self, ORDER_SELECT, PRODUCT_SELECT, SHOP_COLUMNS},
};

const MAX_RECEIPT_BYTES: usize = 5 * 1024 * 1024;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/shops", get(list_shops))
        .route("/shops/{slug}", get(shop_detail))
        .route("/products", get(list_products))
        .route("/orders", get(list_orders).post(create_order))
        .route("/orders/{id}", get(order_detail))
        .route(
            "/receipts",
            post(create_receipt).layer(DefaultBodyLimit::max(MAX_RECEIPT_BYTES + 64 * 1024)),
        )
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(default)]
    q: String,
    #[serde(default)]
    featured: Option<String>,
    #[serde(default)]
    limit: Option<i64>,
}

async fn list_shops(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    let q = query.q.trim().chars().take(80).collect::<String>();
    let like = format!("%{q}%");
    let rows = sqlx::query(&format!(
        "SELECT {SHOP_COLUMNS}, (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id AND p.is_available) AS product_count
         FROM shops s
         WHERE $1 = '' OR s.name ILIKE $2 OR s.tagline ILIKE $2
            OR EXISTS (SELECT 1 FROM products p WHERE p.shop_id = s.id AND p.name ILIKE $2)
         ORDER BY s.is_open DESC, s.rating DESC, s.name"
    ))
    .bind(&q)
    .bind(&like)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(rows.iter().map(models::shop).collect())))
}

async fn shop_detail(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<Value>> {
    let mut tx = state.store.tx().await?;
    let row = sqlx::query(&format!(
        "SELECT {SHOP_COLUMNS} FROM shops s WHERE s.slug = $1"
    ))
    .bind(&slug)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| ApiError::not_found("This cafe could not be found"))?;
    let id: i64 = row.get("id");
    let categories = sqlx::query(
        "SELECT id, shop_id, name, sort FROM categories WHERE shop_id = $1 ORDER BY sort, id",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    let products = sqlx::query(&format!(
        "{PRODUCT_SELECT} WHERE p.shop_id = $1 ORDER BY p.is_available DESC, p.id"
    ))
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    let mut shop = models::shop(&row);
    shop["categories"] = categories.iter().map(models::category).collect();
    shop["products"] = products.iter().map(models::product).collect();
    tx.commit().await?;
    Ok(Json(shop))
}

async fn list_products(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    let q = query.q.trim().chars().take(80).collect::<String>();
    let featured = query.featured.as_deref() == Some("1");
    let limit = query.limit.unwrap_or(40).clamp(1, 100);
    let like = format!("%{q}%");
    let rows = sqlx::query(&format!(
        "{PRODUCT_SELECT}
         WHERE p.is_available AND s.is_open
           AND ($1 = FALSE OR p.is_featured)
           AND ($2 = '' OR p.name ILIKE $3 OR p.description ILIKE $3 OR c.name ILIKE $3)
         ORDER BY p.is_featured DESC, p.id DESC LIMIT $4"
    ))
    .bind(featured)
    .bind(&q)
    .bind(&like)
    .bind(limit)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(
        rows.iter().map(models::product).collect(),
    )))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OrderInput {
    shop_id: i64,
    customer_name: String,
    customer_phone: String,
    #[serde(rename = "type")]
    order_type: String,
    #[serde(default)]
    table_no: Option<String>,
    #[serde(default)]
    delivery_address: Option<String>,
    #[serde(default)]
    payment_proof: Option<String>,
    #[serde(default)]
    note: String,
    items: Vec<OrderItemInput>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OrderItemInput {
    product_id: i64,
    qty: i32,
    #[serde(default)]
    note: String,
}

fn new_order_id() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::thread_rng();
    let code: String = (0..6)
        .map(|_| ALPHABET[rng.gen_range(0..ALPHABET.len())] as char)
        .collect();
    format!("CF-{code}")
}

async fn create_order(
    State(state): State<AppState>,
    Json(input): Json<OrderInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let name = models::text(&input.customer_name, "Name", 80, true)?;
    let phone = models::text(&input.customer_phone, "Phone number", 20, true)?;
    if phone.chars().filter(char::is_ascii_digit).count() < 7 {
        return Err(ApiError::invalid("Phone number looks too short"));
    }
    let note = models::text(&input.note, "Note", 300, false)?;
    let table_no = match input.order_type.as_str() {
        "pickup" | "delivery" => None,
        "dine_in" => Some(models::text(
            input.table_no.as_deref().unwrap_or(""),
            "Table number",
            10,
            true,
        )?),
        _ => return Err(ApiError::invalid("Choose delivery, pickup or dine-in")),
    };
    let delivery_address = match input.order_type.as_str() {
        "delivery" => Some(models::text(
            input.delivery_address.as_deref().unwrap_or(""),
            "Delivery address",
            200,
            true,
        )?),
        _ => None,
    };
    // A receipt is always a file the customer just uploaded through
    // /v1/receipts; https links are not accepted for payment proofs.
    let payment_proof = match input.payment_proof.as_deref() {
        None => None,
        Some(v) => {
            let v = v.trim();
            if v.starts_with("/uploads/") && !v.contains("..") {
                Some(v.to_owned())
            } else {
                return Err(ApiError::invalid(
                    "Payment receipt must be a file you just uploaded",
                ));
            }
        }
    };
    if input.items.is_empty() {
        return Err(ApiError::invalid("Your basket is empty"));
    }
    if input.items.len() > 50 {
        return Err(ApiError::invalid("That is too many lines for one order"));
    }
    let mut items = Vec::with_capacity(input.items.len());
    for item in input.items {
        if !(1..=50).contains(&item.qty) {
            return Err(ApiError::invalid("Quantity must be between 1 and 50"));
        }
        items.push((
            item.product_id,
            item.qty,
            models::text(&item.note, "Item note", 200, false)?,
        ));
    }
    let shop_id = input.shop_id;
    let order_type = input.order_type;
    let mut tx = state.store.tx().await?;
    let shop = sqlx::query("SELECT name, is_open FROM shops WHERE id = $1 FOR SHARE")
        .bind(shop_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| ApiError::not_found("This cafe could not be found"))?;
    if !shop.get::<bool, _>("is_open") {
        return Err(ApiError::conflict(format!(
            "{} is closed right now",
            shop.get::<String, _>("name")
        )));
    }
    let ids: Vec<i64> = items.iter().map(|i| i.0).collect();
    let products: HashMap<i64, (String, i32, Option<String>, bool)> = sqlx::query(
        "SELECT id, name, price, image, is_available FROM products WHERE shop_id = $1 AND id = ANY($2)",
    )
    .bind(shop_id)
    .bind(&ids)
    .fetch_all(&mut *tx)
    .await?
    .iter()
    .map(|r| {
        (
            r.get("id"),
            (
                r.get("name"),
                r.get("price"),
                r.get("image"),
                r.get("is_available"),
            ),
        )
    })
    .collect();
    let mut subtotal: i64 = 0;
    for (id, qty, _) in &items {
        let (name, price, _, available) = products
            .get(id)
            .ok_or_else(|| ApiError::conflict("An item in your basket is no longer on the menu"))?;
        if !available {
            return Err(ApiError::conflict(format!("{name} is sold out")));
        }
        subtotal += i64::from(*price) * i64::from(*qty);
    }
    let subtotal =
        i32::try_from(subtotal).map_err(|_| ApiError::invalid("Order total is too large"))?;
    let total = subtotal;
    let id = new_order_id();
    let payment_submitted_at = payment_proof.as_ref().map(|_| crate::now());
    sqlx::query(
        "INSERT INTO orders (id, shop_id, customer_name, customer_phone, order_type, table_no, delivery_address, note, subtotal, total, payment_proof, payment_submitted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
    )
    .bind(&id)
    .bind(shop_id)
    .bind(&name)
    .bind(&phone)
    .bind(&order_type)
    .bind(&table_no)
    .bind(&delivery_address)
    .bind(&note)
    .bind(subtotal)
    .bind(total)
    .bind(&payment_proof)
    .bind(payment_submitted_at)
    .execute(&mut *tx)
    .await?;
    for (product_id, qty, item_note) in &items {
        let (pname, price, image, _) = &products[product_id];
        sqlx::query(
            "INSERT INTO order_items (order_id, product_id, name, image, price, qty, note) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(&id)
        .bind(product_id)
        .bind(pname)
        .bind(image)
        .bind(price)
        .bind(qty)
        .bind(item_note)
        .execute(&mut *tx)
        .await?;
    }
    let rows = sqlx::query(&format!("{ORDER_SELECT} WHERE o.id = $1"))
        .bind(&id)
        .fetch_all(&mut *tx)
        .await?;
    let order = models::orders(tx.as_mut(), &rows).await?.remove(0);
    tx.commit().await?;
    tracing::info!(order = %order["id"], "order placed");
    Ok((StatusCode::CREATED, Json(order)))
}

#[derive(Deserialize)]
struct IdsQuery {
    #[serde(default)]
    ids: String,
}

async fn list_orders(
    State(state): State<AppState>,
    Query(query): Query<IdsQuery>,
) -> ApiResult<Json<Value>> {
    let ids: Vec<String> = query
        .ids
        .split(',')
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty() && s.len() <= 20)
        .take(50)
        .collect();
    if ids.is_empty() {
        return Ok(Json(json!([])));
    }
    let rows = sqlx::query(&format!(
        "{ORDER_SELECT} WHERE o.id = ANY($1) ORDER BY o.created_at DESC"
    ))
    .bind(&ids)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(
        models::orders(state.store.pool(), &rows).await?,
    )))
}

async fn order_detail(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<Json<Value>> {
    let rows = sqlx::query(&format!("{ORDER_SELECT} WHERE o.id = $1"))
        .bind(&id)
        .fetch_all(state.store.pool())
        .await?;
    models::orders(state.store.pool(), &rows)
        .await?
        .pop()
        .map(Json)
        .ok_or_else(|| ApiError::not_found("Order not found"))
}

/// Payment receipts are PNG, JPG, WebP, GIF or PDF by magic bytes, capped at
/// 5 MB. They always land on the local uploads volume (never the public CDN)
/// and are served through the apps' /uploads proxy.
fn receipt_extension(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0xFF, 0xD8, 0xFF, ..] => Some("jpg"),
        [0x89, b'P', b'N', b'G', ..] => Some("png"),
        [b'G', b'I', b'F', b'8', ..] => Some("gif"),
        [
            b'R',
            b'I',
            b'F',
            b'F',
            _,
            _,
            _,
            _,
            b'W',
            b'E',
            b'B',
            b'P',
            ..,
        ] => Some("webp"),
        [b'%', b'P', b'D', b'F', ..] => Some("pdf"),
        _ => None,
    }
}

async fn create_receipt(
    State(state): State<AppState>,
    mut form: Multipart,
) -> ApiResult<(StatusCode, Json<Value>)> {
    {
        // Twenty receipts per minute across the whole service.
        let mut gate = state.receipt_gate.lock().expect("receipt gate");
        let minute = crate::now() / 60;
        if gate.0 != minute {
            *gate = (minute, 0);
        }
        gate.1 += 1;
        if gate.1 > 20 {
            return Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many uploads right now. Try again in a minute.",
            ));
        }
    }
    while let Some(field) = form
        .next_field()
        .await
        .map_err(|_| ApiError::invalid("Could not read the upload"))?
    {
        if field.name() != Some("file") {
            continue;
        }
        let bytes = field.bytes().await.map_err(|_| {
            ApiError::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Receipt must be 5 MB or smaller",
            )
        })?;
        if bytes.len() > MAX_RECEIPT_BYTES {
            return Err(ApiError::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Receipt must be 5 MB or smaller",
            ));
        }
        let ext = receipt_extension(&bytes)
            .ok_or_else(|| ApiError::invalid("Attach a PNG, JPG, WebP, GIF or PDF receipt"))?;
        let name = format!("{}.{ext}", uuid::Uuid::new_v4());
        tokio::fs::write(state.config.upload_dir.join(&name), &bytes)
            .await
            .map_err(|error| {
                tracing::error!(%error, "could not save receipt");
                ApiError::new(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not save the receipt",
                )
            })?;
        return Ok((
            StatusCode::CREATED,
            Json(json!({ "url": format!("/uploads/{name}") })),
        ));
    }
    Err(ApiError::invalid("Choose a receipt to upload"))
}
