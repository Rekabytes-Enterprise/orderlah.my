use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Multipart, Path, Query, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::Response,
    routing::{get, patch, post, put},
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    models::{self, ORDER_SELECT, PRODUCT_SELECT, SHOP_COLUMNS},
    now,
};

const MAX_UPLOAD_BYTES: usize = 5 * 1024 * 1024;

pub fn router(state: AppState) -> Router<AppState> {
    let protected = Router::new()
        .route(
            "/session",
            get(|| async { Json(json!({ "authenticated": true })) }),
        )
        .route("/overview", get(overview))
        .route(
            "/uploads",
            post(upload).layer(DefaultBodyLimit::max(MAX_UPLOAD_BYTES + 64 * 1024)),
        )
        .route("/shops", get(list_shops).post(create_shop))
        .route(
            "/shops/{id}",
            get(get_shop).put(update_shop).delete(delete_shop),
        )
        .route(
            "/shops/{id}/categories",
            get(list_categories).post(create_category),
        )
        .route(
            "/categories/{id}",
            put(update_category).delete(delete_category),
        )
        .route("/products", get(list_products).post(create_product))
        .route(
            "/products/{id}",
            put(update_product)
                .patch(toggle_product)
                .delete(delete_product),
        )
        .route("/orders", get(list_orders))
        .route("/orders/{id}", patch(update_order))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_shop));
    Router::new()
        .route("/session", post(login))
        .merge(protected)
        .route_layer(middleware::from_fn_with_state(state, shop_enabled))
}

/// With no shop-owner credentials configured, the shop API does not exist.
async fn shop_enabled(State(state): State<AppState>, request: Request, next: Next) -> Response {
    if state.config.shop.is_none() {
        return axum::response::IntoResponse::into_response(ApiError::not_found("Not found"));
    }
    next.run(request).await
}

async fn require_shop(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let secret = state
        .config
        .shop
        .as_ref()
        .map(|a| a.token_secret.as_str())
        .unwrap_or("");
    let token = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("");
    if !auth::verify(token, secret, now()) {
        return axum::response::IntoResponse::into_response(ApiError::unauthorized());
    }
    next.run(request).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LoginInput {
    username: String,
    password: String,
}

async fn login(
    State(state): State<AppState>,
    Json(input): Json<LoginInput>,
) -> ApiResult<Json<Value>> {
    let shop = state
        .config
        .shop
        .as_ref()
        .ok_or(ApiError::not_found("Not found"))?;
    {
        // Ten attempts per minute across the whole service.
        let mut gate = state.login_gate.lock().expect("login gate");
        let minute = now() / 60;
        if gate.0 != minute {
            *gate = (minute, 0);
        }
        gate.1 += 1;
        if gate.1 > 10 {
            return Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "Too many sign-in attempts. Wait a minute and try again.",
            ));
        }
    }
    let user_ok = auth::safe_equal(&input.username, &shop.username);
    let pass_ok = auth::safe_equal(&input.password, &shop.password);
    if !(user_ok && pass_ok) {
        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "Wrong username or password",
        ));
    }
    Ok(Json(
        json!({ "token": auth::issue(&shop.token_secret, now()) }),
    ))
}

