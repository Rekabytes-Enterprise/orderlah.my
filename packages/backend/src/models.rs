use postgres::{GenericClient, Row};
use serde_json::{Value, json};

use crate::error::ApiResult;

pub const SHOP_COLUMNS: &str = "s.id, s.slug, s.name, s.tagline, s.description, s.logo, s.cover, s.address, s.phone, s.hours, s.prep_time_min, s.rating, s.is_open, s.created_at";

pub fn shop(row: &Row) -> Value {
    json!({
        "id": row.get::<_, i64>("id"),
        "slug": row.get::<_, String>("slug"),
        "name": row.get::<_, String>("name"),
        "tagline": row.get::<_, String>("tagline"),
        "description": row.get::<_, String>("description"),
        "logo": row.get::<_, Option<String>>("logo"),
        "cover": row.get::<_, Option<String>>("cover"),
        "address": row.get::<_, String>("address"),
        "phone": row.get::<_, String>("phone"),
        "hours": row.get::<_, String>("hours"),
        "prepTimeMin": row.get::<_, i32>("prep_time_min"),
        "rating": row.get::<_, f64>("rating"),
        "isOpen": row.get::<_, bool>("is_open"),
        "productCount": row.try_get::<_, i64>("product_count").ok(),
        "createdAt": row.get::<_, i64>("created_at"),
    })
}

pub const PRODUCT_SELECT: &str = "SELECT p.id, p.shop_id, p.category_id, p.name, p.description, p.price, p.image, p.is_available, p.is_featured, p.created_at, c.name AS category_name, s.name AS shop_name, s.slug AS shop_slug FROM products p JOIN shops s ON s.id = p.shop_id LEFT JOIN categories c ON c.id = p.category_id";

pub fn product(row: &Row) -> Value {
    json!({
        "id": row.get::<_, i64>("id"),
        "shopId": row.get::<_, i64>("shop_id"),
        "categoryId": row.get::<_, Option<i64>>("category_id"),
        "categoryName": row.get::<_, Option<String>>("category_name"),
        "shopName": row.get::<_, String>("shop_name"),
        "shopSlug": row.get::<_, String>("shop_slug"),
        "name": row.get::<_, String>("name"),
        "description": row.get::<_, String>("description"),
        "price": row.get::<_, i32>("price"),
        "image": row.get::<_, Option<String>>("image"),
        "isAvailable": row.get::<_, bool>("is_available"),
        "isFeatured": row.get::<_, bool>("is_featured"),
        "createdAt": row.get::<_, i64>("created_at"),
    })
}

pub fn category(row: &Row) -> Value {
    json!({
        "id": row.get::<_, i64>("id"),
        "shopId": row.get::<_, i64>("shop_id"),
        "name": row.get::<_, String>("name"),
        "sort": row.get::<_, i32>("sort"),
    })
}

pub const ORDER_SELECT: &str = "SELECT o.id, o.shop_id, o.customer_name, o.customer_phone, o.order_type, o.table_no, o.note, o.subtotal, o.total, o.status, o.payment_method, o.payment_status, o.created_at, o.updated_at, s.name AS shop_name, s.slug AS shop_slug, s.logo AS shop_logo, s.address AS shop_address, s.prep_time_min FROM orders o JOIN shops s ON s.id = o.shop_id";

/// Turns order rows into JSON with their items, using one extra query.
pub fn orders<C: GenericClient>(client: &mut C, rows: &[Row]) -> ApiResult<Vec<Value>> {
    if rows.is_empty() {
        return Ok(vec![]);
    }
    let ids: Vec<String> = rows.iter().map(|r| r.get("id")).collect();
    let items = client.query(
        "SELECT id, order_id, product_id, name, image, price, qty, note FROM order_items WHERE order_id = ANY($1) ORDER BY id",
        &[&ids],
    )?;
    Ok(rows
        .iter()
        .map(|o| {
            let id: String = o.get("id");
            let lines: Vec<Value> = items
                .iter()
                .filter(|i| i.get::<_, String>("order_id") == id)
                .map(|i| {
                    json!({
                        "id": i.get::<_, i64>("id"),
                        "productId": i.get::<_, Option<i64>>("product_id"),
                        "name": i.get::<_, String>("name"),
                        "image": i.get::<_, Option<String>>("image"),
                        "price": i.get::<_, i32>("price"),
                        "qty": i.get::<_, i32>("qty"),
                        "note": i.get::<_, String>("note"),
                    })
                })
                .collect();
            json!({
                "id": id,
                "shopId": o.get::<_, i64>("shop_id"),
                "shopName": o.get::<_, String>("shop_name"),
                "shopSlug": o.get::<_, String>("shop_slug"),
                "shopLogo": o.get::<_, Option<String>>("shop_logo"),
                "shopAddress": o.get::<_, String>("shop_address"),
                "prepTimeMin": o.get::<_, i32>("prep_time_min"),
                "customerName": o.get::<_, String>("customer_name"),
                "customerPhone": o.get::<_, String>("customer_phone"),
                "type": o.get::<_, String>("order_type"),
                "tableNo": o.get::<_, Option<String>>("table_no"),
                "note": o.get::<_, String>("note"),
                "subtotal": o.get::<_, i32>("subtotal"),
                "total": o.get::<_, i32>("total"),
                "status": o.get::<_, String>("status"),
                "paymentMethod": o.get::<_, String>("payment_method"),
                "paymentStatus": o.get::<_, String>("payment_status"),
                "createdAt": o.get::<_, i64>("created_at"),
                "updatedAt": o.get::<_, i64>("updated_at"),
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
