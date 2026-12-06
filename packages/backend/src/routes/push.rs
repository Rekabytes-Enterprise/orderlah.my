//! Web push for seller order alerts: the signed, encrypted request is
//! built with the web-push crate and sent through the shared reqwest
//! client, so no extra HTTP stack is needed. Subscriptions the push
//! service reports as gone (404/410) are dropped on the spot.

use serde_json::json;
use sqlx::{PgPool, Row};
use web_push::{
    ContentEncoding, SubscriptionInfo, Urgency, VapidSignatureBuilder, WebPushMessageBuilder,
};

use crate::config::Push;

pub async fn send_new_order(
    pool: &PgPool,
    push: &Push,
    seller_id: i64,
    shop_name: &str,
    code: &str,
    payable_sen: i64,
    order_type: &str,
) {
    let rows = match sqlx::query(
        "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE seller_id = $1",
    )
    .bind(seller_id)
    .fetch_all(pool)
    .await
    {
        Ok(rows) => rows,
        Err(error) => {
            tracing::error!(%error, "push: could not read subscriptions");
            return;
        }
    };
    if rows.is_empty() {
        return;
    }
    let payload = json!({
        "title": format!("New order {code}"),
        "body": format!(
            "{shop_name} · RM {:.2} · {}",
            payable_sen as f64 / 100.0,
            order_type.replace('_', " ")
        ),
        "url": "/orders",
    })
    .to_string();
    let client = reqwest::Client::new();
    for row in rows {
        let endpoint: String = row.get("endpoint");
        let info = SubscriptionInfo::new(
            endpoint.clone(),
            row.get::<String, _>("p256dh"),
            row.get::<String, _>("auth"),
        );
        match send_one(&client, push, &info, payload.as_bytes()).await {
            Ok(status) if (200..300).contains(&status) => {}
            Ok(404 | 410) => {
                let _ = sqlx::query("DELETE FROM push_subscriptions WHERE endpoint = $1")
                    .bind(&endpoint)
                    .execute(pool)
                    .await;
            }
            Ok(status) => tracing::warn!("push: endpoint answered {status}"),
            Err(error) => tracing::warn!("push: {error}"),
        }
    }
}

async fn send_one(
    client: &reqwest::Client,
    push: &Push,
    info: &SubscriptionInfo,
    payload: &[u8],
) -> Result<u16, String> {
    let mut sig =
        VapidSignatureBuilder::from_base64(&push.private_key, info).map_err(|e| e.to_string())?;
    sig.add_claim("sub", push.subject.clone());
    let signature = sig.build().map_err(|e| e.to_string())?;
    let mut builder = WebPushMessageBuilder::new(info);
    builder.set_ttl(86400);
    builder.set_urgency(Urgency::Normal);
    builder.set_payload(ContentEncoding::Aes128Gcm, payload);
    builder.set_vapid_signature(signature);
    let message = builder.build().map_err(|e| e.to_string())?;
    // web-push speaks http 0.2 types; rebuild the request on reqwest (http 1)
    // by value. The VAPID Authorization header arrives inside the payload's
    // crypto headers.
    let payload = message.payload.ok_or_else(|| "empty payload".to_owned())?;
    let mut rb = reqwest::Request::new(
        reqwest::Method::POST,
        message
            .endpoint
            .to_string()
            .parse::<reqwest::Url>()
            .map_err(|e| e.to_string())?,
    );
    rb.headers_mut()
        .insert("TTL", reqwest::header::HeaderValue::from(message.ttl));
    if let Some(urgency) = message.urgency {
        rb.headers_mut().insert(
            "Urgency",
            reqwest::header::HeaderValue::from_str(&urgency.to_string())
                .map_err(|e| e.to_string())?,
        );
    }
    rb.headers_mut().insert(
        reqwest::header::CONTENT_TYPE,
        reqwest::header::HeaderValue::from_static("application/octet-stream"),
    );
    for (name, value) in payload.crypto_headers {
        rb.headers_mut().insert(
            reqwest::header::HeaderName::from_bytes(name.as_bytes()).map_err(|e| e.to_string())?,
            reqwest::header::HeaderValue::from_bytes(value.as_bytes())
                .map_err(|e| e.to_string())?,
        );
    }
    *rb.body_mut() = Some(reqwest::Body::from(payload.content));
    let response = client.execute(rb).await.map_err(|e| e.to_string())?;
    Ok(response.status().as_u16())
}
