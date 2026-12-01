---
name: orderlah-r2-cdn
description: How orderlah.my stores product and shop images in Cloudflare R2 and serves them from cdn.orderlah.my through the Cloudflare CDN. Read before touching image uploads, the R2_* settings, the bucket, the cdn.orderlah.my domain or its cache rule.
---

# orderlah.my images: R2 and the CDN

Written 2026-12-01. Production images live in the R2 bucket `orderlah` and
are served at `https://cdn.orderlah.my/<name>`. Local development keeps images
on disk. The switch is the five `R2_*` settings of the backend.

## How an upload works

1. The browser posts the file to the shop console's `/api/v1/shop/uploads`.
   The shop proxies it to the backend's `POST /v1/shop/uploads`.
2. The backend checks the file type from its first bytes (JPG, PNG, GIF, WebP
   or AVIF, 5 MB at most) and names it `<uuid>.<ext>`.
3. With R2 configured, `packages/backend/src/storage.rs` sends one signed
   `PUT` to `https://<account>.r2.cloudflarestorage.com/orderlah/<name>`,
   path-style, region `auto`. The request carries `Content-Type` and
   `Cache-Control: public, max-age=31536000, immutable`, and both headers are
   part of the signature. The backend returns
   `https://cdn.orderlah.my/<name>`, which is stored on the product or shop.
4. Without R2, the backend writes the file to `UPLOAD_DIR` and returns
   `/uploads/<name>`. The frontend and shop proxy `/uploads/*` to the backend.

The browser never talks to R2, so the bucket needs no CORS rules. Product and
shop image fields accept `/uploads/...` or any `https://` link, so old local
links and CDN links both stay valid.

## Settings

In `packages/backend/.env` (local) or `/mnt/storage/orderlah/backend.env` on
`rkb` (production):

| Setting | Production value | Local |
| --- | --- | --- |
| `R2_ACCOUNT_ID` | `5d4ae7ee3c87d6da8c90d5da8c93ea1f` | empty |
| `R2_ACCESS_KEY_ID` | from the R2 API token | empty |
| `R2_SECRET_ACCESS_KEY` | from the R2 API token | empty |
| `R2_BUCKET` | `orderlah` | empty |
| `R2_PUBLIC_URL` | `https://cdn.orderlah.my` | empty |

All five empty turns R2 off. A partial set, a non-https `R2_PUBLIC_URL` or a
public URL with a path stops the backend at startup. At startup the backend
logs either "image uploads go to R2" with the bucket name or "R2 is not
configured". The key and secret are secrets: never print them, never copy
them off `rkb`, and never ask the user to paste them into chat.

## Cloudflare setup (done 2026-12-01, dashboard only)

- Bucket `orderlah`, location hint Asia-Pacific (APAC), Standard storage.
- Custom domain `cdn.orderlah.my` on the bucket, proxied, so the Cloudflare
  CDN serves it. The public r2.dev URL stays off.
- R2 API token: Object Read & Write, `orderlah` bucket only, no expiry, no IP
  filter. `rkb` sits behind a home router whose public IP can change.
- Cache rule `cdn images` on the `orderlah.my` zone: hostname equals
  `cdn.orderlah.my`, eligible for cache, edge TTL 1 year ignoring the origin,
  browser TTL 1 year. Only the CDN host is cached this way; `orderlah.my`,
  `shop.orderlah.my` and `api.orderlah.my` are not.

Only the user changes these in the dashboard. If the token is rotated, the
user puts the new key and secret in `backend.env` on `rkb`, then
`docker compose up -d backend` in `/mnt/storage/orderlah`.

## Checks

After a deploy with R2 on:

```sh
ssh rkb 'cd /mnt/storage/orderlah && docker compose logs backend 2>&1 | grep -i "r2\|upload"'
```

Then upload an image in the shop console and fetch its URL twice:

```sh
curl -sI https://cdn.orderlah.my/<name> | grep -i -E '^(HTTP|content-type|cache-control|cf-cache-status)'
```

Expect `200`, the image content type, the one-year `cache-control`, and
`cf-cache-status: HIT` on the second request. A `403` or `404` from the
`PUT` shows in the backend log as "R2 answered ..." and the console shows
"Could not save the image".

## Rules

- Never reuse an object name. The CDN keeps every object for a year, so
  overwriting a name would serve the old image. Upload under a new name.
- Deleting a product or shop does not delete its R2 object yet.
- Backups: the release skill backs up the `orderlah_uploads` volume, which
  only holds images from before R2. R2 objects are not in that backup.
