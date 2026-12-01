use native_tls::{Certificate, TlsConnector};
use postgres::{Client, Config, config::SslMode};
use postgres_native_tls::MakeTlsConnector;
use r2d2_postgres::PostgresConnectionManager;
use sha2::{Digest, Sha256};
use std::{
    error::Error,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

pub type DbResult<T> = Result<T, Box<dyn Error + Send + Sync>>;
pub type Pool = r2d2::Pool<PostgresConnectionManager<MakeTlsConnector>>;
const MIGRATION_LOCK: i64 = 7_206_930_001;

#[derive(Clone)]
pub struct DatabaseUrl {
    config: Config,
    root_certificate: Option<String>,
}

impl DatabaseUrl {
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
        for (key, value) in pairs {
            if key == "sslrootcert" {
                root_certificate = Some(value);
                continue;
            }
            let value = if key == "sslmode" && matches!(value.as_str(), "verify-full" | "verify-ca")
            {
                "require".to_owned()
            } else {
                value
            };
            url.query_pairs_mut().append_pair(&key, &value);
        }
        let mut config: Config = url
            .as_str()
            .parse()
            .map_err(|_| "Invalid DATABASE_URL connection options")?;
        // Remote hosts default to TLS; certificate checks are never turned off.
        if !url.query_pairs().any(|(k, _)| k == "sslmode")
            && !matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
        {
            config.ssl_mode(SslMode::Require);
        }
        config
            .connect_timeout(Duration::from_secs(10))
            .application_name("orderlah");
        Ok(Self {
            config,
            root_certificate,
        })
    }

    fn tls(&self) -> DbResult<MakeTlsConnector> {
        let mut builder = TlsConnector::builder();
        if let Some(path) = &self.root_certificate {
            let pem =
                std::fs::read(path).map_err(|_| "Cannot read the database root certificate")?;
            builder.add_root_certificate(Certificate::from_pem(&pem)?);
        }
        Ok(MakeTlsConnector::new(builder.build()?))
    }
}

pub fn connect(url: &DatabaseUrl) -> DbResult<Client> {
    let mut client = url
        .config
        .connect(url.tls()?)
        .map_err(|_| "PostgreSQL connection failed; check DATABASE_URL, access and TLS")?;
    client
        .batch_execute("SET statement_timeout='10s'; SET lock_timeout='10s'")
        .map_err(|_| "Database session configuration failed")?;
    Ok(client)
}

#[derive(Debug)]
struct SessionSettings;
impl r2d2::CustomizeConnection<Client, postgres::Error> for SessionSettings {
    fn on_acquire(&self, client: &mut Client) -> Result<(), postgres::Error> {
        client.batch_execute("SET statement_timeout='10s'; SET lock_timeout='10s'")
    }
}

pub fn pool(url: &DatabaseUrl, size: u32) -> DbResult<Pool> {
    let manager = PostgresConnectionManager::new(url.config.clone(), url.tls()?);
    Ok(r2d2::Pool::builder()
        .max_size(size)
        .min_idle(Some(0))
        .connection_timeout(Duration::from_secs(10))
        .error_handler(Box::new(QuietPoolErrors))
        .connection_customizer(Box::new(SessionSettings))
        .build(manager)?)
}

#[derive(Debug)]
struct QuietPoolErrors;
impl r2d2::HandleError<postgres::Error> for QuietPoolErrors {
    fn handle_error(&self, _error: postgres::Error) {}
}

struct Migration {
    version: &'static str,
    sql: &'static str,
}

/// Forward-only. Never edit a migration after it has been applied anywhere.
const MIGRATIONS: &[Migration] = &[Migration {
    version: "0001_initial",
    sql: include_str!("../migrations/postgres/0001_initial.sql"),
}];

pub struct MigrationStatus {
    pub version: &'static str,
    pub applied: bool,
}

fn checksum(sql: &str) -> String {
    format!("{:x}", Sha256::digest(sql.as_bytes()))
}

