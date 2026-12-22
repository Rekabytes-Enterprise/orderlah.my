use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Multipart, Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use rand::Rng;
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Row;
use std::collections::HashMap;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    models::{self, ORDER_SELECT, PRODUCT_SELECT, SHOP_COLUMNS},
    now,
    routes::bundle,
};

const MAX_RECEIPT_BYTES: usize = 5 * 1024 * 1024;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/shops", get(list_shops))
        .route("/shops/{slug}", get(shop_detail))
        .route("/districts", get(list_districts))
        .route("/products", get(list_products))
        .route("/orders", get(list_orders).post(create_order))
        .route("/orders/{id}", get(order_detail))
        .route("/orders/{id}/events", get(super::events::order_events))
        .nest("/cart", super::cart::router())
        .route(
            "/receipts",
            post(create_receipt).layer(DefaultBodyLimit::max(MAX_RECEIPT_BYTES + 64 * 1024)),
        )
        .nest("/vouchers", super::voucher::router())
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(default)]
    q: String,
    #[serde(default)]
    featured: Option<String>,
    #[serde(default)]
    limit: Option<i64>,
    #[serde(default)]
    district: Option<String>,
}

async fn list_shops(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    let q = query.q.trim().chars().take(80).collect::<String>();
    let district = query
        .district
        .map(|d| d.trim().chars().take(60).collect::<String>())
        .unwrap_or_default();
    let like = format!("%{q}%");
    let rows = sqlx::query(&format!(
        "SELECT {SHOP_COLUMNS}, (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id AND p.is_available) AS product_count
         FROM shops s
         WHERE ($3 = '' OR s.district = $3)
            AND ($1 = '' OR s.name ILIKE $2 OR s.tagline ILIKE $2 OR s.district ILIKE $2
               OR EXISTS (SELECT 1 FROM products p WHERE p.shop_id = s.id AND p.name ILIKE $2))
         ORDER BY s.is_open DESC, s.rating DESC, s.name"
    ))
    .bind(&q)
    .bind(&like)
    .bind(&district)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(rows.iter().map(models::shop).collect())))
}

async fn list_districts(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let rows = sqlx::query_scalar::<_, String>(
        "SELECT DISTINCT district FROM shops WHERE district <> '' ORDER BY district",
    )
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(
        rows.into_iter().map(Value::String).collect(),
    )))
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
    let bundles = sqlx::query(&format!(
        "{} WHERE b.shop_id = $1 AND b.is_available ORDER BY b.id",
        bundle::BUNDLE_SELECT
    ))
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    // Vouchers the customer can still use right now: active, in date, uses
    // left. Terms only — no counters or per-customer data leak.
    let vouchers = sqlx::query(
        "SELECT code, kind, value, cap, min_spend, valid_to FROM vouchers
         WHERE shop_id = $1 AND is_active
           AND (valid_from IS NULL OR valid_from <= $2)
           AND (valid_to IS NULL OR valid_to >= $2)
           AND (max_uses IS NULL OR used < max_uses)
         ORDER BY created_at DESC LIMIT 5",
    )
    .bind(id)
    .bind(now())
    .fetch_all(&mut *tx)
    .await?;
    let mut shop = models::shop(&row);
    shop["categories"] = categories.iter().map(models::category).collect();
    shop["products"] = products.iter().map(models::product).collect();
    shop["bundles"] = bundles.iter().map(bundle::bundle_json).collect();
    shop["vouchers"] = vouchers
        .iter()
        .map(|r| {
            json!({
                "code": r.get::<String, _>("code"),
                "kind": r.get::<String, _>("kind"),
                "value": r.get::<i32, _>("value"),
                "cap": r.get::<Option<i32>, _>("cap"),
                "minSpend": r.get::<i32, _>("min_spend"),
                "validTo": r.get::<Option<i64>, _>("valid_to"),
            })
        })
        .collect();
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
    points_to_use: i64,
    #[serde(default)]
    voucher: Option<String>,
    #[serde(default)]
    note: String,
    items: Vec<OrderItemInput>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OrderItemInput {
    /// Exactly one of `product_id` and `bundle_id`; `picks` go with a bundle.
    #[serde(default)]
    product_id: Option<i64>,
    #[serde(default)]
    bundle_id: Option<i64>,
    #[serde(default)]
    picks: Vec<bundle::Pick>,
    qty: i32,
    #[serde(default)]
    note: String,
}

