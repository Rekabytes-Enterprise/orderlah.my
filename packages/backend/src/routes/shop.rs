use axum::{
    Extension, Json, Router,
    extract::{DefaultBodyLimit, Multipart, Path, Query, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::Response,
    routing::{get, patch, post, put},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Row;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    models::{self, ORDER_SELECT, PRODUCT_SELECT, SHOP_COLUMNS},
    now,
};

const MAX_UPLOAD_BYTES: usize = 5 * 1024 * 1024;

/// Sellers may run at most this many shops; seller id 0 is exempt.
pub const MAX_SHOPS_PER_SELLER: i64 = 2;

/// Identity attached by `require_shop`: the seller id from the session token.
/// Sellers see only their own shops. Id 0 would see every shop, but no sign-in
/// path issues it since sellers sign in only through Reka Bytes.
#[derive(Clone, Copy)]
pub struct SellerAuth(pub i64);

/// SQL predicate restricting rows to the caller's shops; sid is bound last.
const OWNER_SCOPE: &str =
    "($LAST::BIGINT = 0 OR SHOP_COL IN (SELECT id FROM shops WHERE seller_id = $LAST::BIGINT))";

pub(super) fn scope(column: &str, param: usize) -> String {
    OWNER_SCOPE
        .replace("SHOP_COL", column)
        .replace("$LAST", &format!("${param}"))
}

pub fn router(state: AppState) -> Router<AppState> {
    let protected = Router::new()
        .route(
            "/session",
            get(|Extension(auth): Extension<SellerAuth>| async move {
                Json(json!({ "authenticated": true, "sellerId": auth.0 }))
            }),
        )
        .route("/overview", get(overview))
        .route(
            "/uploads",
            post(upload).layer(DefaultBodyLimit::max(MAX_UPLOAD_BYTES + 64 * 1024)),
        )
        .route(
            "/photos",
            post(upload_photo).layer(DefaultBodyLimit::max(MAX_UPLOAD_BYTES + 64 * 1024)),
        )
        .route("/shops", get(list_shops).post(create_shop))
        .route("/profile", get(seller_profile))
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
        .nest("/bundles", super::bundle::router())
        .route("/orders", get(list_orders))
        .route("/orders/events", get(super::events::shop_events))
        .route("/orders/{id}", patch(update_order))
        .route("/revenue", get(revenue))
        .route(
            "/push",
            get(push_info).post(push_subscribe).delete(push_unsubscribe),
        )
        .route("/vouchers", get(list_vouchers).post(create_voucher))
        .route("/vouchers/{id}", put(update_voucher).delete(delete_voucher))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_shop));
    // Sellers sign in and register only through Reka Bytes (OIDC).
    Router::new()
        .merge(super::reka::router())
        .merge(protected)
        .route_layer(middleware::from_fn_with_state(state, shop_enabled))
}

/// With no SHOP_TOKEN_SECRET configured, the shop API does not exist.
async fn shop_enabled(State(state): State<AppState>, request: Request, next: Next) -> Response {
    if state.config.shop.is_none() {
        return axum::response::IntoResponse::into_response(ApiError::not_found("Not found"));
    }
    next.run(request).await
}

async fn require_shop(State(state): State<AppState>, mut request: Request, next: Next) -> Response {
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
        .unwrap_or("")
        .to_owned();
    match auth::verify(&token, secret, now()) {
        Some(seller_id) => {
            request.extensions_mut().insert(SellerAuth(seller_id));
            next.run(request).await
        }
        None => axum::response::IntoResponse::into_response(ApiError::unauthorized()),
    }
}

