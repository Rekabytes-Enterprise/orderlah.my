# orderlah.my database

Rust/PostgreSQL connection configuration, immutable forward migrations and the `orderlah-db` CLI. This package is embedded in the backend, not a fourth server. Both backend and migrator read DATABASE_URL. The db package's local .env must point to the same PostgreSQL database as the backend.

Run `pnpm db:migrate:deploy` or `pnpm db:migrate:status` from the repo root. Pending migrations under migrations/postgres are applied atomically under a database advisory lock and recorded with SHA-256 checksums in `orderlah_schema_migrations`. Failed SQL, changed applied migrations and unknown versions fail closed.

`pnpm db:seed` first deploys pending migrations, then loads `seed/demo.sql` only into an empty shops table, so real data is never touched.

The backend applies pending migrations itself when it starts. See ../../docs/database.md for the test setup and how to add a migration.
