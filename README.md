# orderlah.my

Customers browse cafes, open a shop's profile and menu, add items to a basket and check out for delivery. They sign in with their Reka Bytes account, pay by scanning the shop's QR, and attach the payment receipt; the order gets a short per-shop code like RE0001. Sellers manage their shops, menus, photos, payment QR and incoming orders from the shop console.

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

- `/v1/*` — public customer API: browse shops and products, sign in (Reka Bytes OIDC under `/v1/auth/*`), place and track orders. Order lookups accept the id or the display code.
- `/v1/shop/*` — seller API: sign in, dashboard, uploads, shops, categories, products, orders. Sellers sign in and register only with their Reka Bytes account (OIDC via `/v1/shop/auth/*`). Needs `Authorization: Bearer <token>`. Sellers see only their own shops (max 2 per seller).

The contract is written up as an OpenAPI 3.1 spec at `docs/openapi.json`. The backend embeds it and serves it at `http://127.0.0.1:50210/openapi.json`, with an interactive reference at `http://127.0.0.1:50210/docs`. Keep the spec in sync whenever a route or payload changes.

## Setup

Needs Node 22+, pnpm 11, Rust 1.93+ and PostgreSQL.

1. Create a database:
   ```bash
   createuser cafe --pwprompt && createdb cafe --owner cafe
   ```
2. Copy each `.env.example` to `.env` in `packages/db`, `packages/backend`, `packages/frontend` and `packages/shop`, then fill in:
   - `DATABASE_URL` in `db` and `backend`.
   - `SHOP_TOKEN_SECRET` in `backend`.
   - Reka Bytes sign-in, the only way sellers sign in: register a client in [auth-rekabytes](../auth-rekabytes) (`node src/register-client.ts orderlah "orderlah.my seller console" http://localhost:50212/auth/callback`), then set `REKA_AUTH_ISSUER`, `REKA_AUTH_CLIENT_ID`, `REKA_AUTH_CLIENT_SECRET` and `SHOP_CONSOLE_URL` in `backend`.
   - The same `SHOP_TOKEN_SECRET` in `shop` and in `frontend` (the customer session cookie is verified with it).
   - Optional customer sign-in: register the `orderlah-web` client in auth-rekabytes (`node src/register-client.ts orderlah-web "orderlah.my customers" https://orderlah.my/auth/callback`), then set `REKA_WEB_ISSUER`, `REKA_WEB_CLIENT_ID`, `REKA_WEB_CLIENT_SECRET` and `REKA_WEB_URL` in `backend`. With these set, placing an order requires a Reka Bytes session; without them, anonymous device orders stay (development).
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
Seller console: http://localhost:50212 — /register and /login both send sellers to Reka Bytes (Google, GitHub or email). Signed-out visits to the console go back to /login.
API docs: http://127.0.0.1:50210/docs

There are no seeds — real data from now on. The backend applies pending migrations when it starts.

## Notes

- Seller accounts come only from Reka Bytes (rekabytes-auth, OIDC authorization code + PKCE + nonce, verified against the issuer JWKS). The first sign-in creates or links the `sellers` row keyed by (issuer, subject). There is no password or operator sign-in. Sellers can own at most 2 shops. Signed-out users (page guard, API 401, or sign-out) land on `/login`, the console's main page; the old `/signed-out` dead-end is gone.
- Prices are stored in sen (RM 1.00 = 100). The server computes order totals from its own prices.
- The basket is server-side (GET/PUT/DELETE `/v1/cart`), keyed by the signed-in customer — no localStorage. One basket holds items from one cafe; adding from another cafe replaces it (the UI confirms first). Each shop has its own payment QR, so crossing shops is not allowed.
- Order status streams over Server-Sent Events (`GET /v1/orders/{id}/events` for the customer, `GET /v1/shop/orders/events` for the seller board) instead of polling; the browser refetches the REST row on each change event. Statuses: sent, preparing, ready, completed, or cancelled. The same statuses read "Out for delivery" and "Delivered" for delivery orders. The seller board chimes on new orders.
- Checkout is delivery-only for now; pickup and dine-in are rejected at the API. Delivery orders carry a required address.
- Checkout is two steps: details, then the shop's payment QR with the exact total and a required receipt upload (PNG, JPG, WebP or PDF, max 5 MB, via `/v1/receipts`, stored on the uploads volume — never the public CDN). Shops without a QR cannot take orders. The seller board shows a Receipt link; payment is confirmed manually.
- Loyalty: 2% cashback platform-wide. Every completed order credits the signed-in customer 2 points per RM 1 actually paid (100 points = RM 1, so 1 point = 1 sen). Redeem at checkout in whole-RM blocks; the discount is shop-funded — the QR asks for the reduced payable. Cancelling a completed order reverses its points; cancelling a redeemed order refunds the redemption (once). Balances are audited through `loyalty_ledger`, exposed at `GET /v1/loyalty`.
- Order codes are per-shop sequential: prefix from the slug (rekabytes → RE0001, kiutt-cafe → KC0001; one-word slugs take the first two letters). Legacy CF- orders keep their id as the code.
- Cafes are browsed by area, not GPS. Each shop carries an optional `district` and an optional `wazeUrl`. The customer home and search pages show area chips sourced from `GET /v1/districts`, `GET /v1/shops?district=` filters to one area, and the free-text `q` also matches district. A shop's about sheet shows an “Open in Waze” button when a Waze link is set, otherwise a Google Maps directions link built from the address. Sellers set both in the shop editor; a plain place name pasted into the Waze field is turned into a `waze.com/ul?q=…` deep link server-side.
- Both web apps are installable PWAs: a bottom banner appears when the browser offers installation (Chromium) or on iPhone Safari with a Share→Add-to-Home-Screen hint; it hides forever after install and for 30 days on dismiss.
- Uploads accept JPG, PNG, WebP, GIF or AVIF up to 5 MB. The type is checked from the file bytes; with R2 configured images go to the bucket and serve from cdn.orderlah.my, otherwise they stay in `UPLOAD_DIR`.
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
