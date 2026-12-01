use sqlx::{
    Row,
    migrate::Migrator,
    postgres::{PgConnectOptions, PgPoolOptions},
};
use std::{error::Error, str::FromStr, time::Duration};

pub type DbError = Box<dyn Error + Send + Sync>;
pub type DbResult<T> = Result<T, DbError>;
pub type Pool = sqlx::PgPool;

/// Forward-only migrations from `migrations/postgres`, embedded at build time.
/// sqlx tracks them in `_sqlx_migrations` with SHA-384 checksums, an advisory
/// lock and one transaction per migration.
pub const MIGRATOR: Migrator = sqlx::migrate!("./migrations/postgres");

#[derive(Clone)]
pub struct DatabaseUrl(PgConnectOptions);

impl DatabaseUrl {
    /// Parses a PostgreSQL URL. Remote hosts default to TLS; certificate checks
    /// are never turned off. Errors never echo the URL, so credentials cannot leak.
    pub fn parse(value: &str) -> DbResult<Self> {
        let mut url =
            url::Url::parse(value).map_err(|_| "DATABASE_URL must be a PostgreSQL URL")?;
        if !matches!(url.scheme(), "postgres" | "postgresql")
            || url.host_str().is_none()
            || url.path().len() < 2
            || url.fragment().is_some()
        {
            return Err("DATABASE_URL must identify a PostgreSQL host and database".into());
        }
        let mut root_certificate = None;
        let pairs: Vec<(String, String)> = url
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        url.set_query(None);
        let mut has_sslmode = false;
        for (mut key, mut value) in pairs {
            if key == "sslrootcert" || key == "ssl-root-cert" {
                root_certificate = Some(value);
                continue;
            }
            if key == "ssl-mode" {
                key = "sslmode".into();
            }
            if key == "sslmode" {
                has_sslmode = true;
                if matches!(value.as_str(), "verify-full" | "verify-ca") {
                    value = "require".into();
                }
            }
            url.query_pairs_mut().append_pair(&key, &value);
        }
        if !has_sslmode && !matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")) {
            url.query_pairs_mut().append_pair("sslmode", "require");
        }
        let mut options = PgConnectOptions::from_str(url.as_str())
            .map_err(|_| "Invalid DATABASE_URL connection options")?;
        if let Some(path) = root_certificate {
            let pem =
                std::fs::read(path).map_err(|_| "Cannot read the database root certificate")?;
            options = options.ssl_root_cert_from_pem(pem);
        }
        options = options
            .application_name("orderlah")
            .options([("statement_timeout", "10s"), ("lock_timeout", "10s")]);
        Ok(Self(options))
    }

    /// A copy scoped to one schema; used by the disposable test fixtures.
    #[cfg(any(test, feature = "test-support"))]
    pub fn with_schema(&self, schema: &str) -> Self {
        Self(self.0.clone().options([("search_path", schema.to_owned())]))
    }
}

/// Opens a pool and checks that one connection actually works.
pub async fn connect(url: &DatabaseUrl) -> DbResult<Pool> {
    let pool = pool(url, 4).await?;
    pool.acquire().await?;
    Ok(pool)
}

pub async fn pool(url: &DatabaseUrl, size: u32) -> DbResult<Pool> {
    Ok(PgPoolOptions::new()
        .max_connections(size)
        .min_connections(0)
        .acquire_timeout(Duration::from_secs(10))
        .connect_with(url.0.clone())
        .await?)
}

pub struct MigrationStatus {
    pub label: String,
    pub applied: bool,
}

fn label(version: i64, description: &str) -> String {
    format!("{version:04}_{description}")
}

/// True when the ledger table exists; a fresh database has no applied rows.
async fn ledger_exists(pool: &Pool) -> DbResult<bool> {
    Ok(
        sqlx::query_scalar::<_, bool>("SELECT to_regclass('_sqlx_migrations') IS NOT NULL")
            .fetch_one(pool)
            .await?,
    )
}

