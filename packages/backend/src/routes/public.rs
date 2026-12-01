use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    routing::get,
};
use rand::Rng;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    models::{self, ORDER_SELECT, PRODUCT_SELECT, SHOP_COLUMNS},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/shops", get(list_shops))
        .route("/shops/{slug}", get(shop_detail))
        .route("/products", get(list_products))
        .route("/orders", get(list_orders).post(create_order))
        .route("/orders/{id}", get(order_detail))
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
    state
        .store
        .run(move |tx| {
            let like = format!("%{q}%");
            let rows = tx.query(
                &format!(
                    "SELECT {SHOP_COLUMNS}, (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id AND p.is_available) AS product_count
                     FROM shops s
                     WHERE $1 = '' OR s.name ILIKE $2 OR s.tagline ILIKE $2
                        OR EXISTS (SELECT 1 FROM products p WHERE p.shop_id = s.id AND p.name ILIKE $2)
                     ORDER BY s.is_open DESC, s.rating DESC, s.name"
                ),
                &[&q, &like],
            )?;
            Ok(Json(Value::Array(rows.iter().map(models::shop).collect())))
        })
        .await
}

async fn shop_detail(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<Value>> {
    state
        .store
        .run(move |tx| {
            let row = tx
                .query_opt(&format!("SELECT {SHOP_COLUMNS} FROM shops s WHERE s.slug = $1"), &[&slug])?
                .ok_or(ApiError::not_found("This cafe could not be found"))?;
            let id: i64 = row.get("id");
            let categories = tx.query(
                "SELECT id, shop_id, name, sort FROM categories WHERE shop_id = $1 ORDER BY sort, id",
                &[&id],
            )?;
            let products = tx.query(
                &format!("{PRODUCT_SELECT} WHERE p.shop_id = $1 ORDER BY p.is_available DESC, p.id"),
                &[&id],
            )?;
            let mut shop = models::shop(&row);
            shop["categories"] = categories.iter().map(models::category).collect();
            shop["products"] = products.iter().map(models::product).collect();
            Ok(Json(shop))
        })
        .await
}

async fn list_products(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    let q = query.q.trim().chars().take(80).collect::<String>();
    let featured = query.featured.as_deref() == Some("1");
    let limit = query.limit.unwrap_or(40).clamp(1, 100);
    state
        .store
        .run(move |tx| {
            let like = format!("%{q}%");
            let rows = tx.query(
                &format!(
                    "{PRODUCT_SELECT}
                     WHERE p.is_available AND s.is_open
                       AND ($1 = FALSE OR p.is_featured)
                       AND ($2 = '' OR p.name ILIKE $3 OR p.description ILIKE $3 OR c.name ILIKE $3)
                     ORDER BY p.is_featured DESC, p.id DESC LIMIT $4"
                ),
                &[&featured, &q, &like, &limit],
            )?;
            Ok(Json(Value::Array(
                rows.iter().map(models::product).collect(),
            )))
        })
        .await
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
        "pickup" => None,
        "dine_in" => Some(models::text(
            input.table_no.as_deref().unwrap_or(""),
            "Table number",
            10,
            true,
        )?),
        _ => return Err(ApiError::invalid("Choose pickup or dine-in")),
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
    let order = state
        .store
        .run(move |tx| {
            let shop = tx
                .query_opt("SELECT name, is_open FROM shops WHERE id = $1 FOR SHARE", &[&shop_id])?
                .ok_or(ApiError::not_found("This cafe could not be found"))?;
            if !shop.get::<_, bool>("is_open") {
                return Err(ApiError::conflict(format!(
                    "{} is closed right now",
                    shop.get::<_, String>("name")
                )));
            }
            let ids: Vec<i64> = items.iter().map(|i| i.0).collect();
            let products: HashMap<i64, (String, i32, Option<String>, bool)> = tx
                .query(
                    "SELECT id, name, price, image, is_available FROM products WHERE shop_id = $1 AND id = ANY($2)",
                    &[&shop_id, &ids],
                )?
                .iter()
                .map(|r| (r.get("id"), (r.get("name"), r.get("price"), r.get("image"), r.get("is_available"))))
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
            let subtotal = i32::try_from(subtotal).map_err(|_| ApiError::invalid("Order total is too large"))?;
            let total = subtotal;
            let id = new_order_id();
            tx.execute(
                "INSERT INTO orders (id, shop_id, customer_name, customer_phone, order_type, table_no, note, subtotal, total)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
                &[&id, &shop_id, &name, &phone, &order_type, &table_no, &note, &subtotal, &total],
            )?;
            for (product_id, qty, item_note) in &items {
                let (pname, price, image, _) = &products[product_id];
                tx.execute(
                    "INSERT INTO order_items (order_id, product_id, name, image, price, qty, note) VALUES ($1, $2, $3, $4, $5, $6, $7)",
                    &[&id, product_id, pname, image, price, qty, item_note],
                )?;
            }
            let rows = tx.query(&format!("{ORDER_SELECT} WHERE o.id = $1"), &[&id])?;
            Ok(models::orders(tx, &rows)?.remove(0))
        })
        .await?;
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
    state
        .store
        .run(move |tx| {
            let rows = tx.query(
                &format!("{ORDER_SELECT} WHERE o.id = ANY($1) ORDER BY o.created_at DESC"),
                &[&ids],
            )?;
            Ok(Json(Value::Array(models::orders(tx, &rows)?)))
        })
        .await
}

async fn order_detail(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> ApiResult<Json<Value>> {
    state
        .store
        .run(move |tx| {
            let rows = tx.query(&format!("{ORDER_SELECT} WHERE o.id = $1"), &[&id])?;
            models::orders(tx, &rows)?
                .pop()
                .map(Json)
                .ok_or(ApiError::not_found("Order not found"))
        })
        .await
}
