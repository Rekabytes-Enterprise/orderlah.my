//! Voucher checks shared by the checkout quote endpoint and order creation.
//! The quote is a dry run (no locks); placing the order re-runs the exact
//! same checks inside its transaction with the voucher row locked, so the
//! use counter can never be raced past the limit.

use axum::{Json, Router, extract::State, http::HeaderMap, routing::post};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Row;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    now,
};

pub struct AppliedVoucher {
    pub id: i64,
    pub code: String,
    pub discount: i32,
}

/// Runs every voucher check and computes the discount in sen.
pub async fn check(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    shop_id: i64,
    raw_code: &str,
    subtotal: i32,
    customer_id: Option<i64>,
    lock: bool,
) -> ApiResult<AppliedVoucher> {
    let code = raw_code.trim().to_uppercase();
    if code.len() < 3 || code.len() > 20 {
        return Err(ApiError::invalid("That voucher code is not valid here"));
    }
    let lock_sql = if lock { " FOR UPDATE" } else { "" };
    let row = sqlx::query(&format!(
        "SELECT id, kind, value, cap, min_spend, max_uses, used, per_customer_once, valid_from, valid_to, is_active
         FROM vouchers WHERE shop_id = $1 AND code = $2{lock_sql}"
    ))
    .bind(shop_id)
    .bind(&code)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or_else(|| ApiError::invalid("That voucher code is not valid here"))?;
    if !row.get::<bool, _>("is_active") {
        return Err(ApiError::invalid("This voucher is no longer active"));
    }
    let timestamp = now();
    if let Some(from) = row.get::<Option<i64>, _>("valid_from")
        && timestamp < from
    {
        return Err(ApiError::invalid("This voucher is not active yet"));
    }
    if let Some(to) = row.get::<Option<i64>, _>("valid_to")
        && timestamp > to
    {
        return Err(ApiError::invalid("This voucher has expired"));
    }
    let min_spend = row.get::<i32, _>("min_spend");
    if subtotal < min_spend {
        return Err(ApiError::invalid(format!(
            "This voucher needs a minimum order of RM {:.2}",
            f64::from(min_spend) / 100.0
        )));
    }
    if let Some(m) = row.get::<Option<i32>, _>("max_uses")
        && row.get::<i32, _>("used") >= m
    {
        return Err(ApiError::invalid("This voucher has been fully claimed"));
    }
    if row.get::<bool, _>("per_customer_once") {
        let Some(cid) = customer_id else {
            return Err(ApiError::invalid("Sign in to use this voucher"));
        };
        let used_before: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM voucher_redemptions WHERE voucher_id = $1 AND customer_id = $2 AND NOT refunded",
        )
        .bind(row.get::<i64, _>("id"))
        .bind(cid)
        .fetch_one(&mut **tx)
        .await?;
        if used_before > 0 {
            return Err(ApiError::invalid("You have already used this voucher"));
        }
    }
    let mut discount = match row.get::<String, _>("kind").as_str() {
        "percent" => {
            let pct = i64::from(row.get::<i32, _>("value"));
            (i64::from(subtotal) * pct / 100) as i32
        }
        _ => row.get::<i32, _>("value"),
    };
    if let Some(cap) = row.get::<Option<i32>, _>("cap") {
        discount = discount.min(cap);
    }
    discount = discount.clamp(0, subtotal);
    Ok(AppliedVoucher {
        id: row.get("id"),
        code,
        discount,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct QuoteInput {
    shop_id: i64,
    code: String,
    subtotal: i64,
}

/// POST /v1/vouchers/quote — the checkout "Apply" button dry run.
async fn quote(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<QuoteInput>,
) -> ApiResult<Json<Value>> {
    let customer_id = super::public::customer_from_headers(&state, &headers);
    let subtotal = i32::try_from(input.subtotal.clamp(0, 10_000_000))
        .map_err(|_| ApiError::invalid("Order total is too large"))?;
    let mut tx = state.store.tx().await?;
    let v = check(
        &mut tx,
        input.shop_id,
        &input.code,
        subtotal,
        customer_id,
        false,
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({ "code": v.code, "discount": v.discount })))
}

pub fn router() -> Router<AppState> {
    Router::new().route("/quote", post(quote))
}