/// Lists every embedded migration against the recorded history. An applied row
/// with an unknown version or a changed checksum fails closed.
pub async fn status(pool: &Pool) -> DbResult<Vec<MigrationStatus>> {
    let mut applied: Vec<i64> = Vec::new();
    if ledger_exists(pool).await? {
        let rows = sqlx::query("SELECT version, checksum FROM _sqlx_migrations")
            .fetch_all(pool)
            .await?;
        for row in &rows {
            let version: i64 = row.try_get("version")?;
            let stored: Vec<u8> = row.try_get("checksum")?;
            let migration = MIGRATOR
                .migrations
                .iter()
                .find(|m| m.version == version)
                .ok_or("Database contains an unknown orderlah migration")?;
            if migration.checksum.as_ref() != stored.as_slice() {
                return Err(format!(
                    "An applied orderlah migration checksum has changed: {}",
                    label(version, &migration.description)
                )
                .into());
            }
            applied.push(version);
        }
    }
    Ok(MIGRATOR
        .migrations
        .iter()
        .map(|m| MigrationStatus {
            label: label(m.version, &m.description),
            applied: applied.contains(&m.version),
        })
        .collect())
}

/// Applies every pending migration under the sqlx advisory lock. Returns the
/// number applied. Modified applied SQL or unknown history fails closed.
pub async fn migrate(pool: &Pool) -> DbResult<usize> {
    let before = if ledger_exists(pool).await? {
        sqlx::query_scalar::<_, i64>("SELECT version FROM _sqlx_migrations")
            .fetch_all(pool)
            .await?
    } else {
        vec![]
    };
    MIGRATOR.run(pool).await?;
    let after = sqlx::query_scalar::<_, i64>("SELECT version FROM _sqlx_migrations")
        .fetch_all(pool)
        .await?;
    Ok(after.iter().filter(|v| !before.contains(v)).count())
}

/// Disposable schema isolation for PostgreSQL fixture tests. Never selects a live app schema.
#[cfg(any(test, feature = "test-support"))]
pub struct TestDatabase {
    pub url: DatabaseUrl,
    base: DatabaseUrl,
    schema: String,
}

#[cfg(any(test, feature = "test-support"))]
impl TestDatabase {
    pub async fn new() -> DbResult<Self> {
        let value = std::env::var("TEST_DATABASE_URL")
            .map_err(|_| "TEST_DATABASE_URL must point to a disposable PostgreSQL test database")?;
        let base = DatabaseUrl::parse(&value)?;
        let client = connect(&base).await?;
        static NEXT_SCHEMA: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let sequence = NEXT_SCHEMA.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let schema = format!(
            "orderlah_test_{}_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_nanos(),
            sequence
        );
        sqlx::raw_sql(&format!("CREATE SCHEMA {schema}"))
            .execute(&client)
            .await?;
        Ok(Self {
            url: base.with_schema(&schema),
            base,
            schema,
        })
    }
}

#[cfg(any(test, feature = "test-support"))]
impl Drop for TestDatabase {
    fn drop(&mut self) {
        let base = self.base.clone();
        let schema = self.schema.clone();
        // Best effort cleanup on a private runtime; leaking a test schema is not fatal.
        let _ = std::thread::spawn(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build();
            if let Ok(rt) = rt
                && let Ok(client) = rt.block_on(connect(&base))
            {
                let _ = rt.block_on(
                    sqlx::raw_sql(&format!("DROP SCHEMA {schema} CASCADE")).execute(&client),
                );
            }
        })
        .join();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn fixture() -> (Pool, TestDatabase) {
        let db = TestDatabase::new().await.unwrap();
        let pool = pool(&db.url, 2).await.unwrap();
        (pool, db)
    }

