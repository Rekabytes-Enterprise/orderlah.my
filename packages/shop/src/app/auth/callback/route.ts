import { NextRequest, NextResponse } from "next/server";
import { sessionSeconds, shopConfig, verifyToken } from "../../../lib/shop.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Same-origin redirect with a relative Location, as Rooxcode does. Behind the
 * Cloudflare tunnel request.nextUrl is the container's own 0.0.0.0:50212, so
 * an absolute URL built from it would send the browser off the live site.
 */
const local = (path: string) =>
  new NextResponse(null, { status: 303, headers: { location: path, "cache-control": "no-store" } });

/** Reka Bytes redirect target: exchanges code+state, sets the session cookie. */
export async function GET(request: NextRequest) {
  const config = shopConfig();
  const back = (reason: string) => local(`/login?reka=${reason}`);
  if (!config.configured) return back("down");
  const code = request.nextUrl.searchParams.get("code") ?? "";
  const state = request.nextUrl.searchParams.get("state") ?? "";
  if (!code || !state) return back("failed");
  try {
    const upstream = await fetch(`${config.backend}/v1/shop/auth/callback`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ code, state }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    const value = await upstream.json().catch(() => null);
    if (!upstream.ok || typeof value?.token !== "string" || !verifyToken(value.token, config.tokenSecret))
      return back("failed");
    const response = local("/");
    response.cookies.set(config.cookieName, value.token, {
      httpOnly: true,
      secure: config.production,
      sameSite: "lax",
      path: "/",
      maxAge: sessionSeconds,
    });
    return response;
  } catch {
    return back("down");
  }
}
