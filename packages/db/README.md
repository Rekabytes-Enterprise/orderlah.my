# orderlah.my database

Rust/PostgreSQL connection configuration, immutable forward migrations and the `orderlah-db` CLI, all on sqlx. This package is embedded in the backend, not a fourth server. Both backend and migrator read DATABASE_URL. The db package's local .env must point to the same PostgreSQL database as the backend.

Run `pnpm db:migrate:deploy` or `pnpm db:migrate:status` from the repo root. Migrations under migrations/postgres are embedded at build time with `sqlx::migrate!`; sqlx applies pending files under a session advisory lock, one transaction each, recorded with SHA-384 checksums in `_sqlx_migrations`. Failed SQL, changed applied migrations and unknown versions fail closed.

There are no seeds. Real data from now on: sellers register at `/register` in the shop console and create their own shops.

The backend applies pending migrations itself when it starts. See ../../docs/database.md for the test setup and how to add a migration.