async fn overview(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let tz = state.config.timezone.clone();
    state
        .store
        .run(move |tx| {
            const LOCAL_DAY: &str = "(to_timestamp(created_at) AT TIME ZONE $1)::date";
            let today = tx.query_one(
                &format!(
                    "SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0)::BIGINT AS revenue FROM orders
                     WHERE status <> 'cancelled' AND {LOCAL_DAY} = (now() AT TIME ZONE $1)::date"
                ),
                &[&tz],
            )?;
            let counts = tx.query_one(
                "SELECT
                   (SELECT COUNT(*) FROM orders WHERE status IN ('pending', 'preparing', 'ready')) AS active,
                   (SELECT COUNT(*) FROM orders WHERE status = 'pending') AS pending,
                   (SELECT COUNT(*) FROM products) AS products,
                   (SELECT COUNT(*) FROM shops) AS shops",
                &[],
            )?;
            let week = tx.query(
                "SELECT d::date::text AS day, COALESCE(SUM(o.total), 0)::BIGINT AS revenue, COUNT(o.id) AS orders
                     FROM generate_series((now() AT TIME ZONE $1)::date - 6, (now() AT TIME ZONE $1)::date, interval '1 day') d
                     LEFT JOIN orders o ON o.status <> 'cancelled' AND (to_timestamp(o.created_at) AT TIME ZONE $1)::date = d::date
                     GROUP BY d ORDER BY d",
                &[&tz],
            )?;
            let top = tx.query(
                "SELECT i.name, SUM(i.qty)::BIGINT AS qty, SUM(i.qty * i.price)::BIGINT AS revenue
                 FROM order_items i JOIN orders o ON o.id = i.order_id
                 WHERE o.status <> 'cancelled' GROUP BY i.name ORDER BY qty DESC, i.name LIMIT 5",
                &[],
            )?;
            let recent = tx.query(&format!("{ORDER_SELECT} ORDER BY o.created_at DESC LIMIT 6"), &[])?;
            Ok(Json(json!({
                "todayOrders": today.get::<_, i64>("orders"),
                "todayRevenue": today.get::<_, i64>("revenue"),
                "activeOrders": counts.get::<_, i64>("active"),
                "pendingOrders": counts.get::<_, i64>("pending"),
                "productCount": counts.get::<_, i64>("products"),
                "shopCount": counts.get::<_, i64>("shops"),
                "week": week.iter().map(|r| json!({
                    "day": r.get::<_, String>("day"),
                    "revenue": r.get::<_, i64>("revenue"),
                    "orders": r.get::<_, i64>("orders"),
                })).collect::<Vec<_>>(),
                "topProducts": top.iter().map(|r| json!({
                    "name": r.get::<_, String>("name"),
                    "qty": r.get::<_, i64>("qty"),
                    "revenue": r.get::<_, i64>("revenue"),
                })).collect::<Vec<_>>(),
                "recentOrders": models::orders(tx, &recent)?,
            })))
        })
        .await
}

// ---------------------------------------------------------------- uploads

fn image_extension(bytes: &[u8]) -> Option<&'static str> {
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
        [
            _,
            _,
            _,
            _,
            b'f',
            b't',
            b'y',
            b'p',
            b'a',
            b'v',
            b'i',
            b'f',
            ..,
        ] => Some("avif"),
        _ => None,
    }
}

async fn upload(
    State(state): State<AppState>,
    mut form: Multipart,
) -> ApiResult<(StatusCode, Json<Value>)> {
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
                "Image must be 5 MB or smaller",
            )
        })?;
        if bytes.len() > MAX_UPLOAD_BYTES {
            return Err(ApiError::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Image must be 5 MB or smaller",
            ));
        }
        let ext = image_extension(&bytes)
            .ok_or_else(|| ApiError::invalid("Use a JPG, PNG, WebP, GIF or AVIF image"))?;
        let name = format!("{}.{ext}", uuid::Uuid::new_v4());
        tokio::fs::write(state.config.upload_dir.join(&name), &bytes)
            .await
            .map_err(|error| {
                tracing::error!(%error, "could not save upload");
                ApiError::new(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not save the image",
                )
            })?;
        return Ok((
            StatusCode::CREATED,
            Json(json!({ "url": format!("/uploads/{name}") })),
        ));
    }
    Err(ApiError::invalid("Choose an image to upload"))
}

// ---------------------------------------------------------------- shops

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShopInput {
    name: String,
    #[serde(default)]
    slug: String,
    #[serde(default)]
    tagline: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    logo: Option<String>,
    #[serde(default)]
    cover: Option<String>,
    #[serde(default)]
    address: String,
    #[serde(default)]
    phone: String,
    #[serde(default)]
    hours: String,
    #[serde(default = "default_prep")]
    prep_time_min: i32,
    #[serde(default = "yes")]
    is_open: bool,
}
fn default_prep() -> i32 {
    15
}
fn yes() -> bool {
    true
}

struct CleanShop {
    name: String,
    slug: String,
    tagline: String,
    description: String,
    logo: Option<String>,
    cover: Option<String>,
    address: String,
    phone: String,
    hours: String,
    prep: i32,
    open: bool,
}

fn slugify(value: &str) -> String {
    let mut out = String::new();
    for ch in value.to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let out: String = out.trim_matches('-').chars().take(60).collect();
    if out.is_empty() { "cafe".into() } else { out }
}

