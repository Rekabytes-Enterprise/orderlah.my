//! Cloudflare R2 image storage behind the cdn.orderlah.my custom domain.
//!
//! When all five R2_* variables are set, uploads go to the bucket through the
//! S3 API and the stored image URL is `{R2_PUBLIC_URL}/{name}`. When none are
//! set, uploads stay on the local UPLOAD_DIR and are served at /uploads.

use axum::body::Bytes;
use rusty_s3::{Bucket, Credentials, S3Action, UrlStyle};
use std::time::Duration;

/// File names are random and never reused, so the CDN and browsers may keep
/// every object for a year.
pub const CACHE_CONTROL: &str = "public, max-age=31536000, immutable";

/// How long the signed PUT URL stays valid; the request is sent at once.
const SIGNED_FOR: Duration = Duration::from_secs(60);

pub struct R2 {
    bucket: Bucket,
    credentials: Credentials,
    /// Public origin of the bucket, such as https://cdn.orderlah.my, with no
    /// trailing slash.
    public_url: String,
    http: reqwest::Client,
}

impl R2 {
    /// Reads R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
    /// and R2_PUBLIC_URL through `var`. All empty turns R2 off; a partial set
    /// is an error.
    pub fn from_env(
        var: impl Fn(&str) -> String,
        production: bool,
    ) -> Result<Option<Self>, String> {
        let account = var("R2_ACCOUNT_ID");
        let key = var("R2_ACCESS_KEY_ID");
        let secret = var("R2_SECRET_ACCESS_KEY");
        let bucket = var("R2_BUCKET");
        let public = var("R2_PUBLIC_URL");
        let values = [&account, &key, &secret, &bucket, &public];
        if values.iter().all(|v| v.is_empty()) {
            return Ok(None);
        }
        if values.iter().any(|v| v.is_empty()) {
            return Err("Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_PUBLIC_URL together, or none of them".into());
        }
        if !account.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Err("R2_ACCOUNT_ID must be the account id from the R2 S3 API address".into());
        }
        let endpoint = reqwest::Url::parse(&format!("https://{account}.r2.cloudflarestorage.com"))
            .map_err(|_| "Invalid R2_ACCOUNT_ID")?;
        let bucket = Bucket::new(endpoint, UrlStyle::Path, bucket, "auto")
            .map_err(|_| "Invalid R2_BUCKET")?;

        let public_url = reqwest::Url::parse(&public).map_err(|_| "Invalid R2_PUBLIC_URL")?;
        let local_http = !production
            && public_url.scheme() == "http"
            && matches!(
                public_url.host_str(),
                Some("localhost" | "127.0.0.1" | "[::1]")
            );
        if (public_url.scheme() != "https" && !local_http)
            || public_url.host_str().is_none()
            || public_url.path() != "/"
            || public_url.query().is_some()
            || public_url.fragment().is_some()
            || !public_url.username().is_empty()
            || public_url.password().is_some()
        {
            return Err(
                "R2_PUBLIC_URL must be an https origin such as https://cdn.orderlah.my".into(),
            );
        }

        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|_| "Cannot build the R2 HTTP client")?;
        Ok(Some(Self {
            bucket,
            credentials: Credentials::new(key, secret),
            public_url: public_url.origin().ascii_serialization(),
            http,
        }))
    }

    pub fn bucket_name(&self) -> &str {
        self.bucket.name()
    }

    /// Signed PUT URL for `name`, with the content type and cache header
    /// signed so the request must carry the same values.
    fn signed_put(&self, name: &str, content_type: &str) -> reqwest::Url {
        let mut action = self.bucket.put_object(Some(&self.credentials), name);
        action
            .headers_mut()
            .insert("content-type", content_type.to_owned());
        action.headers_mut().insert("cache-control", CACHE_CONTROL);
        action.sign(SIGNED_FOR)
    }

    /// Stores the image and returns its public CDN URL.
    pub async fn put(
        &self,
        name: &str,
        content_type: &str,
        bytes: Bytes,
    ) -> Result<String, String> {
        let url = self.signed_put(name, content_type);
        let response = self
            .http
            .put(url)
            .header(reqwest::header::CONTENT_TYPE, content_type)
            .header(reqwest::header::CACHE_CONTROL, CACHE_CONTROL)
            .body(bytes)
            .send()
            .await
            .map_err(|error| format!("R2 request failed: {error}"))?;
        if !response.status().is_success() {
            return Err(format!("R2 answered {}", response.status()));
        }
        Ok(format!("{}/{name}", self.public_url))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> String {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        move |name| map.get(name).cloned().unwrap_or_default()
    }

    const FULL: &[(&str, &str)] = &[
        ("R2_ACCOUNT_ID", "5d4ae7ee3c87d6da8c90d5da8c93ea1f"),
        ("R2_ACCESS_KEY_ID", "key"),
        ("R2_SECRET_ACCESS_KEY", "secret"),
        ("R2_BUCKET", "orderlah"),
        ("R2_PUBLIC_URL", "https://cdn.orderlah.my/"),
    ];

    #[test]
    fn empty_turns_r2_off() {
        assert!(R2::from_env(env(&[]), true).unwrap().is_none());
    }

    #[test]
    fn partial_settings_are_rejected() {
        assert!(R2::from_env(env(&FULL[..4]), true).is_err());
    }

    #[test]
    fn public_url_must_be_an_https_origin() {
        for bad in [
            "http://cdn.orderlah.my",
            "https://cdn.orderlah.my/img",
            "https://cdn.orderlah.my/?a=1",
        ] {
            let mut pairs = FULL[..4].to_vec();
            pairs.push(("R2_PUBLIC_URL", bad));
            assert!(R2::from_env(env(&pairs), true).is_err(), "{bad}");
        }
    }

    #[test]
    fn signs_a_path_style_put_with_both_headers() {
        let r2 = R2::from_env(env(FULL), true).unwrap().unwrap();
        assert_eq!(r2.public_url, "https://cdn.orderlah.my");
        assert_eq!(r2.bucket_name(), "orderlah");
        let url = r2.signed_put("a.webp", "image/webp");
        assert_eq!(
            url.host_str(),
            Some("5d4ae7ee3c87d6da8c90d5da8c93ea1f.r2.cloudflarestorage.com")
        );
        assert_eq!(url.path(), "/orderlah/a.webp");
        let query = url.query().unwrap();
        assert!(
            query.contains("X-Amz-SignedHeaders=cache-control%3Bcontent-type%3Bhost"),
            "{query}"
        );
        assert!(query.contains("%2Fauto%2Fs3%2Faws4_request"), "{query}");
    }
}
