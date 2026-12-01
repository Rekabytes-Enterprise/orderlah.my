# orderlah.my

Customers browse cafes, open a shop's profile and menu, add items to a basket and check out for pickup or dine-in. Payment is "pay at the counter" for now. Sellers manage their shops, menus, photos and incoming orders from the shop console.

The layout follows Rooxcode: a pnpm workspace with Next.js apps and a Rust backend on PostgreSQL.

| Package | What it is | Port |
| --- | --- | --- |
| `packages/backend` | Rust/Axum API, image uploads | 4930 |
| `packages/frontend` | Customer shop, Next.js PWA | 4931 |
| `packages/shop` | Seller console, Next.js PWA | 4932 |
| `packages/db` | Rust migrations and demo seed (`orderlah-db`) | - |

The browser never talks to the backend directly. The customer app proxies `/api/v1/*` and `/uploads/*` to it. The shop app proxies `/api/v1/shop/*` and keeps the session in an httpOnly cookie.

## API

Every endpoint lives under a `/v1` prefix on the backend:

- `/v1/*` — public customer API: browse shops and products, place and track orders.
- `/v1/shop/*` — seller API: sign in, dashboard, uploads, shops, categories, products, orders. Needs `Authorization: Bearer <token>` from `POST /v1/shop/session`.

The contract is written up as an OpenAPI 3.1 spec at `docs/openapi.json`. The backend embeds it and serves it at `http://127.0.0.1:4930/openapi.json`, with an interactive reference at `http://127.0.0.1:4930/docs`. Keep the spec in sync whenever a route or payload changes.

## Setup

Needs Node 22+, pnpm 11, Rust 1.93+ and PostgreSQL.

1. Create a database:
   ```bash
   createuser cafe --pwprompt && createdb cafe --owner cafe
   ```
2. Copy each `.env.example` to `.env` in `packages/db`, `packages/backend`, `packages/frontend` and `packages/shop`, then fill in:
   - `DATABASE_URL` in `db` and `backend`.
   - `SHOP_USERNAME`, `SHOP_PASSWORD` and `SHOP_TOKEN_SECRET` in `backend`.
   - The same `SHOP_TOKEN_SECRET`, plus any random `SHOP_URL_KEY`, in `shop`.
3. Install, migrate and load the four demo cafes:
   ```bash
   pnpm install
   pnpm db:seed
   ```
4. Run everything:
   ```bash
   pnpm dev
   ```

Customer app: http://localhost:4931
Seller console: http://localhost:4932/login?key=YOUR_SHOP_URL_KEY
API docs: http://127.0.0.1:4930/docs

The backend applies pending migrations when it starts. The seed only runs on an empty database.

## Notes

- Prices are stored in sen (RM 1.00 = 100). The server computes order totals from its own prices.
- One basket holds items from one cafe. Adding from another cafe asks before clearing it.
- Order status: sent, preparing, ready, completed, or cancelled. The customer page polls every 5 seconds. The seller board polls too and chimes on new orders.
- Uploads accept JPG, PNG, WebP, GIF or AVIF up to 5 MB. The type is checked from the file bytes, and files are stored in `UPLOAD_DIR`.
- The service worker caches static files, images and visited pages. It never caches the API.

## Checks

```bash
cargo fmt --all -- --check && cargo clippy --all-targets -- -D warnings && cargo test
pnpm --filter @orderlah/frontend build && pnpm --filter @orderlah/shop build
```

`cargo test -p orderlah-db` needs `TEST_DATABASE_URL`; see `docs/database.md`.

## CI/CD

GitHub Actions runs the full gate (Rust fmt/clippy/tests, web type checks and builds, migrate-from-empty) on every push to `main` and every PR (`.github/workflows/ci.yml`). Pushing a `vX.Y.Z` tag re-runs that gate, then builds `packages/backend`, `packages/frontend` and `packages/shop` as images `ghcr.io/<owner>/orderlah-{backend,frontend,shop}` tagged with the version, `major.minor` and `latest` (`.github/workflows/release.yml`). The tag must match every `package.json` and the Cargo workspace version; `scripts/release-version.mjs --check` enforces this in CI. The backend image applies pending migrations itself before serving.
