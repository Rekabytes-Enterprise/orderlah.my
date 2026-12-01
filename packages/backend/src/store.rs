use crate::error::{ApiError, ApiResult};
use sqlx::postgres::PgTransaction;

#[derive(Clone)]
pub struct Store {
    pool: orderlah_db::Pool,
}

impl Store {
    /// Opens the connection pool, then applies pending migrations: starting
    /// the backend runs the database forward to the embedded schema.
    pub async fn open(url: &orderlah_db::DatabaseUrl) -> Result<Self, String> {
        let pool = orderlah_db::pool(url, 8).await.map_err(|e| e.to_string())?;
        // Fail fast on a dead database instead of on the first request.
        let _probe = pool.acquire().await.map_err(|e| e.to_string())?;
        orderlah_db::migrate(&pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(Self { pool })
    }

    pub fn pool(&self) -> &orderlah_db::Pool {
        &self.pool
    }

    /// Starts one transaction; single-statement reads use `pool()` directly.
    pub async fn tx(&self) -> ApiResult<PgTransaction<'static>> {
        self.pool.begin().await.map_err(|error| {
            tracing::error!(%error, "database pool unavailable");
            ApiError::storage()
        })
    }
}
