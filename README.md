# orderlah.my

Customers browse cafes, open a shop's profile and menu, add items to a basket and check out for pickup or dine-in. Payment is "pay at the counter" for now. Sellers manage their shops, menus, photos and incoming orders from the shop console.

The layout follows Rooxcode: a pnpm workspace with Next.js apps and a Rust backend on PostgreSQL.

| Package | What it is | Port |
| --- | --- | --- |
| `packages/backend` | Rust/Axum API, image uploads | 50210 |
| `packages/frontend` | Customer shop, Next.js PWA | 50211 |
| `packages/shop` | Seller console, Next.js PWA | 50212 |
| `packages/db` | Rust migrations and demo seed (`orderlah-db`) | - |

The browser never talks to the backend directly. The customer app proxies `/api/v1/*` and `/uploads/*` to it. The shop app proxies `/api/v1/shop/*` and keeps the session in an httpOnly cookie.

## API

Every endpoint lives under a `/v1` prefix on the backend:

- `/v1/*` — public customer API: browse shops and products, place and track orders.
- `/v1/shop/*` — seller API: register, sign in, dashboard, uploads, shops, categories, products, orders. Sellers either register with email + password (`/v1/shop/register`, `/v1/shop/session`) or sign in with their Reka Bytes account (OIDC via `/v1/shop/auth/*`). Needs `Authorization: Bearer <token>`. Sellers see only their own shops (max 2 per seller) and the optional platform operator sees all.

The contract is written up as an OpenAPI 3.1 spec at `docs/openapi.json`. The backend embeds it and serves it at `http://127.0.0.1:50210/openapi.json`, with an interactive reference at `http://127.0.0.1:50210/docs`. Keep the spec in sync whenever a route or payload changes.

## Setup

Needs Node 22+, pnpm 11, Rust 1.93+ and PostgreSQL.

1. Create a database:
   ```bash
   createuser cafe --pwprompt && createdb cafe --owner cafe
   ```
2. Copy each `.env.example` to `.env` in `packages/db`, `packages/backend`, `packages/frontend` and `packages/shop`, then fill in:
   - `DATABASE_URL` in `db` and `backend`.
   - `SHOP_TOKEN_SECRET` in `backend`. `SHOP_USERNAME` (an email) and `SHOP_PASSWORD` are optional: set both only if you want a platform operator who sees every shop.
   - Optional Reka Bytes sign-in: register a client in [auth-rekabytes](../auth-rekabytes) (`node src/register-client.ts orderlah "orderlah.my seller console" http://localhost:50212/auth/callback`), then set `REKA_AUTH_ISSUER`, `REKA_AUTH_CLIENT_ID`, `REKA_AUTH_CLIENT_SECRET` and `SHOP_CONSOLE_URL` in `backend`.
   - The same `SHOP_TOKEN_SECRET` in `shop`.
3. Install and migrate:
   ```bash
   pnpm install
   pnpm db:migrate:deploy
   ```
4. Run everything:
   ```bash
   pnpm dev
   ```

Customer app: http://localhost:50211
Seller console: http://localhost:50212 — /register to open an account, /login to sign in (email + password, plus a Reka Bytes button when configured). Signed-out visits to the console go back to /login. The optional `SHOP_USERNAME` operator sees every shop.
API docs: http://127.0.0.1:50210/docs

There are no seeds — real data from now on. The backend applies pending migrations when it starts.

## Notes

- Seller accounts have two doors: email + password registration (`/register` on the console; PBKDF2-HMAC-SHA256, 100,000 iterations, random salt) and Reka Bytes (rekabytes-auth, OIDC authorization code + PKCE + nonce, verified against the issuer JWKS — first sign-in creates or links the `sellers` row keyed by (issuer, subject)). The optional `SHOP_USERNAME` operator logs in through the same form and is never a seller row. Sellers can own at most 2 shops. Signed-out users (page guard, API 401, or sign-out) land on `/login`, the console's main page; the old `/signed-out` dead-end is gone.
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

## Production (rkb)

Production runs on the `rkb` server as the compose project `orderlah` in `/mnt/storage/orderlah/`, pulling the tagged images from GHCR. The Cloudflare tunnel public hostnames route to the services on the docker bridge `10.0.0.1`:

| Service | Port | Public |
| --- | --- | --- |
| backend | `50210` | `api.orderlah.my`; frontend and shop reach it at `http://backend:50210` |
| frontend | `50211` | `orderlah.my` |
| shop | `50212` | `shop.orderlah.my` |

The services listen on these ports inside the container and compose publishes
the same numbers on `10.0.0.1` only, so compose lines read
`- "10.0.0.1:50210:50210"`. The single-value form `- "50210"` would publish on a
random host port and break the tunnel routes. Port 50200 is taken on `rkb` by
`hitl-web`. The server does not update itself: a
release reaches it only through the redeploy steps. The full procedure
(version bump, tag, watching the build, backup, redeploy, rollback,
first-time setup and the compose file) is in
`.agents/skills/orderlah-release/SKILL.md`.
