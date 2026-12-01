import { NextResponse } from "next/server";
import { shopConfig } from "../../../lib/shop.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Same-origin redirect with a relative Location, as Rooxcode does. Behind the
 * Cloudflare tunnel request.nextUrl is the container's own 0.0.0.0:50212, so
 * an absolute URL built from it would send the browser off the live site.
 */
const local = (path: string) =>
  new NextResponse(null, { status: 303, headers: { location: path, "cache-control": "no-store" } });

/** Kicks off the Reka Bytes OIDC dance server-side and bounces the browser there. */
export async function GET() {
  const config = shopConfig();
  if (!config.configured) return local("/login");
  try {
    const upstream = await fetch(`${config.backend}/v1/shop/auth/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: "{}",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    const value = await upstream.json().catch(() => null);
    const url = typeof value?.url === "string" ? value.url : "";
    if (!upstream.ok || !/^https?:\/\//.test(url)) throw new Error("Bad auth start response.");
    return NextResponse.redirect(url);
  } catch {
    return local("/login?reka=down");
  }
}
