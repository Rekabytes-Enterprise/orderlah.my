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

/// Sellers may run at most this many shops; the platform operator (sid 0) is exempt.
pub const MAX_SHOPS_PER_SELLER: i64 = 2;

/// Identity attached by `require_shop`. `0` is the platform operator
/// (SHOP_USERNAME) and sees every shop; registered sellers see only their own.
#[derive(Clone, Copy)]
pub struct SellerAuth(pub i64);

/// SQL predicate restricting rows to the caller's shops; sid is bound last.
const OWNER_SCOPE: &str =
    "($LAST::BIGINT = 0 OR SHOP_COL IN (SELECT id FROM shops WHERE seller_id = $LAST::BIGINT))";

fn scope(column: &str, param: usize) -> String {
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
        .route("/register", post(register))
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

// ---------------------------------------------------------------- accounts

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LoginInput {
    email: String,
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
    let email = input.email.trim().to_lowercase();
    // Platform operator first, when configured: never touches the database.
    let operator_ok = shop.operator.as_ref().is_some_and(|op| {
        auth::safe_equal(&email, &op.username.to_lowercase())
            && auth::safe_equal(&input.password, &op.password)
    });
    if operator_ok {
        return Ok(Json(
            json!({ "token": auth::issue(&shop.token_secret, now(), 0) }),
        ));
    }
    // Then a registered seller account.
    let seller = sqlx::query(
        "SELECT id, password_hash FROM sellers WHERE email = $1 AND password_hash IS NOT NULL",
    )
    .bind(&email)
    .fetch_optional(state.store.pool())
    .await?;
    let hashed = input.password;
    let seller_ok = match &seller {
        Some(row) => {
            let stored: String = row.get("password_hash");
            tokio::task::spawn_blocking(move || auth::verify_password(&hashed, &stored))
                .await
                .unwrap_or(false)
        }
        None => false,
    };
    if !seller_ok {
        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "Wrong email or password",
        ));
    }
    let sid: i64 = seller.expect("checked above").get("id");
    Ok(Json(
        json!({ "token": auth::issue(&shop.token_secret, now(), sid) }),
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RegisterInput {
    name: String,
    email: String,
    password: String,
}

/// Email + password seller registration, alongside Reka Bytes sign-in.
async fn register(
    State(state): State<AppState>,
    Json(input): Json<RegisterInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let admin = state
        .config
        .shop
        .as_ref()
        .ok_or(ApiError::not_found("Not found"))?;
    let name = models::text(&input.name, "Name", 80, true)?;
    let email = models::text(&input.email, "Email", 254, true)?.to_lowercase();
    if email.len() < 5 || !email.contains('@') || !email.contains('.') {
        return Err(ApiError::invalid(
            "That does not look like an email address",
        ));
    }
    let password = models::text(&input.password, "Password", 200, true)?;
    if password.chars().count() < 8 {
        return Err(ApiError::invalid("Password must be 8 characters or more"));
    }
    let hashed = tokio::task::spawn_blocking(move || auth::hash_password(&password))
        .await
        .map_err(|_| ApiError::storage())?;
    let row = sqlx::query(
        "INSERT INTO sellers (email, name, password_hash) VALUES ($1, $2, $3) \
         RETURNING id, email, name",
    )
    .bind(&email)
    .bind(&name)
    .bind(&hashed)
    .fetch_optional(state.store.pool())
    .await
    .map_err(|error| {
        let db = error.as_database_error();
        if db.is_some_and(|e| e.code().as_deref() == Some("23505")) {
            ApiError::conflict("That email already has an account")
        } else {
            tracing::error!(%error, "seller insert failed");
            ApiError::storage()
        }
    })?
    .ok_or_else(ApiError::storage)?;
    let sid: i64 = row.get("id");
    tracing::info!(seller = sid, "seller registered");
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "token": auth::issue(&admin.token_secret, now(), sid),
            "seller": { "id": sid, "name": row.get::<String, _>("name"), "email": row.get::<String, _>("email") },
        })),
    ))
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

async fn unique_slug(conn: &mut sqlx::PgConnection, base: &str, ignore: i64) -> ApiResult<String> {
    let mut slug = base.to_owned();
    let mut n = 2;
    loop {
        let taken =
            sqlx::query_scalar::<_, i64>("SELECT 1 FROM shops WHERE slug = $1 AND id <> $2")
                .bind(&slug)
                .bind(ignore)
                .fetch_optional(&mut *conn)
                .await?;
        if taken.is_none() {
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
        "INSERT INTO shops (slug, name, tagline, description, logo, cover, address, phone, hours, prep_time_min, is_open, seller_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id",
    )
    .bind(&slug)
    .bind(&s.name)
    .bind(&s.tagline)
    .bind(&s.description)
    .bind(&s.logo)
    .bind(&s.cover)
    .bind(&s.address)
    .bind(&s.phone)
    .bind(&s.hours)
    .bind(s.prep)
    .bind(s.open)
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
           address = $7, phone = $8, hours = $9, prep_time_min = $10, is_open = $11
         WHERE id = $12 AND {}",
        scope("id", 13)
    ))
    .bind(&slug)
    .bind(&s.name)
    .bind(&s.tagline)
    .bind(&s.description)
    .bind(&s.logo)
    .bind(&s.cover)
    .bind(&s.address)
    .bind(&s.phone)
    .bind(&s.hours)
    .bind(s.prep)
    .bind(s.open)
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
        let category_ok =
            sqlx::query_scalar::<_, i64>("SELECT 1 FROM categories WHERE id = $1 AND shop_id = $2")
                .bind(c)
                .bind(shop_id)
                .fetch_optional(&mut **tx)
                .await?;
        if category_ok.is_none() {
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
    let mut tx = state.store.tx().await?;
    let n = sqlx::query(&format!(
        "UPDATE orders SET status = COALESCE($1, status), payment_status = COALESCE($2, payment_status),
           updated_at = EXTRACT(EPOCH FROM now())::BIGINT
         WHERE id = $3 AND {}",
        scope("shop_id", 4)
    ))
    .bind(&input.status)
    .bind(&input.payment_status)
    .bind(&id)
    .bind(user.0)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if n == 0 {
        return Err(ApiError::not_found("Order not found"));
    }
    let rows = sqlx::query(&format!("{ORDER_SELECT} WHERE o.id = $1"))
        .bind(&id)
        .fetch_all(&mut *tx)
        .await?;
    let order = models::orders(tx.as_mut(), &rows).await?.remove(0);
    tx.commit().await?;
    Ok(Json(order))
}
