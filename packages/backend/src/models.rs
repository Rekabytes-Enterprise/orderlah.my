use serde_json::{Value, json};
use sqlx::{Executor, Row, postgres::PgRow};

use crate::error::ApiResult;

pub const SHOP_COLUMNS: &str = "s.id, s.slug, s.name, s.tagline, s.description, s.logo, s.cover, s.address, s.district, s.waze_url, s.phone, s.hours, s.prep_time_min, s.rating, s.is_open, s.payment_qr, s.accepts_delivery, s.accepts_pickup, s.accepts_dine_in, s.seller_id, s.created_at";

pub fn shop(row: &PgRow) -> Value {
    json!({
        "id": row.get::<i64, _>("id"),
        "slug": row.get::<String, _>("slug"),
        "name": row.get::<String, _>("name"),
        "tagline": row.get::<String, _>("tagline"),
        "description": row.get::<String, _>("description"),
        "logo": row.get::<Option<String>, _>("logo"),
        "cover": row.get::<Option<String>, _>("cover"),
        "address": row.get::<String, _>("address"),
        "district": row.get::<String, _>("district"),
        "wazeUrl": row.try_get::<Option<String>, _>("waze_url").ok().flatten(),
        "phone": row.get::<String, _>("phone"),
        "hours": row.get::<String, _>("hours"),
        "prepTimeMin": row.get::<i32, _>("prep_time_min"),
        "rating": row.get::<f64, _>("rating"),
        "isOpen": row.get::<bool, _>("is_open"),
        "paymentQr": row.try_get::<Option<String>, _>("payment_qr").ok().flatten(),
        "acceptsDelivery": row.try_get::<bool, _>("accepts_delivery").unwrap_or(true),
        "acceptsPickup": row.try_get::<bool, _>("accepts_pickup").unwrap_or(true),
        "acceptsDineIn": row.try_get::<bool, _>("accepts_dine_in").unwrap_or(true),
        "sellerId": row.try_get::<i64, _>("seller_id").ok(),
        "productCount": row.try_get::<i64, _>("product_count").ok(),
        "createdAt": row.get::<i64, _>("created_at"),
    })
}

pub const PRODUCT_SELECT: &str = "SELECT p.id, p.shop_id, p.category_id, p.name, p.description, p.price, p.image, p.is_available, p.is_featured, p.created_at, c.name AS category_name, s.name AS shop_name, s.slug AS shop_slug FROM products p JOIN shops s ON s.id = p.shop_id LEFT JOIN categories c ON c.id = p.category_id";

pub fn product(row: &PgRow) -> Value {
    json!({
        "id": row.get::<i64, _>("id"),
        "shopId": row.get::<i64, _>("shop_id"),
        "categoryId": row.get::<Option<i64>, _>("category_id"),
        "categoryName": row.get::<Option<String>, _>("category_name"),
        "shopName": row.get::<String, _>("shop_name"),
        "shopSlug": row.get::<String, _>("shop_slug"),
        "name": row.get::<String, _>("name"),
        "description": row.get::<String, _>("description"),
        "price": row.get::<i32, _>("price"),
        "image": row.get::<Option<String>, _>("image"),
        "isAvailable": row.get::<bool, _>("is_available"),
        "isFeatured": row.get::<bool, _>("is_featured"),
        "createdAt": row.get::<i64, _>("created_at"),
    })
}

pub fn category(row: &PgRow) -> Value {
    json!({
        "id": row.get::<i64, _>("id"),
        "shopId": row.get::<i64, _>("shop_id"),
        "name": row.get::<String, _>("name"),
        "sort": row.get::<i32, _>("sort"),
    })
}

pub const ORDER_SELECT: &str = "SELECT o.id, o.code, o.shop_id, o.customer_name, o.customer_phone, o.order_type, o.table_no, o.delivery_address, o.note, o.subtotal, o.total, o.status, o.payment_method, o.payment_status, o.payment_proof, o.payment_submitted_at, o.delivery_photos, o.voucher_code, o.voucher_discount, o.points_used, o.points_discount, o.points_earned, o.created_at, o.updated_at, s.name AS shop_name, s.slug AS shop_slug, s.logo AS shop_logo, s.address AS shop_address, s.prep_time_min FROM orders o JOIN shops s ON s.id = o.shop_id";

