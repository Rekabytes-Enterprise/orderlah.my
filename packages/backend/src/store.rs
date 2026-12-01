use crate::error::{ApiError, ApiResult};

#[derive(Clone)]
pub struct Store {
    pool: orderlah_db::Pool,
}

impl Store {
    /// Applies pending migrations, then opens the connection pool.
    pub async fn open(url: &orderlah_db::DatabaseUrl) -> Result<Self, String> {
        let url = url.clone();
        let pool = tokio::task::spawn_blocking(move || {
            let mut c = orderlah_db::connect(&url)?;
            orderlah_db::migrate(&mut c)?;
            orderlah_db::pool(&url, 8)
        })
        .await
        .map_err(|_| "Database initialization failed".to_owned())?
        .map_err(|e| e.to_string())?;
        Ok(Self { pool })
    }

    /// Runs `action` inside one transaction on a blocking thread.
    pub async fn run<T, F>(&self, action: F) -> ApiResult<T>
    where
        T: Send + 'static,
        F: FnOnce(&mut postgres::Transaction<'_>) -> ApiResult<T> + Send + 'static,
    {
        let pool = self.pool.clone();
        tokio::task::spawn_blocking(move || {
            let mut c = pool.get().map_err(|error| {
                tracing::error!(%error, "database pool unavailable");
                ApiError::storage()
            })?;
            let mut tx = c.transaction()?;
            let value = action(&mut tx)?;
            tx.commit()?;
            Ok(value)
        })
        .await
        .map_err(|_| ApiError::storage())?
    }
}