async fn overview(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
) -> ApiResult<Json<Value>> {
    let tz = state.config.timezone.clone();
    let sid = user.0;
    let mut tx = state.store.tx().await?;
    const LOCAL_DAY: &str = "(to_timestamp(created_at) AT TIME ZONE $1)::date";
    let today = sqlx::query(&format!(
        "SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0)::BIGINT AS revenue FROM orders
         WHERE status <> 'cancelled' AND {LOCAL_DAY} = (now() AT TIME ZONE $1)::date AND {}",
        scope("shop_id", 2)
    ))
    .bind(&tz)
    .bind(sid)
    .fetch_one(&mut *tx)
    .await?;
    let counts = sqlx::query(&format!(
        "SELECT
           (SELECT COUNT(*) FROM orders WHERE status IN ('pending', 'preparing', 'ready') AND {}) AS active,
           (SELECT COUNT(*) FROM orders WHERE status = 'pending' AND {}) AS pending,
           (SELECT COUNT(*) FROM products p WHERE {}) AS products,
           (SELECT COUNT(*) FROM shops s WHERE {}) AS shops",
        scope("shop_id", 1),
        scope("shop_id", 1),
        scope("p.shop_id", 1),
        scope("s.id", 1),
    ))
    .bind(sid)
    .fetch_one(&mut *tx)
    .await?;
    let week = sqlx::query(&format!(
        "SELECT d::date::text AS day, COALESCE(SUM(o.total), 0)::BIGINT AS revenue, COUNT(o.id) AS orders
             FROM generate_series((now() AT TIME ZONE $1)::date - 6, (now() AT TIME ZONE $1)::date, interval '1 day') d
             LEFT JOIN orders o ON o.status <> 'cancelled' AND (to_timestamp(o.created_at) AT TIME ZONE $1)::date = d::date AND {}
             GROUP BY d ORDER BY d",
        scope("o.shop_id", 2)
    ))
    .bind(&tz)
    .bind(sid)
    .fetch_all(&mut *tx)
    .await?;
    let top = sqlx::query(&format!(
        "SELECT i.name, SUM(i.qty)::BIGINT AS qty, SUM(i.qty * i.price)::BIGINT AS revenue
         FROM order_items i JOIN orders o ON o.id = i.order_id
         WHERE o.status <> 'cancelled' AND {} GROUP BY i.name ORDER BY qty DESC, i.name LIMIT 5",
        scope("o.shop_id", 1)
    ))
    .bind(sid)
    .fetch_all(&mut *tx)
    .await?;
    let recent = sqlx::query(&format!(
        "{ORDER_SELECT} WHERE {} ORDER BY o.created_at DESC LIMIT 6",
        scope("o.shop_id", 1)
    ))
    .bind(sid)
    .fetch_all(&mut *tx)
    .await?;
    let recent_orders = models::orders(tx.as_mut(), &recent).await?;
    tx.commit().await?;
    Ok(Json(json!({
        "todayOrders": today.get::<i64, _>("orders"),
        "todayRevenue": today.get::<i64, _>("revenue"),
        "activeOrders": counts.get::<i64, _>("active"),
        "pendingOrders": counts.get::<i64, _>("pending"),
        "productCount": counts.get::<i64, _>("products"),
        "shopCount": counts.get::<i64, _>("shops"),
        "week": week.iter().map(|r| json!({
            "day": r.get::<String, _>("day"),
            "revenue": r.get::<i64, _>("revenue"),
            "orders": r.get::<i64, _>("orders"),
        })).collect::<Vec<_>>(),
        "topProducts": top.iter().map(|r| json!({
            "name": r.get::<String, _>("name"),
            "qty": r.get::<i64, _>("qty"),
            "revenue": r.get::<i64, _>("revenue"),
        })).collect::<Vec<_>>(),
        "recentOrders": recent_orders,
    })))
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

fn image_content_type(ext: &str) -> &'static str {
    match ext {
        "jpg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "image/avif",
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
        let failed = || {
            ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not save the image",
            )
        };
        // R2 behind the CDN when configured; the local volume otherwise.
        let url = match &state.config.r2 {
            Some(r2) => r2
                .put(&name, image_content_type(ext), bytes)
                .await
                .map_err(|error| {
                    tracing::error!(%error, "could not store upload in R2");
                    failed()
                })?,
            None => {
                tokio::fs::write(state.config.upload_dir.join(&name), &bytes)
                    .await
                    .map_err(|error| {
                        tracing::error!(%error, "could not save upload");
                        failed()
                    })?;
                format!("/uploads/{name}")
            }
        };
        return Ok((StatusCode::CREATED, Json(json!({ "url": url }))));
    }
    Err(ApiError::invalid("Choose an image to upload"))
}

/// Delivery-proof photos: same rules as uploads but ALWAYS the private local
/// volume, never the public CDN — a packed bag at someone's door is not
/// marketing material. Served back only through the apps' /uploads proxies.
async fn upload_photo(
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
                "Photo must be 5 MB or smaller",
            )
        })?;
        if bytes.len() > MAX_UPLOAD_BYTES {
            return Err(ApiError::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Photo must be 5 MB or smaller",
            ));
        }
        let ext = image_extension(&bytes)
            .ok_or_else(|| ApiError::invalid("Use a JPG, PNG, WebP, GIF or AVIF photo"))?;
        let name = format!("{}.{ext}", uuid::Uuid::new_v4());
        tokio::fs::write(state.config.upload_dir.join(&name), &bytes)
            .await
            .map_err(|error| {
                tracing::error!(%error, "could not save delivery photo");
                ApiError::new(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not save the photo",
                )
            })?;
        return Ok((
            StatusCode::CREATED,
            Json(json!({ "url": format!("/uploads/{name}") })),
        ));
    }
    Err(ApiError::invalid("Choose a photo to upload"))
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
    district: String,
    #[serde(default)]
    waze_url: Option<String>,
    #[serde(default)]
    phone: String,
    #[serde(default)]
    hours: String,
    #[serde(default = "default_prep")]
    prep_time_min: i32,
    #[serde(default = "yes")]
    is_open: bool,
    #[serde(default)]
    payment_qr: Option<String>,
    #[serde(default = "yes")]
    accepts_delivery: bool,
    #[serde(default = "yes")]
    accepts_pickup: bool,
    #[serde(default = "yes")]
    accepts_dine_in: bool,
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
    district: String,
    waze_url: Option<String>,
    phone: String,
    hours: String,
    prep: i32,
    open: bool,
    payment_qr: Option<String>,
    accepts_delivery: bool,
    accepts_pickup: bool,
    accepts_dine_in: bool,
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