/// Turns order rows into JSON with their items, using one extra query.
pub async fn orders<'e>(
    executor: impl Executor<'e, Database = sqlx::Postgres>,
    rows: &[PgRow],
) -> ApiResult<Vec<Value>> {
    if rows.is_empty() {
        return Ok(vec![]);
    }
    let ids: Vec<String> = rows.iter().map(|r| r.get::<String, _>("id")).collect();
    let items = sqlx::query(
        "SELECT id, order_id, product_id, bundle_id, name, image, price, qty, note, picks::text AS picks FROM order_items WHERE order_id = ANY($1) ORDER BY id",
    )
    .bind(&ids)
    .fetch_all(executor)
    .await?;
    Ok(rows
        .iter()
        .map(|o| {
            let id: String = o.get("id");
            let lines: Vec<Value> = items
                .iter()
                .filter(|i| i.get::<String, _>("order_id") == id)
                .map(|i| {
                    json!({
                        "id": i.get::<i64, _>("id"),
                        "productId": i.get::<Option<i64>, _>("product_id"),
                        "name": i.get::<String, _>("name"),
                        "image": i.get::<Option<String>, _>("image"),
                        "price": i.get::<i32, _>("price"),
                        "qty": i.get::<i32, _>("qty"),
                        "note": i.get::<String, _>("note"),
                        "bundleId": i.get::<Option<i64>, _>("bundle_id"),
                        "picks": serde_json::from_str::<Value>(&i.get::<String, _>("picks"))
                            .unwrap_or_else(|_| json!([])),
                    })
                })
                .collect();
            json!({
                "id": id,
                "code": o.get::<String, _>("code"),
                "shopId": o.get::<i64, _>("shop_id"),
                "shopName": o.get::<String, _>("shop_name"),
                "shopSlug": o.get::<String, _>("shop_slug"),
                "shopLogo": o.get::<Option<String>, _>("shop_logo"),
                "shopAddress": o.get::<String, _>("shop_address"),
                "prepTimeMin": o.get::<i32, _>("prep_time_min"),
                "customerName": o.get::<String, _>("customer_name"),
                "customerPhone": o.get::<String, _>("customer_phone"),
                "type": o.get::<String, _>("order_type"),
                "tableNo": o.get::<Option<String>, _>("table_no"),
                "deliveryAddress": o.get::<Option<String>, _>("delivery_address"),
                "paymentProof": o.get::<Option<String>, _>("payment_proof"),
                "deliveryPhotos": o.get::<Vec<String>, _>("delivery_photos"),
                "voucherCode": o.get::<Option<String>, _>("voucher_code"),
                "voucherDiscount": o.get::<i32, _>("voucher_discount"),
                "paymentSubmittedAt": o.get::<Option<i64>, _>("payment_submitted_at"),
                "pointsUsed": o.get::<i64, _>("points_used"),
                "pointsDiscount": o.get::<i32, _>("points_discount"),
                "pointsEarned": o.get::<i64, _>("points_earned"),
                "payable": o.get::<i32, _>("total") - o.get::<i32, _>("points_discount") - o.get::<i32, _>("voucher_discount"),
                "note": o.get::<String, _>("note"),
                "subtotal": o.get::<i32, _>("subtotal"),
                "total": o.get::<i32, _>("total"),
                "status": o.get::<String, _>("status"),
                "paymentMethod": o.get::<String, _>("payment_method"),
                "paymentStatus": o.get::<String, _>("payment_status"),
                "createdAt": o.get::<i64, _>("created_at"),
                "updatedAt": o.get::<i64, _>("updated_at"),
                "items": lines,
            })
        })
        .collect())
}

/// Trims text and rejects values over `max` characters.
pub fn text(value: &str, field: &str, max: usize, required: bool) -> ApiResult<String> {
    let value = value.trim();
    if required && value.is_empty() {
        return Err(crate::error::ApiError::invalid(format!(
            "{field} is required"
        )));
    }
    if value.chars().count() > max {
        return Err(crate::error::ApiError::invalid(format!(
            "{field} must be {max} characters or fewer"
        )));
    }
    Ok(value.to_owned())
}

/// Images are either our own uploads or HTTPS links.
pub fn image(value: Option<&str>, field: &str) -> ApiResult<Option<String>> {
    match value.map(str::trim).filter(|v| !v.is_empty()) {
        None => Ok(None),
        Some(v)
            if v.len() <= 1000
                && (v.starts_with("https://")
                    || (v.starts_with("/uploads/") && !v.contains(".."))) =>
        {
            Ok(Some(v.to_owned()))
        }
        Some(_) => Err(crate::error::ApiError::invalid(format!(
            "{field} must be an uploaded image or an https:// link"
        ))),
    }
}