fn clean_shop(input: ShopInput) -> ApiResult<CleanShop> {
    if !(1..=180).contains(&input.prep_time_min) {
        return Err(ApiError::invalid(
            "Prep time must be between 1 and 180 minutes",
        ));
    }
    let name = models::text(&input.name, "Name", 80, true)?;
    let slug = slugify(if input.slug.trim().is_empty() {
        &name
    } else {
        &input.slug
    });
    Ok(CleanShop {
        slug,
        tagline: models::text(&input.tagline, "Tagline", 120, false)?,
        description: models::text(&input.description, "Description", 1000, false)?,
        logo: models::image(input.logo.as_deref(), "Logo")?,
        cover: models::image(input.cover.as_deref(), "Cover")?,
        address: models::text(&input.address, "Address", 200, false)?,
        phone: models::text(&input.phone, "Phone", 30, false)?,
        hours: models::text(&input.hours, "Opening hours", 120, false)?,
        prep: input.prep_time_min,
        open: input.is_open,
        name,
    })
}

fn unique_slug(tx: &mut postgres::Transaction<'_>, base: &str, ignore: i64) -> ApiResult<String> {
    let mut slug = base.to_owned();
    let mut n = 2;
    while tx
        .query_opt(
            "SELECT 1 FROM shops WHERE slug = $1 AND id <> $2",
            &[&slug, &ignore],
        )?
        .is_some()
    {
        slug = format!("{base}-{n}");
        n += 1;
    }
    Ok(slug)
}

async fn list_shops(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    state
        .store
        .run(|tx| {
            let rows = tx.query(
                &format!("SELECT {SHOP_COLUMNS}, (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id) AS product_count FROM shops s ORDER BY s.name"),
                &[],
            )?;
            Ok(Json(Value::Array(rows.iter().map(models::shop).collect())))
        })
        .await
}

fn fetch_shop(tx: &mut postgres::Transaction<'_>, id: i64) -> ApiResult<Value> {
    tx.query_opt(
        &format!("SELECT {SHOP_COLUMNS}, (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id) AS product_count FROM shops s WHERE s.id = $1"),
        &[&id],
    )?
    .map(|r| models::shop(&r))
    .ok_or(ApiError::not_found("Shop not found"))
}

async fn get_shop(State(state): State<AppState>, Path(id): Path<i64>) -> ApiResult<Json<Value>> {
    state
        .store
        .run(move |tx| fetch_shop(tx, id).map(Json))
        .await
}

async fn create_shop(
    State(state): State<AppState>,
    Json(input): Json<ShopInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let s = clean_shop(input)?;
    state
        .store
        .run(move |tx| {
            let slug = unique_slug(tx, &s.slug, 0)?;
            let id: i64 = tx
                .query_one(
                    "INSERT INTO shops (slug, name, tagline, description, logo, cover, address, phone, hours, prep_time_min, is_open)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id",
                    &[&slug, &s.name, &s.tagline, &s.description, &s.logo, &s.cover, &s.address, &s.phone, &s.hours, &s.prep, &s.open],
                )?
                .get(0);
            Ok((StatusCode::CREATED, Json(fetch_shop(tx, id)?)))
        })
        .await
}

async fn update_shop(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<ShopInput>,
) -> ApiResult<Json<Value>> {
    let s = clean_shop(input)?;
    state
        .store
        .run(move |tx| {
            let slug = unique_slug(tx, &s.slug, id)?;
            let n = tx.execute(
                "UPDATE shops SET slug = $1, name = $2, tagline = $3, description = $4, logo = $5, cover = $6,
                   address = $7, phone = $8, hours = $9, prep_time_min = $10, is_open = $11 WHERE id = $12",
                &[&slug, &s.name, &s.tagline, &s.description, &s.logo, &s.cover, &s.address, &s.phone, &s.hours, &s.prep, &s.open, &id],
            )?;
            if n == 0 {
                return Err(ApiError::not_found("Shop not found"));
            }
            fetch_shop(tx, id).map(Json)
        })
        .await
}

