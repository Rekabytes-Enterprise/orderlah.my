---
name: orderlah-release
description: What "release new tag" means for orderlah.my - bump, tag, watch the image build, then deploy or redeploy the stack (Postgres, backend, frontend, shop) on rkb behind the Cloudflare tunnel. Read before tagging a release or touching the production server.
---

# orderlah.my release and redeploy

Written 2026-12-01, copied from the Reka Gaming `reka-release` skill. When the
user says "release new tag" (or "release new patch"), do every step below, in
order, and stop at the first failure. That one instruction covers the version
bump, the tag, the images and the server redeploy. It does not cover anything
else, such as rotating secrets or adding Cloudflare hostnames.

The server does not update itself. There is no cron job, watcher or
auto-upgrade. Step 5 is the only way a release reaches `rkb`.

## 1. Before tagging

- The working tree is clean and `main` is pushed.
- CI on `main` is green for the commit you will tag:
  `gh run list --repo Rekabytes-Enterprise/orderlah.my --branch main --limit 3`.
- The version is bumped to the same `X.Y.Z` in all of these:
  `package.json`, `packages/frontend/package.json`,
  `packages/backend/package.json`, `packages/shop/package.json`,
  `packages/db/package.json` and `version` in the root `Cargo.toml`. Run
  `cargo check --workspace` so `Cargo.lock` follows, then
  `node scripts/release-version.mjs --check vX.Y.Z` must print
  "Release versions synchronized". Commit as
  `chore(release): bump version to X.Y.Z` and push.
- The new version is higher than the last tag: `git tag --sort=-v:refname | head -1`.

## 2. Tag

```sh
git tag vX.Y.Z <commit> && git push origin vX.Y.Z
```

Only stable `vX.Y.Z` tags publish. Prerelease tags fail the gate on purpose.

## 3. Watch the release run until it is completed

```sh
id=$(gh run list --repo Rekabytes-Enterprise/orderlah.my --limit 5 --json databaseId,headBranch \
  -q '[.[] | select(.headBranch=="vX.Y.Z")][0].databaseId')
until [ "$(gh run view $id --repo Rekabytes-Enterprise/orderlah.my --json status -q .status)" = completed ]; do sleep 30; done
gh run view $id --repo Rekabytes-Enterprise/orderlah.my --json conclusion,jobs -q '.conclusion, (.jobs[] | "\(.name): \(.conclusion)")'
```

`gh run watch` can exit early; wait on `status` instead. Every job must be
`success`: the gate, then `Build backend image`, `Build frontend image` and
`Build shop image`. If one fails, read `gh run view --job <id> --log-failed`,
report it, and do not redeploy.

## 4. Check what was published

The build logs push `ghcr.io/rekabytes-enterprise/orderlah-{backend,frontend,shop}`
tagged `X.Y.Z`, `X.Y` and `latest`. `rkb` has no GHCR login, so the three
packages must be public (GitHub, org packages, package settings). Check from
`rkb`: `docker pull ghcr.io/rekabytes-enterprise/orderlah-backend:X.Y.Z`.
If it says "unauthorized", stop and ask the user to make the packages public.

## 5. Redeploy the server on rkb

Everything is in `/mnt/storage/orderlah/` on `rkb` (`ssh rkb`, user
`rekabytes`, docker group, no sudo). The stack is the compose project
`orderlah`. Each service listens on its own port inside the container, and
compose publishes it on the same number bound to the docker bridge, as Reka
Gaming does (`- "10.0.0.1:50210:50210"`). Never use the single-value form
`- "50210"`: Docker then picks a random host port on every interface and the
Cloudflare routes to `10.0.0.1:<port>` stop working.

| Service  | Port    | Public                    |
| -------- | ------- | ------------------------- |
| backend  | `50210` | `api.orderlah.my`         |
| frontend | `50211` | `orderlah.my`             |
| shop     | `50212` | `shop.orderlah.my`        |
| admin    | `50213` | `admin.orderlah.my`       |

Do not use 50200 anywhere: `hitl-web` holds `0.0.0.0:50200` on `rkb`. The
frontend and shop reach the backend inside the compose network at
`http://backend:50210`. The public API at `api.orderlah.my` is for
clients outside the stack.

Secrets are in `.env` (`POSTGRES_PASSWORD`, `ORDERLAH_VERSION`),
`backend.env`, `frontend.env`, `shop.env` and `admin.env`, all mode 600. Never print them, never copy them
off `rkb`, and never replace them during a redeploy.

1. Back up the database and uploads:

   ```sh
   ssh rkb 'cd /mnt/storage/orderlah && mkdir -p backups && \
     docker compose exec -T postgres pg_dump -U orderlah orderlah | gzip > backups/orderlah-before-X.Y.Z.sql.gz && \
     docker run --rm -v orderlah_uploads:/u:ro alpine tar czf - -C /u . > backups/uploads-before-X.Y.Z.tar.gz && \
     chmod 600 backups/*-before-X.Y.Z.*'
   ```

