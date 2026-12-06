use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha256;

pub const SESSION_SECONDS: i64 = 8 * 60 * 60;
type Signature = Hmac<Sha256>;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Header {
    alg: String,
    typ: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Claims {
    sub: String,
    iss: String,
    aud: String,
    jti: String,
    /// Owning seller id.
    sid: i64,
    iat: i64,
    exp: i64,
}

pub fn safe_equal(left: &str, right: &str) -> bool {
    // Compare fixed-width MACs so timing does not leak the credential length.
    let mut a = Signature::new_from_slice(b"orderlah-credential-comparison").expect("any key size");
    a.update(left.as_bytes());
    let mut b = Signature::new_from_slice(b"orderlah-credential-comparison").expect("any key size");
    b.update(right.as_bytes());
    a.verify_slice(&b.finalize().into_bytes()).is_ok()
}

pub fn issue(secret: &str, now: i64, seller_id: i64) -> String {
    let header = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&Header {
            alg: "HS256".into(),
            typ: "JWT".into(),
        })
        .expect("serializable"),
    );
    let claims = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&Claims {
            sub: "shop".into(),
            iss: "orderlah".into(),
            aud: "orderlah-shop".into(),
            jti: uuid::Uuid::new_v4().to_string(),
            sid: seller_id,
            iat: now,
            exp: now + SESSION_SECONDS,
        })
        .expect("serializable"),
    );
    let data = format!("{header}.{claims}");
    let mut mac = Signature::new_from_slice(secret.as_bytes()).expect("any key size");
    mac.update(data.as_bytes());
    format!(
        "{data}.{}",
        URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes())
    )
}

/// Returns the seller id embedded in a valid token.
pub fn verify(token: &str, secret: &str, now: i64) -> Option<i64> {
    verify_claims(token, secret, now, "shop", "orderlah-shop")
}

/// Customer tokens: same shape as shop tokens but a different audience and
/// subject, so a seller session can never authorize a web order.
pub fn issue_customer(secret: &str, now: i64, customer_id: i64) -> String {
    let header = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&Header {
            alg: "HS256".into(),
            typ: "JWT".into(),
        })
        .expect("serializable"),
    );
    let claims = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&Claims {
            sub: "customer".into(),
            iss: "orderlah".into(),
            aud: "orderlah-web".into(),
            jti: uuid::Uuid::new_v4().to_string(),
            sid: customer_id,
            iat: now,
            exp: now + SESSION_SECONDS,
        })
        .expect("serializable"),
    );
    let data = format!("{header}.{claims}");
    let mut mac = Signature::new_from_slice(secret.as_bytes()).expect("any key size");
    mac.update(data.as_bytes());
    format!(
        "{data}.{}",
        URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes())
    )
}

/// Returns the customer id embedded in a valid customer token.
pub fn verify_customer(token: &str, secret: &str, now: i64) -> Option<i64> {
    verify_claims(token, secret, now, "customer", "orderlah-web")
}

/// Super-admin tokens: fixed sid 0, own subject and audience, so neither a
/// seller nor a customer session can ever authorize the admin API.
pub fn issue_admin(secret: &str, now: i64) -> String {
    let header = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&Header {
            alg: "HS256".into(),
            typ: "JWT".into(),
        })
        .expect("serializable"),
    );
    let claims = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(&Claims {
            sub: "admin".into(),
            iss: "orderlah".into(),
            aud: "orderlah-admin".into(),
            jti: uuid::Uuid::new_v4().to_string(),
            sid: 0,
            iat: now,
            exp: now + SESSION_SECONDS,
        })
        .expect("serializable"),
    );
    let data = format!("{header}.{claims}");
    let mut mac = Signature::new_from_slice(secret.as_bytes()).expect("any key size");
    mac.update(data.as_bytes());
    format!(
        "{data}.{}",
        URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes())
    )
}

/// True when the token is a valid admin session.
pub fn verify_admin(token: &str, secret: &str, now: i64) -> bool {
    verify_claims(token, secret, now, "admin", "orderlah-admin").is_some()
}

fn verify_claims(token: &str, secret: &str, now: i64, sub: &str, aud: &str) -> Option<i64> {
    if token.len() > 2048 || secret.is_empty() {
        return None;
    }
    let parts: Vec<_> = token.split('.').collect();
    let [header, payload, signature] = parts.as_slice() else {
        return None;
    };
    let Ok(signature) = URL_SAFE_NO_PAD.decode(signature) else {
        return None;
    };
    let mut mac = Signature::new_from_slice(secret.as_bytes()).expect("any key size");
    mac.update(format!("{header}.{payload}").as_bytes());
    if mac.verify_slice(&signature).is_err() {
        return None;
    }
    let header = URL_SAFE_NO_PAD
        .decode(header)
        .ok()
        .and_then(|v| serde_json::from_slice::<Header>(&v).ok());
    let claims = URL_SAFE_NO_PAD
        .decode(payload)
        .ok()
        .and_then(|v| serde_json::from_slice::<Claims>(&v).ok());
    let (Some(header), Some(claims)) = (header, claims) else {
        return None;
    };
    let ok = header.alg == "HS256"
        && header.typ == "JWT"
        && claims.sub == sub
        && claims.iss == "orderlah"
        && claims.aud == aud
        && uuid::Uuid::parse_str(&claims.jti).is_ok()
        && claims.sid >= 0
        && claims.iat > 0
        && claims.iat <= now + 30
        && claims.exp > now
        && claims.exp.checked_sub(claims.iat) == Some(SESSION_SECONDS);
    ok.then_some(claims.sid)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_reject_tampering_expiry_and_other_keys() {
        let token = issue("fixture-key", 1000, 0);
        assert_eq!(verify(&token, "fixture-key", 1001), Some(0));
        assert_eq!(verify(&token, "other-key", 1001), None);
        assert_eq!(verify(&token, "fixture-key", 1000 + SESSION_SECONDS), None);
        assert_eq!(verify(&(token + "x"), "fixture-key", 1001), None);
        assert_eq!(verify("a.b.c", "fixture-key", 1001), None);
        assert!(safe_equal("same", "same"));
        assert!(!safe_equal("same", "different"));
    }

    #[test]
    fn tokens_carry_the_seller_id() {
        let token = issue("fixture-key", 1000, 42);
        assert_eq!(verify(&token, "fixture-key", 1001), Some(42));
    }
}