fn check<C: postgres::GenericClient>(connection: &mut C) -> DbResult<Vec<MigrationStatus>> {
    let rows = connection.query(
        "SELECT version, checksum FROM orderlah_schema_migrations",
        &[],
    )?;
    for row in &rows {
        let version: String = row.try_get(0)?;
        let stored: String = row.try_get(1)?;
        let migration = MIGRATIONS
            .iter()
            .find(|m| m.version == version)
            .ok_or("Database contains an unknown orderlah migration")?;
        if stored != checksum(migration.sql) {
            return Err("An applied orderlah migration checksum has changed".into());
        }
    }
    Ok(MIGRATIONS
        .iter()
        .map(|m| MigrationStatus {
            version: m.version,
            applied: rows.iter().any(|r| r.get::<_, String>(0) == m.version),
        })
        .collect())
}

pub fn status(connection: &mut Client) -> DbResult<Vec<MigrationStatus>> {
    let exists: bool = connection
        .query_one(
            "SELECT to_regclass('orderlah_schema_migrations') IS NOT NULL",
            &[],
        )?
        .try_get(0)?;
    if !exists {
        return Ok(MIGRATIONS
            .iter()
            .map(|m| MigrationStatus {
                version: m.version,
                applied: false,
            })
            .collect());
    }
    check(connection)
}

pub fn migrate(connection: &mut Client) -> DbResult<usize> {
    let mut tx = connection
        .build_transaction()
        .isolation_level(postgres::IsolationLevel::ReadCommitted)
        .start()?;
    tx.query_one("SELECT pg_advisory_xact_lock($1)", &[&MIGRATION_LOCK])?;
    tx.batch_execute(
        "CREATE TABLE IF NOT EXISTS orderlah_schema_migrations(version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at BIGINT NOT NULL)",
    )?;
    let statuses = check(&mut tx)?;
    let mut applied = 0;
    for (migration, state) in MIGRATIONS.iter().zip(statuses) {
        if !state.applied {
            tx.batch_execute(migration.sql)?;
            let now = i64::try_from(SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs())?;
            tx.execute(
                "INSERT INTO orderlah_schema_migrations(version, checksum, applied_at) VALUES ($1, $2, $3)",
                &[&migration.version, &checksum(migration.sql), &now],
            )?;
            applied += 1;
        }
    }
    tx.commit()?;
    Ok(applied)
}

/// Loads the demo cafes, but only into an empty catalog so real data is never touched.
pub fn seed_demo(connection: &mut Client) -> DbResult<bool> {
    let mut tx = connection.transaction()?;
    let shops: i64 = tx
        .query_one("SELECT COUNT(*) FROM shops", &[])?
        .try_get(0)?;
    if shops > 0 {
        return Ok(false);
    }
    tx.batch_execute(include_str!("../seed/demo.sql"))?;
    tx.commit()?;
    Ok(true)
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
    pub fn new() -> DbResult<Self> {
        let value = std::env::var("TEST_DATABASE_URL")
            .map_err(|_| "TEST_DATABASE_URL must point to a disposable PostgreSQL test database")?;
        let base = DatabaseUrl::parse(&value)?;
        let mut client = connect(&base)?;
        static NEXT_SCHEMA: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let sequence = NEXT_SCHEMA.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let schema = format!(
            "orderlah_test_{}_{}_{}",
            std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos(),
            sequence
        );
        client.batch_execute(&format!("CREATE SCHEMA {schema}"))?;
        let mut url = base.clone();
        url.config.options(&format!(
            "-c search_path={schema} -c default_transaction_isolation=repeatable\\ read"
        ));
        Ok(Self { url, base, schema })
    }
}