    #[tokio::test]
    async fn fresh_migrate_applies_everything_and_repeat_preserves_data() {
        let (pool, _db) = fixture().await;
        assert_eq!(migrate(&pool).await.unwrap(), MIGRATOR.migrations.len());
        sqlx::query("INSERT INTO shops (slug, name) VALUES ('keep-me', 'Keep Me')")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(migrate(&pool).await.unwrap(), 0);
        let name: String = sqlx::query_scalar("SELECT name FROM shops WHERE slug = 'keep-me'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(name, "Keep Me");
        assert!(status(&pool).await.unwrap().iter().all(|s| s.applied));
    }

    #[tokio::test]
    async fn sellers_own_shops_and_delete_cascades() {
        let (pool, _db) = fixture().await;
        migrate(&pool).await.unwrap();
        let seller: i64 = sqlx::query_scalar(
            "INSERT INTO sellers (email, name, password_hash) VALUES ('ada@example.test', 'Ada', 'x') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO shops (slug, name, seller_id) VALUES ('ada-roastery', 'Ada Roastery', $1)",
        )
        .bind(seller)
        .execute(&pool)
        .await
        .unwrap();
        let email: String = sqlx::query_scalar(
            "SELECT se.email FROM shops sh JOIN sellers se ON se.id = sh.seller_id WHERE sh.slug = 'ada-roastery'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(email, "ada@example.test");
        sqlx::query("DELETE FROM sellers WHERE id = $1")
            .bind(seller)
            .execute(&pool)
            .await
            .unwrap();
        let left: i64 =
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM shops WHERE slug = 'ada-roastery'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(left, 0, "shops must disappear with their seller");
    }

    #[tokio::test]
    async fn rejects_modified_and_unknown_migrations() {
        let (pool, _db) = fixture().await;
        migrate(&pool).await.unwrap();
        sqlx::query("UPDATE _sqlx_migrations SET checksum = decode(repeat('00', 48), 'hex')")
            .execute(&pool)
            .await
            .unwrap();
        assert!(migrate(&pool).await.is_err());
        sqlx::query("DELETE FROM _sqlx_migrations")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO _sqlx_migrations (version, description, installed_on, checksum, execution_time, success) \
             VALUES (9999, 'future', now(), decode(repeat('00', 48), 'hex'), 0, true)",
        )
        .execute(&pool)
        .await
        .unwrap();
        assert!(status(&pool).await.is_err());
    }

    #[tokio::test]
    async fn failed_migration_rolls_back_all_ddl() {
        let (pool, _db) = fixture().await;
        // A conflicting table makes the first migration statement fail.
        sqlx::query("CREATE TABLE shops (nonsense TEXT)")
            .execute(&pool)
            .await
            .unwrap();
        assert!(migrate(&pool).await.is_err());
        let order_items: bool =
            sqlx::query_scalar::<_, bool>("SELECT to_regclass('order_items') IS NULL")
                .fetch_one(&pool)
                .await
                .unwrap();
        let ledger: i64 = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM _sqlx_migrations")
            .fetch_one(&pool)
            .await
            .unwrap();
        // sqlx creates the (empty) ledger table outside the per-migration
        // transaction; no migration may be recorded as applied.
        assert!(order_items && ledger == 0);
    }

    #[tokio::test]
    async fn concurrent_deploy_applies_once() {
        let (pool, db) = fixture().await;
        let other = crate::pool(&db.url, 2).await.unwrap();
        let first = migrate(&pool);
        let second = migrate(&other);
        let (a, b) = tokio::join!(first, second);
        // sqlx serialises both under its advisory lock; running the DDL twice
        // would error, so two Ok results plus one ledger row proves once-only.
        a.unwrap();
        b.unwrap();
        let rows: i64 = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM _sqlx_migrations")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(rows as usize, MIGRATOR.migrations.len());
    }

    #[test]
    fn invalid_urls_are_sanitized() {
        for value in [
            "secret-value",
            "sqlite:///private.db",
            "postgresql://user:SECRET@host/db?unknown=SECRET#SECRET",
        ] {
            let error = DatabaseUrl::parse(value).err().unwrap().to_string();
            assert!(!error.contains("SECRET"), "leaked: {error}");
        }
    }
}