/// Percent-encode a free-text place for a `waze.com/ul?q=` deep link.
fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for byte in s.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Sellers may paste a full Waze link or just a place name / address. A URL is
/// kept as-is; anything else becomes a Waze search deep link. Empty clears it.
fn normalize_waze(value: Option<&str>) -> ApiResult<Option<String>> {
    let Some(raw) = value.map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    if raw.chars().count() > 300 {
        return Err(ApiError::invalid(
            "Waze link or place is too long (max 300 characters)",
        ));
    }
    if raw.starts_with("http://") || raw.starts_with("https://") {
        return Ok(Some(raw.to_string()));
    }
    Ok(Some(format!(
        "https://waze.com/ul?q={}&navigate=yes",
        url_encode(raw)
    )))
}

fn clean_shop(input: ShopInput) -> ApiResult<CleanShop> {
    if !(1..=180).contains(&input.prep_time_min) {
        return Err(ApiError::invalid(
            "Prep time must be between 1 and 180 minutes",
        ));
    }
    if !(input.accepts_delivery || input.accepts_pickup || input.accepts_dine_in) {
        return Err(ApiError::invalid("Turn on at least one order option"));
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
        district: models::text(&input.district, "District", 60, false)?,
        waze_url: normalize_waze(input.waze_url.as_deref())?,
        phone: models::text(&input.phone, "Phone", 30, false)?,
        hours: models::text(&input.hours, "Opening hours", 120, false)?,
        prep: input.prep_time_min,
        open: input.is_open,
        payment_qr: models::image(input.payment_qr.as_deref(), "Payment QR")?,
        accepts_delivery: input.accepts_delivery,
        accepts_pickup: input.accepts_pickup,
        accepts_dine_in: input.accepts_dine_in,
        name,
    })
}

async fn unique_slug(conn: &mut sqlx::PgConnection, base: &str, ignore: i64) -> ApiResult<String> {
    let mut slug = base.to_owned();
    let mut n = 2;
    loop {
        let taken = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM shops WHERE slug = $1 AND id <> $2)",
        )
        .bind(&slug)
        .bind(ignore)
        .fetch_one(&mut *conn)
        .await?;
        if !taken {
            return Ok(slug);
        }
        slug = format!("{base}-{n}");
        n += 1;
    }
}

async fn list_shops(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
) -> ApiResult<Json<Value>> {
    let rows = sqlx::query(&format!(
        "SELECT {SHOP_COLUMNS}, (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id) AS product_count
         FROM shops s WHERE {} ORDER BY s.name",
        scope("s.id", 1)
    ))
    .bind(user.0)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(rows.iter().map(models::shop).collect())))
}

async fn fetch_shop(state: &AppState, id: i64, sid: i64) -> ApiResult<Value> {
    // Owned-or-platform check, then the full row.
    let row = sqlx::query(&format!(
        "SELECT {SHOP_COLUMNS}, (SELECT COUNT(*) FROM products p WHERE p.shop_id = s.id) AS product_count
         FROM shops s WHERE s.id = $1 AND {}",
        scope("s.id", 2)
    ))
    .bind(id)
    .bind(sid)
    .fetch_optional(state.store.pool())
    .await?
    .map(|r| models::shop(&r))
    .ok_or(ApiError::not_found("Shop not found"))?;
    Ok(row)
}

async fn get_shop(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Value>> {
    Ok(Json(fetch_shop(&state, id, user.0).await?))
}

async fn create_shop(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Json(input): Json<ShopInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let s = clean_shop(input)?;
    let owner = (user.0 > 0).then_some(user.0);
    let mut tx = state.store.tx().await?;
    if let Some(sid) = owner {
        let count = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM shops WHERE seller_id = $1")
            .bind(sid)
            .fetch_one(&mut *tx)
            .await?;
        if count >= MAX_SHOPS_PER_SELLER {
            return Err(ApiError::conflict(format!(
                "You can run at most {MAX_SHOPS_PER_SELLER} shops. Close one before adding another."
            )));
        }
    }
    let slug = unique_slug(tx.as_mut(), &s.slug, 0).await?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO shops (slug, name, tagline, description, logo, cover, address, district, waze_url, phone, hours, prep_time_min, is_open, payment_qr, accepts_delivery, accepts_pickup, accepts_dine_in, seller_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id",
    )
    .bind(&slug)
    .bind(&s.name)
    .bind(&s.tagline)
    .bind(&s.description)
    .bind(&s.logo)
    .bind(&s.cover)
    .bind(&s.address)
    .bind(&s.district)
    .bind(&s.waze_url)
    .bind(&s.phone)
    .bind(&s.hours)
    .bind(s.prep)
    .bind(s.open)
    .bind(&s.payment_qr)
    .bind(s.accepts_delivery)
    .bind(s.accepts_pickup)
    .bind(s.accepts_dine_in)
    .bind(owner)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(fetch_shop(&state, id, user.0).await?),
    ))
}

