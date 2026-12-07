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
    let (uri, headers, body) = build_push_request(push, info, payload)?;
    let mut rb = reqwest::Request::new(
        reqwest::Method::POST,
        uri.parse::<reqwest::Url>().map_err(|e| e.to_string())?,
    );
    for (name, value) in headers {
        rb.headers_mut().insert(
            reqwest::header::HeaderName::from_bytes(name.as_bytes()).map_err(|e| e.to_string())?,
            reqwest::header::HeaderValue::from_bytes(value.as_bytes())
                .map_err(|e| e.to_string())?,
        );
    }
    *rb.body_mut() = Some(reqwest::Body::from(body));
    let response = client.execute(rb).await.map_err(|e| e.to_string())?;
    Ok(response.status().as_u16())
}

/// The wire request: uri, headers, encrypted body.
type PushRequest = (String, Vec<(String, String)>, Vec<u8>);

/// Builds the exact wire request. Kept pure so a test can pin the header
/// set against the reference web-push format.
fn build_push_request(
    push: &Push,
    info: &SubscriptionInfo,
    payload: &[u8],
) -> Result<PushRequest, String> {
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
    // web-push speaks http 0.2 types; rebuild the request by value. The
    // VAPID Authorization header arrives inside the payload's crypto
    // headers.
    let payload = message.payload.ok_or_else(|| "empty payload".to_owned())?;
    let mut headers = vec![
        ("TTL".to_owned(), message.ttl.to_string()),
        (
            "Urgency".to_owned(),
            message
                .urgency
                .map(|u| u.to_string())
                .unwrap_or_else(|| "normal".to_owned()),
        ),
        (
            "Content-Type".to_owned(),
            "application/octet-stream".to_owned(),
        ),
        // The web-push crate omits this for Aes128Gcm, but browsers need it
        // to pick the RFC8188 body layout; without it Chromium fails to
        // decrypt and drops the push event silently.
        ("Content-Encoding".to_owned(), "aes128gcm".to_owned()),
    ];
    for (name, value) in payload.crypto_headers {
        headers.push((name.to_owned(), value));
    }
    Ok((message.endpoint.to_string(), headers, payload.content))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn push_request_matches_reference_format() {
        let push = Push {
            public_key: "BLNbLHKuN09dxIVZsYx-xvSE7bTBqk-DWckVwJjv7pYbYbJEgTGFqCMLXvVlSIPLs7bNoQODX0uTFw3dXz9TaTU".to_owned(),
            private_key: "IQ9Ur0ykXoHS9gzfYX0aBjy9lvdrjx_PFUXmie9YRcY".to_owned(),
            subject: "mailto:admin@orderlah.my".to_owned(),
        };
        let info = SubscriptionInfo::new(
            "https://fcm.googleapis.com/fcm/send/abc:xyz",
            "BLMbF9ffKBiWQLCKvTHb6LO8Nb6dcUh6TItC455vu2kElga6PQvUmaFyCdykxY2nOSSL3yKgfbmFLRTUaGv4yV8",
            "xS03Fi5ErfTNH_l9WHE9Ig",
        );
        let (uri, headers, body) = build_push_request(&push, &info, b"hello").unwrap();
        assert_eq!(uri, "https://fcm.googleapis.com/fcm/send/abc:xyz");
        let names: Vec<String> = headers.iter().map(|(n, _)| n.to_lowercase()).collect();
        println!("headers={names:?} body={}", body.len());
        assert!(names.contains(&"ttl".to_owned()));
        assert!(names.contains(&"authorization".to_owned()));
        assert!(names.contains(&"content-encoding".to_owned()));
        // RFC8188: the salt and keyid travel in the body. A Crypto-Key or
        // Encryption header alongside aes128gcm makes Chromium fail to
        // decrypt and drop the push event silently.
        assert!(!names.contains(&"crypto-key".to_owned()));
        assert!(!names.contains(&"encryption".to_owned()));
        assert!(!body.is_empty());
    }
}