2. Compare `compose.yaml` on `rkb` with the template under "First-time setup"
   in the tagged commit's copy of this skill. Carry over any change to
   services, environment or health checks, keeping the ports above. Edit in
   place with Python, keep mode 600, and save the old file as
   `compose.yaml.before-X.Y.Z`.
3. Copy `.env` to `.env.before-X.Y.Z`, then set `ORDERLAH_VERSION=X.Y.Z` in
   `.env` (Python, in place, mode 600).
4. Pull and recreate: `docker compose pull && docker compose up -d`.
   The backend runs `orderlah-db migrate deploy` before it serves.
5. Wait until `docker compose ps` shows `postgres` and `backend` healthy and
   `frontend` and `shop` running.

If it does not come up: restore `.env.before-X.Y.Z` and
`compose.yaml.before-X.Y.Z`, `docker compose up -d`, report
`docker compose logs --tail 60 backend frontend shop`, and stop. If the new
version already ran migrations, the old backend may refuse to start; then
restore the backup from step 1 and say so.

## 6. Check the live server

On `rkb`:

```sh
curl -s -o /dev/null -w '%{http_code}\n' http://10.0.0.1:50211/        # 200
curl -s -o /dev/null -w '%{http_code}\n' http://10.0.0.1:50212/health  # 200
```

From this machine, through Cloudflare (routes under "Cloudflare tunnel"):

```sh
curl -s -o /dev/null -w '%{http_code}\n' https://orderlah.my/            # 200
curl -s -o /dev/null -w '%{http_code}\n' https://api.orderlah.my/openapi.json  # 200
curl -s -o /dev/null -w '%{http_code}\n' https://shop.orderlah.my/health  # 200
curl -s -o /dev/null -w '%{http_code}\n' https://shop.orderlah.my/login   # 200
```

## 7. Report

One short message: the version, each release job's result, the three images,
the redeploy result and the live checks. Say plainly anything not checked,
such as signing in to the shop console.

## First-time setup

Done once, before the first redeploy. Ask the user before each step that
creates secrets or Cloudflare hostnames.

1. `ssh rkb 'mkdir -p /mnt/storage/orderlah && chmod 700 /mnt/storage/orderlah'`.
2. Write the secret files on `rkb` with a Python script run there, generating
   values with `secrets.token_urlsafe(48)`, never printing them, mode 600:
   - `.env`: `POSTGRES_PASSWORD=<generated>`, `ORDERLAH_VERSION=X.Y.Z`.
   - `backend.env`: `ENV=production`,
     `DATABASE_URL=postgresql://orderlah:<POSTGRES_PASSWORD>@postgres:5432/orderlah?sslmode=disable`,
     `SHOP_TIMEZONE=Asia/Kuala_Lumpur`, `SHOP_TOKEN_SECRET=<generated>`,
     `ADMIN_PASSWORD=<passphrase 12+>` and `ADMIN_TOKEN_SECRET=<generated>`
     (both empty keeps the admin API and the admin app off),
     with no `SHOP_USERNAME` or `SHOP_PASSWORD`: sellers sign in and
     register only through Reka Bytes. Reka sign-in needs `REKA_AUTH_ISSUER`, `REKA_AUTH_CLIENT_ID`,
     `REKA_AUTH_CLIENT_SECRET` (32+) and `SHOP_CONSOLE_URL=https://shop.orderlah.my`;
     leave all four out to keep it off. Customer sign-in on orderlah.my
     (required to order once set) needs `REKA_WEB_ISSUER` (same issuer),
     `REKA_WEB_CLIENT_ID=orderlah-web`, `REKA_WEB_CLIENT_SECRET` (32+) and
     `REKA_WEB_URL=https://orderlah.my`. For images on the CDN also the five
     `R2_*` settings; see the `orderlah-r2-cdn` skill. The user puts the R2
     key and secret in the file themselves.
   - `frontend.env`: `ENV=production`, `BACKEND_URL=http://backend:50210`
     and the same `SHOP_TOKEN_SECRET`. The customer site verifies its
     sign-in cookie with it; without it customers can sign in but are never
     recognised.
   - `shop.env`: `ENV=production`, the same `SHOP_TOKEN_SECRET`,
     `SHOP_URL=https://orderlah.my`.
   - `admin.env`: `ENV=production`, `BACKEND_URL=http://backend:50210` and the
     same `ADMIN_TOKEN_SECRET` as `backend.env`. The super-admin console is
     `admin.orderlah.my`; its sign-in key is `ADMIN_PASSWORD` in `backend.env`
     (12+ characters, generated once, kept only there). Leave both admin
     values empty to keep the admin API off.