async fn update_shop(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
    Json(input): Json<ShopInput>,
) -> ApiResult<Json<Value>> {
    let s = clean_shop(input)?;
    let mut tx = state.store.tx().await?;
    let slug = unique_slug(tx.as_mut(), &s.slug, id).await?;
    let n = sqlx::query(&format!(
        "UPDATE shops SET slug = $1, name = $2, tagline = $3, description = $4, logo = $5, cover = $6,
           address = $7, district = $8, waze_url = $9, phone = $10, hours = $11, prep_time_min = $12, is_open = $13, payment_qr = $14,
           accepts_delivery = $15, accepts_pickup = $16, accepts_dine_in = $17
         WHERE id = $18 AND {}",
        scope("id", 19)
    ))
    .bind(&slug)
    .bind(&s.name)
    .bind(&s.tagline)
    .bind(&s.description)
    .bind(&s.logo)
    .bind(&s.cover)
    .bind(&s.address)
    .bind(&s.district)
    .bind(&s.waze_url)
    .bind(&s.phone)
    .bind(&s.hours)
    .bind(s.prep)
    .bind(s.open)
    .bind(&s.payment_qr)
    .bind(s.accepts_delivery)
    .bind(s.accepts_pickup)
    .bind(s.accepts_dine_in)
    .bind(id)
    .bind(user.0)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    tx.commit().await?;
    if n == 0 {
        return Err(ApiError::not_found("Shop not found"));
    }
    Ok(Json(fetch_shop(&state, id, user.0).await?))
}

async fn delete_shop(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let n = sqlx::query(&format!(
        "DELETE FROM shops WHERE id = $1 AND {}",
        scope("id", 2)
    ))
    .bind(id)
    .bind(user.0)
    .execute(state.store.pool())
    .await?
    .rows_affected();
    if n == 0 {
        return Err(ApiError::not_found("Shop not found"));
    }
    Ok(StatusCode::NO_CONTENT)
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
    Extension(user): Extension<SellerAuth>,
    Path(shop_id): Path<i64>,
) -> ApiResult<Json<Value>> {
    let rows = sqlx::query(&format!(
        "SELECT id, shop_id, name, sort FROM categories
         WHERE shop_id = $1 AND {}",
        scope("shop_id", 2)
    ))
    .bind(shop_id)
    .bind(user.0)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(
        rows.iter().map(models::category).collect(),
    )))
}

async fn create_category(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(shop_id): Path<i64>,
    Json(input): Json<CategoryInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let name = models::text(&input.name, "Category name", 50, true)?;
    let mut tx = state.store.tx().await?;
    // Ownership check doubles as the shop-exists check.
    let exists = sqlx::query_scalar::<_, i64>(&format!(
        "SELECT id FROM shops WHERE id = $1 AND {}",
        scope("id", 2)
    ))
    .bind(shop_id)
    .bind(user.0)
    .fetch_optional(&mut *tx)
    .await?;
    if exists.is_none() {
        return Err(ApiError::not_found("Shop not found"));
    }
    let row = sqlx::query(
        "INSERT INTO categories (shop_id, name, sort)
         VALUES ($1, $2, (SELECT COALESCE(MAX(sort), -1) + 1 FROM categories WHERE shop_id = $1))
         RETURNING id, shop_id, name, sort",
    )
    .bind(shop_id)
    .bind(&name)
    .fetch_one(&mut *tx)
    .await?;
    let category = models::category(&row);
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(category)))
}

async fn update_category(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
    Json(input): Json<CategoryInput>,
) -> ApiResult<Json<Value>> {
    let name = models::text(&input.name, "Category name", 50, true)?;
    let row = sqlx::query(&format!(
        "UPDATE categories SET name = $1, sort = COALESCE($2, sort)
         WHERE id = $3 AND {}
         RETURNING id, shop_id, name, sort",
        scope("shop_id", 4)
    ))
    .bind(&name)
    .bind(input.sort)
    .bind(id)
    .bind(user.0)
    .fetch_optional(state.store.pool())
    .await?
    .map(|r| models::category(&r))
    .ok_or(ApiError::not_found("Category not found"))?;
    Ok(Json(row))
}

async fn delete_category(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    sqlx::query(&format!(
        "DELETE FROM categories WHERE id = $1 AND {}",
        scope("shop_id", 2)
    ))
    .bind(id)
    .bind(user.0)
    .execute(state.store.pool())
    .await?;
    Ok(StatusCode::NO_CONTENT)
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

async fn fetch_product(state: &AppState, id: i64, sid: i64) -> ApiResult<Value> {
    sqlx::query(&format!(
        "{PRODUCT_SELECT} WHERE p.id = $1 AND {}",
        scope("s.id", 2)
    ))
    .bind(id)
    .bind(sid)
    .fetch_optional(state.store.pool())
    .await
    .map(|r| r.map(|row| models::product(&row)))?
    .ok_or_else(|| ApiError::not_found("Product not found"))
}

async fn check_product(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    shop_id: i64,
    category_id: Option<i64>,
    sid: i64,
) -> ApiResult<()> {
    let shop_exists = sqlx::query_scalar::<_, i64>(&format!(
        "SELECT id FROM shops WHERE id = $1 AND {}",
        scope("id", 2)
    ))
    .bind(shop_id)
    .bind(sid)
    .fetch_optional(&mut **tx)
    .await?;
    if shop_exists.is_none() {
        return Err(ApiError::invalid("Choose a shop for this product"));
    }
    if let Some(c) = category_id {
        let category_ok = sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM categories WHERE id = $1 AND shop_id = $2)",
        )
        .bind(c)
        .bind(shop_id)
        .fetch_one(&mut **tx)
        .await?;
        if !category_ok {
            return Err(ApiError::invalid("That category belongs to another shop"));
        }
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
    Extension(user): Extension<SellerAuth>,
    Query(query): Query<ProductQuery>,
) -> ApiResult<Json<Value>> {
    let like = format!("%{}%", query.q.trim());
    let rows = sqlx::query(&format!(
        "{PRODUCT_SELECT} WHERE ($1::BIGINT = 0 OR p.shop_id = $1) AND p.name ILIKE $2 AND {} ORDER BY s.name, c.sort NULLS LAST, p.id",
        scope("s.id", 3)
    ))
    .bind(query.shop_id)
    .bind(&like)
    .bind(user.0)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(
        rows.iter().map(models::product).collect(),
    )))
}