#[cfg(any(test, feature = "test-support"))]
impl Drop for TestDatabase {
    fn drop(&mut self) {
        let base = self.base.clone();
        let schema = self.schema.clone();
        let _ = std::thread::spawn(move || {
            if let Ok(mut c) = connect(&base) {
                let _ = c.batch_execute(&format!("DROP SCHEMA {schema} CASCADE"));
            }
        })
        .join();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fresh_migrate_applies_everything_and_repeat_preserves_data() {
        let db = TestDatabase::new().unwrap();
        let mut c = connect(&db.url).unwrap();
        assert_eq!(migrate(&mut c).unwrap(), MIGRATIONS.len());
        c.execute(
            "INSERT INTO shops (slug, name) VALUES ('keep-me', 'Keep Me')",
            &[],
        )
        .unwrap();
        assert_eq!(migrate(&mut c).unwrap(), 0);
        assert_eq!(
            c.query_one("SELECT name FROM shops WHERE slug = 'keep-me'", &[])
                .unwrap()
                .get::<_, String>(0),
            "Keep Me"
        );
        assert!(status(&mut c).unwrap().iter().all(|s| s.applied));
    }

    #[test]
    fn seed_loads_once_and_never_touches_a_filled_catalog() {
        let db = TestDatabase::new().unwrap();
        let mut c = connect(&db.url).unwrap();
        migrate(&mut c).unwrap();
        assert!(seed_demo(&mut c).unwrap());
        assert!(!seed_demo(&mut c).unwrap());
        c.execute("DELETE FROM shops", &[]).unwrap();
        c.execute(
            "INSERT INTO shops (slug, name) VALUES ('mine', 'Mine')",
            &[],
        )
        .unwrap();
        assert!(!seed_demo(&mut c).unwrap());
        assert_eq!(
            c.query_one("SELECT COUNT(*) FROM shops", &[])
                .unwrap()
                .get::<_, i64>(0),
            1
        );
    }

    #[test]
    fn rejects_modified_and_unknown_migrations() {
        let db = TestDatabase::new().unwrap();
        let mut c = connect(&db.url).unwrap();
        migrate(&mut c).unwrap();
        c.execute(
            "UPDATE orderlah_schema_migrations SET checksum = 'changed'",
            &[],
        )
        .unwrap();
        assert!(migrate(&mut c).is_err());
        c.execute("DELETE FROM orderlah_schema_migrations", &[])
            .unwrap();
        c.execute(
            "INSERT INTO orderlah_schema_migrations VALUES ('future', 'x', 0)",
            &[],
        )
        .unwrap();
        assert!(status(&mut c).is_err());
    }

    #[test]
    fn failed_migration_rolls_back_all_ddl() {
        let db = TestDatabase::new().unwrap();
        let mut c = connect(&db.url).unwrap();
        // A conflicting table makes the first migration statement fail.
        c.batch_execute("CREATE TABLE shops (nonsense TEXT)")
            .unwrap();
        assert!(migrate(&mut c).is_err());
        assert!(
            c.query_one("SELECT to_regclass('order_items') IS NULL", &[])
                .unwrap()
                .get::<_, bool>(0)
        );
        assert!(
            c.query_one(
                "SELECT to_regclass('orderlah_schema_migrations') IS NULL",
                &[]
            )
            .unwrap()
            .get::<_, bool>(0)
        );
    }

    #[test]
    fn concurrent_deploy_applies_once() {
        let db = TestDatabase::new().unwrap();
        let a = db.url.clone();
        let b = a.clone();
        let first = std::thread::spawn(move || migrate(&mut connect(&a).unwrap()).unwrap());
        let second = std::thread::spawn(move || migrate(&mut connect(&b).unwrap()).unwrap());
        assert_eq!(
            first.join().unwrap() + second.join().unwrap(),
            MIGRATIONS.len()
        );
    }

    #[test]
    fn invalid_urls_are_sanitized() {
        for value in [
            "secret-value",
            "sqlite:///private.db",
            "postgresql://user:SECRET@host/db?unknown=SECRET#SECRET",
        ] {
            let error = DatabaseUrl::parse(value).err().unwrap().to_string();
            assert!(!error.contains("SECRET"));
        }
    }
}