/// One order line with the name and price it is sold at.
struct PricedLine {
    product_id: Option<i64>,
    bundle_id: Option<i64>,
    name: String,
    image: Option<String>,
    price: i32,
    qty: i32,
    note: String,
    picks: String,
}

fn new_order_id() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::thread_rng();
    let code: String = (0..6)
        .map(|_| ALPHABET[rng.gen_range(0..ALPHABET.len())] as char)
        .collect();
    format!("CF-{code}")
}

/// Prefix for a shop's order codes: first letter of the first two slug words,
/// or the first two letters when there is only one. rekabytes -> RE,
/// kiutt-cafe -> KC.
fn code_prefix(slug: &str) -> String {
    let words: Vec<String> = slug
        .to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| w.to_owned())
        .collect();
    let letters: String = match words.as_slice() {
        [] => "OR".into(),
        [one] => one.chars().take(2).collect(),
        [first, second, ..] => {
            format!(
                "{}{}",
                first.chars().next().unwrap_or('o'),
                second.chars().next().unwrap_or('x')
            )
        }
    };
    letters.chars().take(2).collect::<String>().to_uppercase()
}

/// Resolves a customer session token from the Authorization header, if any.
pub fn customer_from_headers(state: &AppState, headers: &HeaderMap) -> Option<i64> {
    let secret = state.config.shop.as_ref()?.token_secret.clone();
    let token = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("");
    auth::verify_customer(token, &secret, now())
}

