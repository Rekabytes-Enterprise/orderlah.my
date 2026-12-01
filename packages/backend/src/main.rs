use orderlah_backend::{AppState, config::Config, router, store::Store};
use std::sync::{Arc, Mutex};

#[tokio::main]
async fn main() {
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        // BIND_ADDR is required; without it the check fails instead of guessing.
        let ok = std::env::var("BIND_ADDR")
            .ok()
            .filter(|addr| !addr.trim().is_empty())
            .is_some_and(|addr| std::net::TcpStream::connect(addr.trim()).is_ok());
        std::process::exit(if ok { 0 } else { 1 });
    }
    let _ = dotenvy::dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "orderlah=info,orderlah_backend=info,tower_http=info".into()),
        )
        .init();
    if let Err(message) = run().await {
        eprintln!("{message}");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), String> {
    let config = Config::from_env()?;
    tokio::fs::create_dir_all(&config.upload_dir)
        .await
        .map_err(|_| "Cannot create UPLOAD_DIR".to_owned())?;
    match &config.shop {
        None => tracing::warn!("SHOP_TOKEN_SECRET is not set; shop API is off"),
        Some(shop) if shop.operator.is_none() => {
            tracing::info!("SHOP_USERNAME and SHOP_PASSWORD are not set; operator sign-in is off")
        }
        Some(_) => {}
    }
    match &config.r2 {
        Some(r2) => tracing::info!(bucket = r2.bucket_name(), "image uploads go to R2"),
        None => tracing::info!("R2 is not configured; image uploads stay in UPLOAD_DIR"),
    }
    let store = Store::open(&config.database_url).await?;
    let bind = config.bind;
    let state = AppState {
        config: Arc::new(config),
        store,
        login_gate: Arc::new(Mutex::new((0, 0))),
    };
    let listener = tokio::net::TcpListener::bind(bind)
        .await
        .map_err(|e| format!("Cannot bind {bind}: {e}"))?;
    tracing::info!(address = %bind, "orderlah API listening");
    axum::serve(listener, router(state))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .map_err(|e| e.to_string())
}