3. Write `compose.yaml` (mode 600):

   ```yaml
   # orderlah.my on rkb: Postgres, backend, frontend (customer), shop (console) and admin (platform owner).
   # Cloudflare tunnel public hostnames:
   #   orderlah.my       -> http://10.0.0.1:50211
   #   api.orderlah.my   -> http://10.0.0.1:50210
   #   shop.orderlah.my  -> http://10.0.0.1:50212
   #   admin.orderlah.my -> http://10.0.0.1:50213
   # Upgrade: set ORDERLAH_VERSION in .env, then `docker compose up -d`.
   name: orderlah

   services:
     postgres:
       image: postgres:16-alpine
       environment:
         POSTGRES_USER: orderlah
         POSTGRES_DB: orderlah
         POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env}
       volumes:
         - postgres-data:/var/lib/postgresql/data
       healthcheck:
         test: ["CMD", "pg_isready", "-U", "orderlah", "-d", "orderlah"]
         interval: 5s
         timeout: 5s
         retries: 12
       restart: unless-stopped

     backend:
       image: ghcr.io/rekabytes-enterprise/orderlah-backend:${ORDERLAH_VERSION:?Set ORDERLAH_VERSION in .env}
       env_file: ./backend.env
       environment:
         BIND_ADDR: 0.0.0.0:50210
         UPLOAD_DIR: /data/uploads
       volumes:
         - uploads:/data/uploads
       ports:
         - "10.0.0.1:50210:50210"
       depends_on:
         postgres:
           condition: service_healthy
       restart: unless-stopped

     frontend:
       image: ghcr.io/rekabytes-enterprise/orderlah-frontend:${ORDERLAH_VERSION:?Set ORDERLAH_VERSION in .env}
       env_file: ./frontend.env
       environment:
         BACKEND_URL: http://backend:50210
       ports:
         - "10.0.0.1:50211:50211"
       depends_on:
         backend:
           condition: service_healthy
       restart: unless-stopped

     shop:
       image: ghcr.io/rekabytes-enterprise/orderlah-shop:${ORDERLAH_VERSION:?Set ORDERLAH_VERSION in .env}
       env_file: ./shop.env
       environment:
         BACKEND_URL: http://backend:50210
       ports:
         - "10.0.0.1:50212:50212"
       depends_on:
         backend:
           condition: service_healthy
       restart: unless-stopped

     admin:
       image: ghcr.io/rekabytes-enterprise/orderlah-admin:${ORDERLAH_VERSION:?Set ORDERLAH_VERSION in .env}
       env_file: ./admin.env
       environment:
         BACKEND_URL: http://backend:50210
       ports:
         - "10.0.0.1:50213:50213"
       depends_on:
         backend:
           condition: service_healthy
       restart: unless-stopped

   volumes:
     postgres-data:
     uploads:
   ```

4. `docker compose up -d`, then steps 5.5 and 6 above.

## Cloudflare tunnel

The tunnels on `rkb` are run from tokens and managed in the Cloudflare Zero
Trust dashboard (Networks, Tunnels, the rkb tunnel, Public hostnames). Use
the same tunnel that serves `api-rkb.submini.art` for Reka Gaming. Only the
user adds or changes public hostnames there; never read or print a tunnel
token. Routes, set up 2026-12-01:

| Order | Hostname           | Service                  |
| ----- | ------------------ | ------------------------ |
| 1     | `orderlah.my`      | `http://10.0.0.1:50211`  |
| 2     | `api.orderlah.my`  | `http://10.0.0.1:50210`  |
| 3     | `shop.orderlah.my` | `http://10.0.0.1:50212`  |
| 4     | `admin.orderlah.my` | `http://10.0.0.1:50213` |

## Reka Bytes clients

Two OIDC clients are registered in auth-rekabytes on `rkb` (2026-12-01), both
confidential web clients with a secret kept only in `backend.env`:

| Client id | For | Callback |
| --- | --- | --- |
| `orderlah` | seller console | `https://shop.orderlah.my/auth/callback` |
| `orderlah-web` | customer site | `https://orderlah.my/auth/callback` |

Registering runs `node src/register-client.ts <id> "<name>" <callback>` inside
the auth backend container, found by image
(`ghcr.io/rekabytes-enterprise/auth-rekabytes-backend:latest`) because Coolify
renames it on every redeploy. Pass `OIDC_CLIENT_SECRET` through a mode-600
`--env-file`, never on the command line. Give every `docker exec` and
`docker compose exec` inside an `ssh rkb 'bash -s'` script `< /dev/null`, or it
reads the rest of the script from its input.