async fn create_product(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Json(input): Json<ProductInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let p = clean_product(input)?;
    let mut tx = state.store.tx().await?;
    check_product(&mut tx, p.shop_id, p.category_id, user.0).await?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO products (shop_id, category_id, name, description, price, image, is_available, is_featured)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id",
    )
    .bind(p.shop_id)
    .bind(p.category_id)
    .bind(&p.name)
    .bind(&p.description)
    .bind(p.price)
    .bind(&p.image)
    .bind(p.available)
    .bind(p.featured)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(fetch_product(&state, id, user.0).await?),
    ))
}

async fn update_product(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
    Json(input): Json<ProductInput>,
) -> ApiResult<Json<Value>> {
    let p = clean_product(input)?;
    let mut tx = state.store.tx().await?;
    check_product(&mut tx, p.shop_id, p.category_id, user.0).await?;
    let n = sqlx::query(&format!(
        "UPDATE products SET shop_id = $1, category_id = $2, name = $3, description = $4, price = $5, image = $6,
           is_available = $7, is_featured = $8
         WHERE id = $9 AND {}",
        scope("shop_id", 10)
    ))
    .bind(p.shop_id)
    .bind(p.category_id)
    .bind(&p.name)
    .bind(&p.description)
    .bind(p.price)
    .bind(&p.image)
    .bind(p.available)
    .bind(p.featured)
    .bind(id)
    .bind(user.0)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    tx.commit().await?;
    if n == 0 {
        return Err(ApiError::not_found("Product not found"));
    }
    Ok(Json(fetch_product(&state, id, user.0).await?))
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
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
    Json(input): Json<ProductToggle>,
) -> ApiResult<Json<Value>> {
    let n = sqlx::query(&format!(
        "UPDATE products SET is_available = COALESCE($1, is_available), is_featured = COALESCE($2, is_featured)
         WHERE id = $3 AND {}",
        scope("shop_id", 4)
    ))
    .bind(input.is_available)
    .bind(input.is_featured)
    .bind(id)
    .bind(user.0)
    .execute(state.store.pool())
    .await?
    .rows_affected();
    if n == 0 {
        return Err(ApiError::not_found("Product not found"));
    }
    Ok(Json(fetch_product(&state, id, user.0).await?))
}

async fn delete_product(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let n = sqlx::query(&format!(
        "DELETE FROM products WHERE id = $1 AND {}",
        scope("shop_id", 2)
    ))
    .bind(id)
    .bind(user.0)
    .execute(state.store.pool())
    .await?
    .rows_affected();
    if n == 0 {
        return Err(ApiError::not_found("Product not found"));
    }
    Ok(StatusCode::NO_CONTENT)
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
    Extension(user): Extension<SellerAuth>,
    Query(query): Query<OrderQuery>,
) -> ApiResult<Json<Value>> {
    let rows = sqlx::query(&format!(
        "{ORDER_SELECT}
         WHERE ($1 = '' OR ($1 = 'active' AND o.status IN ('pending', 'preparing', 'ready')) OR o.status = $1)
           AND ($2::BIGINT = 0 OR o.shop_id = $2)
           AND {}
         ORDER BY o.created_at DESC LIMIT 200",
        scope("o.shop_id", 3)
    ))
    .bind(&query.status)
    .bind(query.shop_id)
    .bind(user.0)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(
        models::orders(state.store.pool(), &rows).await?,
    )))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OrderUpdate {
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    payment_status: Option<String>,
    #[serde(default)]
    delivery_photos: Option<Vec<String>>,
}