async fn delete_shop(State(state): State<AppState>, Path(id): Path<i64>) -> ApiResult<StatusCode> {
    state
        .store
        .run(move |tx| {
            tx.execute("DELETE FROM shops WHERE id = $1", &[&id])?;
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

// ---------------------------------------------------------------- categories

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CategoryInput {
    name: String,
    #[serde(default)]
    sort: Option<i32>,
}

async fn list_categories(
    State(state): State<AppState>,
    Path(shop_id): Path<i64>,
) -> ApiResult<Json<Value>> {
    state
        .store
        .run(move |tx| {
            let rows = tx.query(
                "SELECT id, shop_id, name, sort FROM categories WHERE shop_id = $1 ORDER BY sort, id",
                &[&shop_id],
            )?;
            Ok(Json(Value::Array(rows.iter().map(models::category).collect())))
        })
        .await
}

async fn create_category(
    State(state): State<AppState>,
    Path(shop_id): Path<i64>,
    Json(input): Json<CategoryInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let name = models::text(&input.name, "Category name", 50, true)?;
    state
        .store
        .run(move |tx| {
            if tx.query_opt("SELECT 1 FROM shops WHERE id = $1", &[&shop_id])?.is_none() {
                return Err(ApiError::not_found("Shop not found"));
            }
            let row = tx.query_one(
                "INSERT INTO categories (shop_id, name, sort)
                 VALUES ($1, $2, (SELECT COALESCE(MAX(sort), -1) + 1 FROM categories WHERE shop_id = $1))
                 RETURNING id, shop_id, name, sort",
                &[&shop_id, &name],
            )?;
            Ok((StatusCode::CREATED, Json(models::category(&row))))
        })
        .await
}

async fn update_category(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<CategoryInput>,
) -> ApiResult<Json<Value>> {
    let name = models::text(&input.name, "Category name", 50, true)?;
    state
        .store
        .run(move |tx| {
            tx.query_opt(
                "UPDATE categories SET name = $1, sort = COALESCE($2, sort) WHERE id = $3 RETURNING id, shop_id, name, sort",
                &[&name, &input.sort, &id],
            )?
            .map(|r| Json(models::category(&r)))
            .ok_or(ApiError::not_found("Category not found"))
        })
        .await
}

async fn delete_category(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    state
        .store
        .run(move |tx| {
            tx.execute("DELETE FROM categories WHERE id = $1", &[&id])?;
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

// ---------------------------------------------------------------- products

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProductInput {
    shop_id: i64,
    #[serde(default)]
    category_id: Option<i64>,
    name: String,
    #[serde(default)]
    description: String,
    price: i32,
    #[serde(default)]
    image: Option<String>,
    #[serde(default = "yes")]
    is_available: bool,
    #[serde(default)]
    is_featured: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProductQuery {
    #[serde(default)]
    shop_id: i64,
    #[serde(default)]
    q: String,
}

fn fetch_product(tx: &mut postgres::Transaction<'_>, id: i64) -> ApiResult<Value> {
    tx.query_opt(&format!("{PRODUCT_SELECT} WHERE p.id = $1"), &[&id])?
        .map(|r| models::product(&r))
        .ok_or(ApiError::not_found("Product not found"))
}

fn check_product(
    tx: &mut postgres::Transaction<'_>,
    shop_id: i64,
    category_id: Option<i64>,
) -> ApiResult<()> {
    if tx
        .query_opt("SELECT 1 FROM shops WHERE id = $1", &[&shop_id])?
        .is_none()
    {
        return Err(ApiError::invalid("Choose a shop for this product"));
    }
    if let Some(c) = category_id
        && tx
            .query_opt(
                "SELECT 1 FROM categories WHERE id = $1 AND shop_id = $2",
                &[&c, &shop_id],
            )?
            .is_none()
    {
        return Err(ApiError::invalid("That category belongs to another shop"));
    }
    Ok(())
}

struct CleanProduct {
    shop_id: i64,
    category_id: Option<i64>,
    name: String,
    description: String,
    price: i32,
    image: Option<String>,
    available: bool,
    featured: bool,
}

fn clean_product(input: ProductInput) -> ApiResult<CleanProduct> {
    if !(0..=1_000_000).contains(&input.price) {
        return Err(ApiError::invalid(
            "Price must be between RM 0 and RM 10,000",
        ));
    }
    Ok(CleanProduct {
        shop_id: input.shop_id,
        category_id: input.category_id,
        name: models::text(&input.name, "Name", 80, true)?,
        description: models::text(&input.description, "Description", 500, false)?,
        price: input.price,
        image: models::image(input.image.as_deref(), "Image")?,
        available: input.is_available,
        featured: input.is_featured,
    })
}

async fn list_products(
    State(state): State<AppState>,
    Query(query): Query<ProductQuery>,
) -> ApiResult<Json<Value>> {
    state
        .store
        .run(move |tx| {
            let like = format!("%{}%", query.q.trim());
            let rows = tx.query(
                &format!("{PRODUCT_SELECT} WHERE ($1::BIGINT = 0 OR p.shop_id = $1) AND p.name ILIKE $2 ORDER BY s.name, c.sort NULLS LAST, p.id"),
                &[&query.shop_id, &like],
            )?;
            Ok(Json(Value::Array(rows.iter().map(models::product).collect())))
        })
        .await
}

async fn create_product(
    State(state): State<AppState>,
    Json(input): Json<ProductInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let p = clean_product(input)?;
    state
        .store
        .run(move |tx| {
            check_product(tx, p.shop_id, p.category_id)?;
            let id: i64 = tx
                .query_one(
                    "INSERT INTO products (shop_id, category_id, name, description, price, image, is_available, is_featured)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id",
                    &[&p.shop_id, &p.category_id, &p.name, &p.description, &p.price, &p.image, &p.available, &p.featured],
                )?
                .get(0);
            Ok((StatusCode::CREATED, Json(fetch_product(tx, id)?)))
        })
        .await
}

async fn update_product(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<ProductInput>,
) -> ApiResult<Json<Value>> {
    let p = clean_product(input)?;
    state
        .store
        .run(move |tx| {
            check_product(tx, p.shop_id, p.category_id)?;
            let n = tx.execute(
                "UPDATE products SET shop_id = $1, category_id = $2, name = $3, description = $4, price = $5, image = $6,
                   is_available = $7, is_featured = $8 WHERE id = $9",
                &[&p.shop_id, &p.category_id, &p.name, &p.description, &p.price, &p.image, &p.available, &p.featured, &id],
            )?;
            if n == 0 {
                return Err(ApiError::not_found("Product not found"));
            }
            fetch_product(tx, id).map(Json)
        })
        .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProductToggle {
    #[serde(default)]
    is_available: Option<bool>,
    #[serde(default)]
    is_featured: Option<bool>,
}

async fn toggle_product(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<ProductToggle>,
) -> ApiResult<Json<Value>> {
    state
        .store
        .run(move |tx| {
            tx.execute(
                "UPDATE products SET is_available = COALESCE($1, is_available), is_featured = COALESCE($2, is_featured) WHERE id = $3",
                &[&input.is_available, &input.is_featured, &id],
            )?;
            fetch_product(tx, id).map(Json)
        })
        .await
}

async fn delete_product(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    state
        .store
        .run(move |tx| {
            tx.execute("DELETE FROM products WHERE id = $1", &[&id])?;
            Ok(StatusCode::NO_CONTENT)
        })
        .await
}

// ---------------------------------------------------------------- orders

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OrderQuery {
    #[serde(default)]
    status: String,
    #[serde(default)]
    shop_id: i64,
}

async fn list_orders(
    State(state): State<AppState>,
    Query(query): Query<OrderQuery>,
) -> ApiResult<Json<Value>> {
    state
        .store
        .run(move |tx| {
            let rows = tx.query(
                &format!(
                    "{ORDER_SELECT}
                     WHERE ($1 = '' OR ($1 = 'active' AND o.status IN ('pending', 'preparing', 'ready')) OR o.status = $1)
                       AND ($2::BIGINT = 0 OR o.shop_id = $2)
                     ORDER BY o.created_at DESC LIMIT 200"
                ),
                &[&query.status, &query.shop_id],
            )?;
            Ok(Json(Value::Array(models::orders(tx, &rows)?)))
        })
        .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OrderUpdate {
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    payment_status: Option<String>,
}

async fn update_order(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(input): Json<OrderUpdate>,
) -> ApiResult<Json<Value>> {
    if let Some(s) = &input.status
        && !["pending", "preparing", "ready", "completed", "cancelled"].contains(&s.as_str())
    {
        return Err(ApiError::invalid("Unknown order status"));
    }
    if let Some(s) = &input.payment_status
        && !["unpaid", "paid"].contains(&s.as_str())
    {
        return Err(ApiError::invalid("Unknown payment status"));
    }
    state
        .store
        .run(move |tx| {
            let n = tx.execute(
                "UPDATE orders SET status = COALESCE($1, status), payment_status = COALESCE($2, payment_status),
                   updated_at = EXTRACT(EPOCH FROM now())::BIGINT WHERE id = $3",
                &[&input.status, &input.payment_status, &id],
            )?;
            if n == 0 {
                return Err(ApiError::not_found("Order not found"));
            }
            let rows = tx.query(&format!("{ORDER_SELECT} WHERE o.id = $1"), &[&id])?;
            Ok(Json(models::orders(tx, &rows)?.remove(0)))
        })
        .await
}
