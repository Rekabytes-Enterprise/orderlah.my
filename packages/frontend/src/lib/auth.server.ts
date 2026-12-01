import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const sessionSeconds = 8 * 60 * 60;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function webAuthConfig() {
  const environment = process.env.ENV ?? "development";
  const production = environment === "production";
  const tokenSecret = process.env.SHOP_TOKEN_SECRET ?? "";
  const backend = new URL(process.env.BACKEND_URL || "http://127.0.0.1:50210");
  return {
    backend: backend.origin,
    tokenSecret,
    production,
    cookieName: production ? "__Host-orderlah_customer" : "orderlah_customer",
  };
}

/** Mirrors the backend's customer-token check (sub customer, aud orderlah-web). */
export function verifyCustomerToken(token: string, secret: string): boolean {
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
      record(claims) && claims.sub === "customer" && claims.iss === "orderlah" && claims.aud === "orderlah-web" &&
      typeof claims.iat === "number" && typeof claims.exp === "number" &&
      claims.iat > 0 && claims.iat <= now + 30 && claims.exp > now && claims.exp - claims.iat === sessionSeconds
    );
  } catch {
    return false;
  }
}

export async function customerSignedIn(): Promise<boolean> {
  const config = webAuthConfig();
  if (!config.tokenSecret) return false;
  const token = (await cookies()).get(config.cookieName)?.value ?? "";
  return verifyCustomerToken(token, config.tokenSecret);
}

/// The raw customer bearer token for server-side fetches, or "" if signed out.
export async function customerToken(): Promise<string> {
  const config = webAuthConfig();
  if (!config.tokenSecret) return "";
  const token = (await cookies()).get(config.cookieName)?.value ?? "";
  return verifyCustomerToken(token, config.tokenSecret) ? token : "";
}