async fn update_order(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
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
    if let Some(photos) = &input.delivery_photos {
        if photos.len() > 2 {
            return Err(ApiError::invalid("Up to 2 delivery photos per order"));
        }
        for p in photos {
            if !p.starts_with("/uploads/") || p.contains("..") {
                return Err(ApiError::invalid(
                    "Delivery photos must be images you just uploaded",
                ));
            }
        }
    }
    let mut tx = state.store.tx().await?;
    // Read the current row under the transaction so loyalty transitions are
    // applied exactly once, with ownership enforced.
    let before = sqlx::query(&format!(
        "SELECT o.status, o.customer_id, o.total, o.points_used, o.points_discount, o.voucher_discount, o.points_earned, o.points_refunded
         FROM orders o WHERE o.id = $1 AND {}",
        scope("o.shop_id", 2)
    ))
    .bind(&id)
    .bind(user.0)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| ApiError::not_found("Order not found"))?;
    let n = sqlx::query(&format!(
        "UPDATE orders SET status = COALESCE($1, status), payment_status = COALESCE($2, payment_status),
           delivery_photos = COALESCE($3, delivery_photos),
           updated_at = EXTRACT(EPOCH FROM now())::BIGINT
         WHERE id = $4 AND {}",
        scope("shop_id", 5)
    ))
    .bind(&input.status)
    .bind(&input.payment_status)
    .bind(&input.delivery_photos)
    .bind(&id)
    .bind(user.0)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if n == 0 {
        return Err(ApiError::not_found("Order not found"));
    }

    // Loyalty transitions.
    let new_status = input.status.as_deref().unwrap_or("unchanged");
    let customer_id: Option<i64> = before.get("customer_id");
    let points_earned: i64 = before.get("points_earned");
    let points_used: i64 = before.get("points_used");
    if new_status == "completed"
        && points_earned == 0
        && let Some(cid) = customer_id
    {
        let payable: i32 = before.get("total");
        let discount: i32 = before.get("points_discount");
        let voucher: i32 = before.get("voucher_discount");
        let earned = super::loyalty::earned_for(i64::from(payable - discount - voucher));
        if earned > 0 {
            sqlx::query("UPDATE orders SET points_earned = $2 WHERE id = $1")
                .bind(&id)
                .bind(earned)
                .execute(&mut *tx)
                .await?;
            super::loyalty::adjust(&mut tx, cid, earned, "earned", Some(&id)).await?;
        }
    }
    if new_status == "cancelled" {
        if points_earned > 0
            && let Some(cid) = customer_id
        {
            sqlx::query("UPDATE orders SET points_earned = 0 WHERE id = $1")
                .bind(&id)
                .execute(&mut *tx)
                .await?;
            super::loyalty::adjust(&mut tx, cid, -points_earned, "reversed", Some(&id)).await?;
        }
        let refunded: bool = before.get("points_refunded");
        if points_used > 0
            && !refunded
            && let Some(cid) = customer_id
        {
            sqlx::query("UPDATE orders SET points_refunded = true WHERE id = $1")
                .bind(&id)
                .execute(&mut *tx)
                .await?;
            super::loyalty::adjust(&mut tx, cid, points_used, "reversed", Some(&id)).await?;
        }
        // Voucher redemption refund: frees the use and lets the customer
        // redeem the code again.
        let freed: Vec<i64> = sqlx::query_scalar(
            "UPDATE voucher_redemptions SET refunded = true WHERE order_id = $1 AND NOT refunded RETURNING voucher_id",
        )
        .bind(&id)
        .fetch_all(&mut *tx)
        .await?;
        for vid in freed {
            sqlx::query("UPDATE vouchers SET used = GREATEST(used - 1, 0) WHERE id = $1")
                .bind(vid)
                .execute(&mut *tx)
                .await?;
        }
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
    Ok(Json(order))
}

// ---------------------------------------------------------------- revenue

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RevenueQuery {
    #[serde(default)]
    period: String,
}

/// GET /v1/shop/revenue?period=month|quarter|year — settled revenue for the
/// current calendar period in the shop timezone, across the seller's shops.
async fn revenue(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Query(query): Query<RevenueQuery>,
) -> ApiResult<Json<Value>> {
    let unit = match query.period.as_str() {
        "month" | "quarter" | "year" => query.period.as_str(),
        _ => "month",
    };
    let row = sqlx::query(&format!(
        "WITH bounds AS (SELECT date_trunc($1, CURRENT_DATE) AS start)
         SELECT COALESCE(SUM(o.total - o.points_discount), 0)::BIGINT AS revenue,
                COUNT(*) AS orders,
                to_char((SELECT start FROM bounds), 'YYYY-MM-DD') AS start
         FROM orders o
         WHERE o.status = 'completed'
           AND (to_timestamp(o.created_at) AT TIME ZONE $2)::date >= (SELECT start FROM bounds)
           AND {}",
        scope("o.shop_id", 3)
    ))
    .bind(unit)
    .bind(&state.config.timezone)
    .bind(user.0)
    .fetch_one(state.store.pool())
    .await?;
    let start = row.get::<String, _>("start");
    let year: i32 = start[0..4].parse().unwrap_or_default();
    let month: u32 = start[5..7].parse().unwrap_or(1);
    let label = match unit {
        "year" => format!("{year}"),
        "quarter" => format!("Q{} {year}", (month - 1) / 3 + 1),
        _ => format!("{} {year}", MONTHS[(month - 1) as usize]),
    };
    Ok(Json(json!({
        "period": unit,
        "label": label,
        "revenue": row.get::<i64, _>("revenue"),
        "orders": row.get::<i64, _>("orders"),
    })))
}

// ---------------------------------------------------------------- push

/// GET /v1/shop/profile — who is signed in, for the Profile page.
async fn seller_profile(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
) -> ApiResult<Json<Value>> {
    let row = sqlx::query("SELECT name, email FROM sellers WHERE id = $1")
        .bind(user.0)
        .fetch_optional(state.store.pool())
        .await?
        .ok_or_else(|| ApiError::not_found("Seller not found"))?;
    Ok(Json(json!({
        "name": row.get::<String, _>("name"),
        "email": row.get::<String, _>("email"),
    })))
}