async fn create_order(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(input): Json<OrderInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    // Customers sign in with Reka Bytes once configured; anonymous orders
    // remain only as a development fallback.
    let customer_id = if state.config.reka_web.is_some() {
        Some(customer_from_headers(&state, &headers).ok_or_else(ApiError::unauthorized_customer)?)
    } else {
        customer_from_headers(&state, &headers)
    };
    let name = models::text(&input.customer_name, "Name", 80, true)?;
    let phone = models::text(&input.customer_phone, "Phone number", 20, true)?;
    if phone.chars().filter(char::is_ascii_digit).count() < 7 {
        return Err(ApiError::invalid("Phone number looks too short"));
    }
    let note = models::text(&input.note, "Note", 300, false)?;
    if !["delivery", "pickup", "dine_in"].contains(&input.order_type.as_str()) {
        return Err(ApiError::invalid("Unknown order option"));
    }
    let table_no = if input.order_type == "dine_in" {
        Some(models::text(
            input.table_no.as_deref().unwrap_or(""),
            "Table number",
            20,
            true,
        )?)
    } else {
        None
    };
    let address_given = models::text(
        input.delivery_address.as_deref().unwrap_or(""),
        "Delivery address",
        200,
        false,
    )?;
    // QR payment is the flow: the receipt the customer attached at checkout
    // is mandatory so the seller can confirm against it.
    let payment_proof = match input.payment_proof.as_deref() {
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
        None => return Err(ApiError::invalid("Attach your payment receipt to order")),
    };
    if input.items.is_empty() {
        return Err(ApiError::invalid("Your basket is empty"));
    }
    if input.items.len() > 50 {
        return Err(ApiError::invalid("That is too many lines for one order"));
    }
    let mut items = input.items;
    for item in &mut items {
        if !(1..=50).contains(&item.qty) {
            return Err(ApiError::invalid("Quantity must be between 1 and 50"));
        }
        if item.product_id.is_some() == item.bundle_id.is_some() {
            return Err(ApiError::invalid(
                "Each line needs either a product or a bundle",
            ));
        }
        item.note = models::text(&item.note, "Item note", 200, false)?;
    }
    let shop_id = input.shop_id;
    let order_type = input.order_type;
    let mut tx = state.store.tx().await?;
    let shop = sqlx::query(
        "SELECT name, is_open, slug, payment_qr, next_order_no, seller_id, accepts_delivery, accepts_pickup, accepts_dine_in FROM shops WHERE id = $1 FOR UPDATE",
    )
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
    if shop.get::<Option<String>, _>("payment_qr").is_none() {
        return Err(ApiError::conflict(format!(
            "{} has not set up a payment QR yet",
            shop.get::<String, _>("name")
        )));
    }
    // The shop decides which ways to order it actually offers.
    let accepts = match order_type.as_str() {
        "delivery" => shop.get::<bool, _>("accepts_delivery"),
        "pickup" => shop.get::<bool, _>("accepts_pickup"),
        _ => shop.get::<bool, _>("accepts_dine_in"),
    };
    if !accepts {
        return Err(ApiError::conflict(format!(
            "{} does not offer this option",
            shop.get::<String, _>("name")
        )));
    }
    let delivery_address = match order_type.as_str() {
        "delivery" => {
            if address_given.is_empty() {
                return Err(ApiError::invalid("Enter a delivery address"));
            }
            Some(address_given)
        }
        _ => None,
    };
    let ids: Vec<i64> = items.iter().filter_map(|i| i.product_id).collect();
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
    let bundle_ids: Vec<i64> = items.iter().filter_map(|i| i.bundle_id).collect();
    let (bundles, menu) = if bundle_ids.is_empty() {
        Default::default()
    } else {
        (
            bundle::load(&mut tx, shop_id, &bundle_ids).await?,
            bundle::menu(&mut tx, shop_id).await?,
        )
    };
    let mut lines = Vec::with_capacity(items.len());
    for item in items {
        let gone = || ApiError::conflict("An item in your basket is no longer on the menu");
        let (name, image, price, picks) = if let Some(id) = item.bundle_id {
            let b = bundles.get(&id).ok_or_else(gone)?;
            let priced = b.priced(&menu, &item.picks).map_err(ApiError::conflict)?;
            let picks = serde_json::to_string(&priced.picks).expect("serializable");
            (b.name.clone(), b.image.clone(), priced.price, picks)
        } else {
            let (name, price, image, available) = item
                .product_id
                .and_then(|id| products.get(&id))
                .ok_or_else(gone)?;
            if !available {
                return Err(ApiError::conflict(format!("{name} is sold out")));
            }
            (name.clone(), image.clone(), *price, "[]".to_owned())
        };
        lines.push(PricedLine {
            product_id: item.product_id,
            bundle_id: item.bundle_id,
            name,
            image,
            price,
            qty: item.qty,
            note: item.note,
            picks,
        });
    }
    let subtotal: i64 = lines
        .iter()
        .map(|l| i64::from(l.price) * i64::from(l.qty))
        .sum();
    let subtotal =
        i32::try_from(subtotal).map_err(|_| ApiError::invalid("Order total is too large"))?;
    let total = subtotal;

    // Voucher first; cashback then applies to the remainder. Checked inside
    // the transaction with the voucher row locked, so uses cannot race past
    // the limit.
    let voucher = match input
        .voucher
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        None => None,
        Some(code) => {
            Some(super::voucher::check(&mut tx, shop_id, code, subtotal, customer_id, true).await?)
        }
    };
    let voucher_discount = voucher.as_ref().map(|v| v.discount).unwrap_or(0);

    // Loyalty redemption: any amount from the minimum up, capped by the
    // remaining total after the voucher, and only with a customer session.
    let points_to_use = input.points_to_use;
    if points_to_use < 0 || (points_to_use > 0 && points_to_use < super::loyalty::MIN_REDEEM_POINTS)
    {
        return Err(ApiError::invalid(format!(
            "Redeem at least {} points (RM 0.10)",
            super::loyalty::MIN_REDEEM_POINTS
        )));
    }
    if points_to_use > 0 && customer_id.is_none() {
        return Err(ApiError::unauthorized_customer());
    }
    if points_to_use > i64::from(total) - i64::from(voucher_discount) {
        return Err(ApiError::invalid(
            "You cannot redeem more points than the remaining total",
        ));
    }
    let points_discount = points_to_use as i32; // 1 point = 1 sen
    let id = new_order_id();
    let payment_submitted_at = crate::now();

    // Per-shop sequential code, RE0001 style. A prefix clash with another
    // shop (same two letters) just advances the counter.
    let prefix = code_prefix(&shop.get::<String, _>("slug"));
    let mut seq: i64 = shop.get::<i64, _>("next_order_no");
    let mut code = String::new();
    for _ in 0..64 {
        let candidate = format!("{prefix}{seq:04}");
        let taken =
            sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT 1 FROM orders WHERE code = $1)")
                .bind(&candidate)
                .fetch_one(&mut *tx)
                .await?;
        if !taken {
            code = candidate;
            break;
        }
        seq += 1;
    }
    if code.is_empty() {
        return Err(ApiError::conflict(
            "Order codes are exhausted for this shop",
        ));
    }
    sqlx::query("UPDATE shops SET next_order_no = $2 WHERE id = $1")
        .bind(shop_id)
        .bind(seq + 1)
        .execute(&mut *tx)
        .await?;

    sqlx::query(
        "INSERT INTO orders (id, code, shop_id, customer_name, customer_phone, order_type, table_no, delivery_address, note, subtotal, total, payment_proof, payment_submitted_at, customer_id, points_used, points_discount, voucher_code, voucher_discount)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)",
    )
    .bind(&id)
    .bind(&code)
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
    .bind(customer_id)
    .bind(points_to_use)
    .bind(points_discount)
    .bind(voucher.as_ref().map(|v| v.code.clone()))
    .bind(voucher_discount)
    .execute(&mut *tx)
    .await?;
    if let Some(v) = &voucher {
        sqlx::query("UPDATE vouchers SET used = used + 1 WHERE id = $1")
            .bind(v.id)
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "INSERT INTO voucher_redemptions (voucher_id, order_id, customer_id, discount) VALUES ($1, $2, $3, $4)",
        )
        .bind(v.id)
        .bind(&id)
        .bind(customer_id)
        .bind(v.discount)
        .execute(&mut *tx)
        .await?;
    }
    if points_to_use > 0 {
        super::loyalty::adjust(
            &mut tx,
            customer_id.expect("checked above"),
            -points_to_use,
            "redeemed",
            Some(&id),
        )
        .await?;
    }
    for line in &lines {
        sqlx::query(
            "INSERT INTO order_items (order_id, product_id, bundle_id, name, image, price, qty, note, picks)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)",
        )
        .bind(&id)
        .bind(line.product_id)
        .bind(line.bundle_id)
        .bind(&line.name)
        .bind(&line.image)
        .bind(line.price)
        .bind(line.qty)
        .bind(&line.note)
        .bind(&line.picks)
        .execute(&mut *tx)
        .await?;
    }
    let rows = sqlx::query(&format!("{ORDER_SELECT} WHERE o.id = $1"))
        .bind(&id)
        .fetch_all(&mut *tx)
        .await?;
    let order = models::orders(tx.as_mut(), &rows).await?.remove(0);
    tx.commit().await?;
    state.publish_order(
        order["shopId"].as_i64().unwrap_or(0),
        order["id"].as_str().unwrap_or(""),
    );
    // Seller alert, off the request path: push to every device that opted
    // in for this shop's owner. Silent when push is not configured.
    if let Some(push) = state.config.push.clone() {
        let pool = state.store.pool().clone();
        let seller_id: i64 = shop.get("seller_id");
        let shop_name: String = shop.get("name");
        let code = order["code"].as_str().unwrap_or("").to_owned();
        let order_type = order["type"].as_str().unwrap_or("").to_owned();
        let payable = i64::from(order["payable"].as_i64().unwrap_or(0) as i32);
        tokio::spawn(async move {
            super::push::send_new_order(
                &pool,
                &push,
                seller_id,
                &shop_name,
                &code,
                payable,
                &order_type,
            )
            .await;
        });
    }
    tracing::info!(order = %order["code"], "order placed");
    Ok((StatusCode::CREATED, Json(order)))
}

#[derive(Deserialize)]
struct IdsQuery {
    #[serde(default)]
    ids: String,
}

async fn list_orders(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Query(query): Query<IdsQuery>,
) -> ApiResult<Json<Value>> {
    // Signed-in customers get their full order history from the backend;
    // the ids list remains only for anonymous/device lookups.
    if let Some(customer_id) = customer_from_headers(&state, &headers) {
        let rows = sqlx::query(&format!(
            "{ORDER_SELECT} WHERE o.customer_id = $1 ORDER BY o.created_at DESC LIMIT 100"
        ))
        .bind(customer_id)
        .fetch_all(state.store.pool())
        .await?;
        return Ok(Json(Value::Array(
            models::orders(state.store.pool(), &rows).await?,
        )));
    }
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
        "{ORDER_SELECT} WHERE (o.id = ANY($1) OR o.code = ANY($1)) ORDER BY o.created_at DESC"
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
    let rows = sqlx::query(&format!("{ORDER_SELECT} WHERE o.id = $1 OR o.code = $1"))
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
