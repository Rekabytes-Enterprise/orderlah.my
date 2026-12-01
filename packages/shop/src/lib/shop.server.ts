import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

export const sessionSeconds = 8 * 60 * 60;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a required http(s) origin from the environment. No local fallback. */
function originFrom(name: string): URL {
  const raw = process.env[name]?.trim();
  if (!raw) throw new Error(`${name} is not set.`);
  const url = new URL(raw);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.pathname !== "/")
    throw new Error(`${name} must be an HTTP(S) origin without credentials.`);
  return url;
}

export const backendOrigin = () => originFrom("BACKEND_URL").origin;

/** Public customer shop address, for the "View shop" links. */
export const shopUrl = () => originFrom("SHOP_URL").origin;

export function shopConfig() {
  const environment = process.env.ENV ?? "development";
  if (environment !== "development" && environment !== "production") throw new Error("ENV must be development or production.");
  const production = environment === "production";
  const tokenSecret = process.env.SHOP_TOKEN_SECRET ?? "";
  const backend = backendOrigin();
  if (production && tokenSecret.length < 32)
    throw new Error("Production shop sign-in requires SHOP_TOKEN_SECRET of 32+ characters.");
  return {
    backend,
    tokenSecret,
    configured: tokenSecret !== "",
    production,
    cookieName: production ? "__Host-orderlah_shop" : "orderlah_shop",
  };
}

/** Asks the backend whether Reka Bytes sign-in is on for this deployment. */
export async function rekaEnabled(): Promise<boolean> {
  try {
    const response = await fetch(`${shopConfig().backend}/v1/shop/auth`, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    return response.ok && (await response.json())?.reka === true;
  } catch {
    return false;
  }
}

export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

/** Mirrors the backend's token check so pages can redirect before any API call. */
export function verifyToken(token: string, secret: string): boolean {
  if (!secret || token.length > 2048) return false;
  try {
    const [h, p, s, extra] = token.split(".");
    if (!h || !p || !s || extra !== undefined) return false;
    const expected = createHmac("sha256", secret).update(`${h}.${p}`).digest();
    const actual = Buffer.from(s, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return false;
    const header: unknown = JSON.parse(Buffer.from(h, "base64url").toString("utf8"));
    const claims: unknown = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
    const now = Math.floor(Date.now() / 1000);
    return (
      record(header) && header.alg === "HS256" && header.typ === "JWT" &&
      record(claims) && claims.sub === "shop" && claims.iss === "orderlah" && claims.aud === "orderlah-shop" &&
      typeof claims.iat === "number" && typeof claims.exp === "number" &&
      claims.iat > 0 && claims.iat <= now + 30 && claims.exp > now && claims.exp - claims.iat === sessionSeconds
    );
  } catch {
    return false;
  }
}

export async function requireShopPage(): Promise<void> {
  const config = shopConfig();
  if (!config.configured) notFound();
  const token = (await cookies()).get(config.cookieName)?.value ?? "";
  if (!verifyToken(token, config.tokenSecret)) redirect("/login");
}

export async function readBounded(source: Request | Response, maximum: number): Promise<Uint8Array> {
  if (!source.body) return new Uint8Array();
  const reader = source.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      bytes += item.value.byteLength;
      if (bytes > maximum) throw new Error("Body limit exceeded.");
      chunks.push(item.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks);
}

/**
 * Server-side read for server components: same cookie + token check the proxy
 * uses, so a page's first render already contains live data (no client
 * fetch-on-mount waterfall). Redirects to /login on any auth doubt.
 */
export async function serverApi<T>(path: string): Promise<T> {
  const config = shopConfig();
  if (!config.configured) notFound();
  const token = (await cookies()).get(config.cookieName)?.value ?? "";
  if (!verifyToken(token, config.tokenSecret)) redirect("/login");
  const response = await fetch(`${config.backend}/v1/shop/${path.replace(/^\//, "")}`, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) redirect("/login");
  if (!response.ok) throw new Error("The ordering service did not answer. Please refresh.");
  return (await response.json()) as T;
}