/// GET /v1/shop/push — is web push available on this deployment, and with
/// which VAPID key should the browser subscribe?
async fn push_info(State(state): State<AppState>) -> Json<Value> {
    Json(match &state.config.push {
        Some(p) => json!({ "enabled": true, "publicKey": p.public_key }),
        None => json!({ "enabled": false, "publicKey": Value::Null }),
    })
}

#[derive(Deserialize)]
struct PushKeys {
    p256dh: String,
    auth: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PushInput {
    endpoint: String,
    keys: Option<PushKeys>,
}

async fn push_subscribe(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Json(input): Json<PushInput>,
) -> ApiResult<StatusCode> {
    let endpoint = input.endpoint.trim();
    if endpoint.len() > 2048 || !endpoint.starts_with("https://") {
        return Err(ApiError::invalid(
            "Push endpoint must be an https:// address",
        ));
    }
    let keys = input
        .keys
        .ok_or_else(|| ApiError::invalid("Missing subscription keys"))?;
    if keys.p256dh.is_empty()
        || keys.auth.is_empty()
        || keys.p256dh.len() > 256
        || keys.auth.len() > 256
    {
        return Err(ApiError::invalid("Invalid subscription keys"));
    }
    sqlx::query(
        "INSERT INTO push_subscriptions (seller_id, endpoint, p256dh, auth)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (endpoint) DO UPDATE SET seller_id = $1, p256dh = $3, auth = $4",
    )
    .bind(user.0)
    .bind(endpoint)
    .bind(&keys.p256dh)
    .bind(&keys.auth)
    .execute(state.store.pool())
    .await?;
    Ok(StatusCode::CREATED)
}

async fn push_unsubscribe(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Json(input): Json<PushInput>,
) -> ApiResult<StatusCode> {
    sqlx::query("DELETE FROM push_subscriptions WHERE endpoint = $1 AND seller_id = $2")
        .bind(input.endpoint.trim())
        .bind(user.0)
        .execute(state.store.pool())
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------- vouchers

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct VoucherInput {
    shop_id: i64,
    code: String,
    kind: String,
    value: i32,
    #[serde(default)]
    cap: Option<i32>,
    #[serde(default)]
    min_spend: Option<i32>,
    #[serde(default)]
    max_uses: Option<i32>,
    #[serde(default = "default_true")]
    per_customer_once: bool,
    #[serde(default)]
    valid_from: Option<i64>,
    #[serde(default)]
    valid_to: Option<i64>,
    #[serde(default = "default_true")]
    is_active: bool,
}

fn default_true() -> bool {
    true
}

fn voucher_json(row: &sqlx::postgres::PgRow) -> Value {
    json!({
        "id": row.get::<i64, _>("id"),
        "shopId": row.get::<i64, _>("shop_id"),
        "shopName": row.get::<String, _>("shop_name"),
        "code": row.get::<String, _>("code"),
        "kind": row.get::<String, _>("kind"),
        "value": row.get::<i32, _>("value"),
        "cap": row.get::<Option<i32>, _>("cap"),
        "minSpend": row.get::<i32, _>("min_spend"),
        "maxUses": row.get::<Option<i32>, _>("max_uses"),
        "used": row.get::<i32, _>("used"),
        "perCustomerOnce": row.get::<bool, _>("per_customer_once"),
        "validFrom": row.get::<Option<i64>, _>("valid_from"),
        "validTo": row.get::<Option<i64>, _>("valid_to"),
        "isActive": row.get::<bool, _>("is_active"),
        "createdAt": row.get::<i64, _>("created_at"),
    })
}

/// Shared validation; returns the normalised code.
fn check_voucher_input(i: &VoucherInput) -> ApiResult<String> {
    let code = i.code.trim().to_uppercase();
    if code.len() < 3
        || code.len() > 10
        || !code
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
    {
        return Err(ApiError::invalid(
            "A code is 3-10 letters and digits, like LEBARAN5",
        ));
    }
    match i.kind.as_str() {
        "percent" => {
            if !(1..=90).contains(&i.value) {
                return Err(ApiError::invalid("A percent voucher is between 1 and 90"));
            }
        }
        "fixed" => {
            if !(1..=1_000_000).contains(&i.value) {
                return Err(ApiError::invalid(
                    "A fixed voucher is between RM 0.01 and RM 10,000",
                ));
            }
        }
        _ => return Err(ApiError::invalid("Unknown voucher kind")),
    }
    if let Some(c) = i.cap
        && c <= 0
    {
        return Err(ApiError::invalid("A max discount must be positive"));
    }
    if let Some(m) = i.min_spend
        && m < 0
    {
        return Err(ApiError::invalid("A minimum order cannot be negative"));
    }
    if let Some(m) = i.max_uses
        && m <= 0
    {
        return Err(ApiError::invalid("A total-uses limit must be at least 1"));
    }
    if let (Some(from), Some(to)) = (i.valid_from, i.valid_to)
        && to <= from
    {
        return Err(ApiError::invalid(
            "The end date must come after the start date",
        ));
    }
    Ok(code)
}

pub(super) async fn owned_shop(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    shop_id: i64,
    seller: i64,
) -> ApiResult<bool> {
    Ok(sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM shops WHERE id = $1 AND ($2 = 0 OR seller_id = $2))",
    )
    .bind(shop_id)
    .bind(seller)
    .fetch_one(&mut **tx)
    .await?)
}

