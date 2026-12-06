pub mod auth;
pub mod config;
pub mod error;
pub mod models;
pub mod routes;
pub mod storage;
pub mod store;

use axum::{
    Json, Router,
    http::{HeaderValue, header},
    response::Html,
    routing::get,
};
use serde_json::json;
use std::sync::{Arc, Mutex};
use tower_http::{services::ServeDir, set_header::SetResponseHeaderLayer, trace::TraceLayer};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<config::Config>,
    pub store: store::Store,
    /// (minute, attempts) for the customer receipt upload throttle.
    pub receipt_gate: Arc<Mutex<(i64, u32)>>,
    /// (minute, attempts) for the admin key sign-in throttle.
    pub admin_gate: Arc<Mutex<(i64, u32)>>,
    /// Order changes fan out here as (shop_id, order_id) for SSE subscribers.
    pub order_events: tokio::sync::broadcast::Sender<(i64, String)>,
}

impl AppState {
    pub fn new(config: config::Config, store: store::Store) -> Self {
        let (order_events, _) = tokio::sync::broadcast::channel(256);
        Self {
            config: Arc::new(config),
            store,
            receipt_gate: Arc::new(Mutex::new((0, 0))),
            admin_gate: Arc::new(Mutex::new((0, 0))),
            order_events,
        }
    }

    /// Best-effort publish; errors only when there are no subscribers, which
    /// is fine — SSE clients resubscribe and refetch the current row.
    pub fn publish_order(&self, shop_id: i64, order_id: &str) {
        let _ = self.order_events.send((shop_id, order_id.to_owned()));
    }
}

pub fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or_default()
}

/// The API v1 OpenAPI 3.1 spec, kept at repo-root `docs/openapi.json` and
/// embedded at build time. The same file is the source of truth for `/docs`.
const OPENAPI_JSON: &str = include_str!("../../../docs/openapi.json");

/// Scalar API reference served from the CDN; reads `/openapi.json` same-origin.
const DOCS_HTML: &str = r#"<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>orderlah.my API v1</title>
    <style>body{margin:0;background:#fff}</style>
  </head>
  <body>
    <script id="api-reference" data-url="/openapi.json"></script>
    <script async type="module" src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>
"#;

pub fn router(state: AppState) -> Router {
    let uploads = Router::new()
        .fallback_service(ServeDir::new(&state.config.upload_dir))
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=31536000, immutable"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ));
    Router::new()
        .route("/readyz", get(|| async { Json(json!({ "ok": true })) }))
        .route(
            "/openapi.json",
            get(|| async {
                (
                    [
                        (header::CONTENT_TYPE, "application/json"),
                        (header::CACHE_CONTROL, "no-cache"),
                    ],
                    OPENAPI_JSON,
                )
            }),
        )
        .route("/docs", get(|| async { Html(DOCS_HTML) }))
        .nest("/v1", routes::public::router())
        .nest("/v1/auth", routes::webauth::router())
        .nest("/v1/loyalty", routes::loyalty::router())
        .nest("/v1/shop", routes::shop::router(state.clone()))
        .nest("/v1/admin", routes::admin::router(state.clone()))
        .nest_service("/uploads", uploads.with_state(()))
        .fallback(|| async { error::ApiError::not_found("Not found") })
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
