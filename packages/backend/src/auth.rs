use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, Mac};
use rand::RngCore;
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
    /// Owning seller; 0 is the platform operator (SHOP_USERNAME).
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

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(value: &str) -> Option<Vec<u8>> {
    if !value.len().is_multiple_of(2) || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    (0..value.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&value[i..i + 2], 16).ok())
        .collect()
}

const PBKDF2_ITERATIONS: u32 = 100_000;
const PBKDF2_HASH_BYTES: usize = 32;

fn pbkdf2(password: &[u8], salt: &[u8], iterations: u32) -> [u8; PBKDF2_HASH_BYTES] {
    // PBKDF2-HMAC-SHA256, block 1, from the hmac/sha2 we already ship.
    let mut block = [0u8; 4];
    block.copy_from_slice(&1u32.to_be_bytes());
    let mut mac = Signature::new_from_slice(password).expect("any key size");
    mac.update(salt);
    mac.update(&block);
    let mut result = mac.finalize().into_bytes().as_slice().to_vec();
    let mut u = result.clone();
    for _ in 1..iterations {
        let mut mac = Signature::new_from_slice(password).expect("any key size");
        mac.update(&u);
        u = mac.finalize().into_bytes().to_vec();
        for (t, x) in result.iter_mut().zip(&u) {
            *t ^= x;
        }
    }
    result.try_into().expect("hmac sha256 output is 32 bytes")
}

/// Fixed-length XOR fold: no early exit on mismatch.
fn ct_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0u8;
    for (l, r) in left.iter().zip(right) {
        diff |= l ^ r;
    }
    diff == 0
}

/// Stored form: `pbkdf2-sha256$iterations$salt-hex$hash-hex`.
pub fn hash_password(password: &str) -> String {
    let mut salt = [0u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    let hash = pbkdf2(password.as_bytes(), &salt, PBKDF2_ITERATIONS);
    format!(
        "pbkdf2-sha256${PBKDF2_ITERATIONS}${}${}",
        hex(&salt),
        hex(&hash)
    )
}

pub fn verify_password(password: &str, stored: &str) -> bool {
    let parsed = (|| {
        let mut parts = stored.splitn(4, '$');
        (parts.next()? == "pbkdf2-sha256").then_some(())?;
        let iters = parts.next()?.parse::<u32>().ok()?;
        let salt = unhex(parts.next()?)?;
        let expected = unhex(parts.next()?)?;
        Some((iters, salt, expected))
    })();
    let Some((iters, salt, expected)) = parsed else {
        return false;
    };
    if salt.is_empty()
        || expected.len() != PBKDF2_HASH_BYTES
        || !(1_000..=5_000_000).contains(&iters)
    {
        return false;
    }
    let hash = pbkdf2(password.as_bytes(), &salt, iters);
    ct_eq(&hash, &expected)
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

/// Returns the seller id embedded in a valid token; 0 is the platform operator.
pub fn verify(token: &str, secret: &str, now: i64) -> Option<i64> {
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
        && claims.sub == "shop"
        && claims.iss == "orderlah"
        && claims.aud == "orderlah-shop"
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

    #[test]
    fn password_hashes_round_trip_and_reject() {
        let stored = hash_password("caffe-latte-9");
        assert!(stored.starts_with("pbkdf2-sha256$"));
        assert!(verify_password("caffe-latte-9", &stored));
        assert!(!verify_password("Caffe-latte-9", &stored));
        assert!(!verify_password("caffe-latte-9", "not-a-hash"));
        assert_ne!(hash_password("same"), hash_password("same"));
    }
}