async fn list_vouchers(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
) -> ApiResult<Json<Value>> {
    let rows = sqlx::query(
        "SELECT v.*, s.name AS shop_name FROM vouchers v JOIN shops s ON s.id = v.shop_id
         WHERE s.seller_id = $1 OR $1 = 0 ORDER BY v.created_at DESC",
    )
    .bind(user.0)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(
        rows.iter().map(voucher_json).collect::<Vec<_>>(),
    )))
}

async fn create_voucher(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Json(input): Json<VoucherInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let code = check_voucher_input(&input)?;
    let mut tx = state.store.tx().await?;
    if !owned_shop(&mut tx, input.shop_id, user.0).await? {
        return Err(ApiError::invalid("That shop is not yours"));
    }
    let row = sqlx::query(
        "INSERT INTO vouchers (shop_id, code, kind, value, cap, min_spend, max_uses, per_customer_once, valid_from, valid_to, is_active)
         VALUES ($1, $2, $3, $4, $5, COALESCE($6, 0), $7, $8, $9, $10, $11)
         ON CONFLICT (code) DO NOTHING
         RETURNING id",
    )
    .bind(input.shop_id)
    .bind(&code)
    .bind(&input.kind)
    .bind(input.value)
    .bind(input.cap)
    .bind(input.min_spend)
    .bind(input.max_uses)
    .bind(input.per_customer_once)
    .bind(input.valid_from)
    .bind(input.valid_to)
    .bind(input.is_active)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| ApiError::conflict("That code is already taken"))?;
    let new_id: i64 = row.get("id");
    let out = fetch_voucher(&mut tx, new_id).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(out)))
}

/// Re-read a voucher with its shop name for the response.
async fn fetch_voucher(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: i64,
) -> ApiResult<Value> {
    let row = sqlx::query(
        "SELECT v.*, s.name AS shop_name FROM vouchers v JOIN shops s ON s.id = v.shop_id WHERE v.id = $1",
    )
    .bind(id)
    .fetch_one(&mut **tx)
    .await?;
    Ok(voucher_json(&row))
}

async fn update_voucher(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
    Json(input): Json<VoucherInput>,
) -> ApiResult<Json<Value>> {
    let code = check_voucher_input(&input)?;
    let mut tx = state.store.tx().await?;
    if !owned_shop(&mut tx, input.shop_id, user.0).await? {
        return Err(ApiError::invalid("That shop is not yours"));
    }
    let clash: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM vouchers WHERE code = $1 AND id <> $2)")
            .bind(&code)
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    if clash {
        return Err(ApiError::conflict("That code is already taken"));
    }
    let updated: Option<i64> = sqlx::query_scalar(
        "UPDATE vouchers SET shop_id = $2, code = $3, kind = $4, value = $5, cap = $6, min_spend = COALESCE($7, 0),
           max_uses = $8, per_customer_once = $9, valid_from = $10, valid_to = $11, is_active = $12
         WHERE id = $1
         RETURNING id",
    )
    .bind(id)
    .bind(input.shop_id)
    .bind(&code)
    .bind(&input.kind)
    .bind(input.value)
    .bind(input.cap)
    .bind(input.min_spend)
    .bind(input.max_uses)
    .bind(input.per_customer_once)
    .bind(input.valid_from)
    .bind(input.valid_to)
    .bind(input.is_active)
    .fetch_optional(&mut *tx)
    .await?;
    match updated {
        Some(vid) => {
            let out = fetch_voucher(&mut tx, vid).await?;
            tx.commit().await?;
            Ok(Json(out))
        }
        None => Err(ApiError::not_found("Voucher not found")),
    }
}

async fn delete_voucher(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let n = sqlx::query(
        "DELETE FROM vouchers WHERE id = $1 AND shop_id IN (SELECT id FROM shops WHERE seller_id = $2 OR $2 = 0)",
    )
    .bind(id)
    .bind(user.0)
    .execute(state.store.pool())
    .await?
    .rows_affected();
    if n == 0 {
        return Err(ApiError::not_found("Voucher not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waze_blank_clears_link() {
        assert_eq!(normalize_waze(None).unwrap(), None);
        assert_eq!(normalize_waze(Some("   ")).unwrap(), None);
    }

    #[test]
    fn waze_full_url_is_kept() {
        let url = "https://www.waze.com/ul?ll=3.1,101.6&navigate=yes";
        assert_eq!(normalize_waze(Some(url)).unwrap().as_deref(), Some(url));
    }

    #[test]
    fn waze_place_name_becomes_deep_link() {
        let got = normalize_waze(Some("Bangsar Near Me")).unwrap();
        assert_eq!(
            got.as_deref(),
            Some("https://waze.com/ul?q=Bangsar+Near+Me&navigate=yes")
        );
    }

    #[test]
    fn waze_place_is_percent_encoded() {
        let got = normalize_waze(Some("Jalan Ampang & KL")).unwrap();
        assert_eq!(
            got.as_deref(),
            Some("https://waze.com/ul?q=Jalan+Ampang+%26+KL&navigate=yes")
        );
    }
}
