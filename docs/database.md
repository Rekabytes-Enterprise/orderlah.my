# Database and migrations

`packages/db` owns the PostgreSQL connection/TLS configuration, the versioned SQL and the `orderlah-db` migration CLI, all built on **sqlx 0.8** (latest line compatible with our pinned Rust 1.93; sqlx 0.9 needs Rust 1.94). Both the backend and the migrator use `DATABASE_URL`; the db package's local `.env` must point at the same database as the backend. Queries elsewhere in the backend run through the same sqlx pool (`store.rs`).

## Migration lifecycle

- Migrations are forward-only SQL files in `packages/db/migrations/postgres/`, named `NNNN_description.sql`. sqlx parses the leading digits as the numeric version (`0001_initial.sql` → version 1, description `initial`) and the file stem's tail as the description shown in status output.
- `src/lib.rs` embeds the whole folder with `sqlx::migrate!("./migrations/postgres")`. To add a migration: drop in the next numbered `.sql` file; the macro picks it up at compile time. Never edit an applied migration.
- A batch acquires a session-level advisory lock, creates the `_sqlx_migrations` ledger if missing, then applies each pending migration in its own transaction with a SHA-384 checksum recorded. Concurrent deploys apply each migration once.
- The batch fails closed: modified applied checksums (`VersionMismatch`), unknown applied versions and failing statements abort. DDL inside the failed migration rolls back.
- Commands: `pnpm db:migrate:deploy`, `pnpm db:migrate:status` (also `pnpm db:bootstrap` as an alias for deploy). The backend additionally runs pending migrations on startup (`Store::open`).
- There are no seeds and no demo data. Sellers sign in with their Reka Bytes account via the OIDC endpoints in `packages/backend/src/routes/reka.rs` (first sign-in creates or links the `sellers` row by issuer + subject), and only ever see their own rows (max 2 shops per seller); the optional platform operator (`SHOP_USERNAME`, token seller id 0) sees everything. Sellers created by sign-in are never the operator. Legacy shops with a NULL owner stay operator-owned.

## URLs and TLS

`DatabaseUrl::parse` keeps the Rooxcode rules on top of sqlx options: fragments rejected, `sslmode=verify-full/verify-ca` downgraded to `require` with `sslrootcert` honoured, non-localhost defaults to `sslmode=require`, statement/lock timeouts of 10s and `application_name=orderlah` set per session. Parse errors never echo the URL, so credentials cannot leak into logs.

## Tests

`cargo test -p orderlah-db` needs `TEST_DATABASE_URL` pointing at a disposable database, for example:

```bash
createdb orderlah_test --owner cafe
export TEST_DATABASE_URL="postgresql://cafe:PASSWORD@127.0.0.1:5432/orderlah_test?sslmode=disable"
```

Each test creates its own generated `orderlah_test_*` schema (connection `search_path`-scoped) and drops it afterwards; missing configuration fails instead of silently skipping. Coverage: repeat migrations, concurrent deploy, DDL rollback, modified/unknown histories, seed gating and URL sanitisation. The backend depends on `orderlah-db` with the `test-support` feature so its own fixture tests can reuse `TestDatabase`.

## Ledger history

The runner has had three ledger names: `cafe_schema_migrations` (project start), `orderlah_schema_migrations` (custom sqlx-era runner) and now `_sqlx_migrations`. On an existing dev database upgraded straight from the custom runner, insert a matching row before first start, or simply drop the app tables and `pnpm db:seed`:

```sql
CREATE TABLE IF NOT EXISTS _sqlx_migrations(version BIGINT PRIMARY KEY, description TEXT NOT NULL,
  installed_on TIMESTAMPTZ NOT NULL DEFAULT now(), checksum BYTEA NOT NULL,
  execution_time BIGINT NOT NULL, success BOOLEAN NOT NULL DEFAULT true);
-- sqlx stores SHA-384 over the raw file bytes:
INSERT INTO _sqlx_migrations(version, description, checksum, execution_time, success)
VALUES (1, 'initial', decode('<shasum -a 384 packages/db/migrations/postgres/0001_initial.sql>', 'hex'), 0, true);
DROP TABLE IF EXISTS orderlah_schema_migrations;
```

The old `orderlah_schema_migrations` table has been dropped from the local dev database already.
