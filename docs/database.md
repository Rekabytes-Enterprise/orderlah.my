# Database and migrations

`packages/db` owns the PostgreSQL connection/TLS configuration, the versioned SQL and the `orderlah-db` migration CLI. Both the backend and the migrator use `DATABASE_URL`; the db package's local `.env` must point at the same database as the backend.

## Migration lifecycle

- Migrations are forward-only SQL files in `packages/db/migrations/postgres/`, named `NNNN_description.sql`. The file stem is the migration version.
- `src/lib.rs` embeds each file with `include_str!` into a static `MIGRATIONS` list. Add the new `Migration { version, sql }` entry at the end when you add a file; never edit or reorder an applied migration.
- A migration batch runs in one transaction under a `pg_advisory_xact_lock`, so concurrent deploys apply each migration exactly once. Every applied version is recorded in `orderlah_schema_migrations` with a SHA-256 checksum of its SQL.
- The batch fails closed: modified applied SQL, an unknown version row or a failing statement aborts with nothing committed, and the DDL rolls back.
- Commands: `pnpm db:migrate:deploy`, `pnpm db:migrate:status` (also `pnpm db:bootstrap` as an alias for deploy). The backend additionally runs pending migrations on startup.
- `pnpm db:seed` deploys migrations, then loads `seed/demo.sql` only while the `shops` table is empty. No resets, no demo data into a live catalog.

## URLs and TLS

Remote hosts default to `sslmode=require`; `verify-full`/`verify-ca` are downgraded to `require` with `sslrootcert` honoured. Local development uses `?sslmode=disable`. Parse errors never echo the URL, so credentials cannot leak into logs.

## Tests

`cargo test -p orderlah-db` needs `TEST_DATABASE_URL` pointing at a disposable database, for example:

```bash
createdb orderlah_test --owner cafe
export TEST_DATABASE_URL="postgresql://cafe:PASSWORD@127.0.0.1:5432/orderlah_test?sslmode=disable"
```

Each test creates its own generated `orderlah_test_*` schema (search_path-scoped) and drops it afterwards; missing configuration fails instead of silently skipping. Coverage: repeat migrations, concurrent deploy, DDL rollback, modified/unknown histories, seed gating and URL sanitisation. The backend depends on `orderlah-db` with the `test-support` feature so its own fixture tests can reuse `TestDatabase`.

## Rename note

The ledger table was created as `cafe_schema_migrations` before the project was renamed. On an existing dev database run it once:

```sql
ALTER TABLE cafe_schema_migrations RENAME TO orderlah_schema_migrations;
```

or drop and reseed the database. Without one of these the migrator sees an empty history and replays `0001_initial` against existing tables, which fails closed.
