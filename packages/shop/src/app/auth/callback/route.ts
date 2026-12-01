import { NextRequest, NextResponse } from "next/server";
import { sessionSeconds, shopConfig, verifyToken } from "../../../lib/shop.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reka Bytes redirect target: exchanges code+state, sets the session cookie. */
export async function GET(request: NextRequest) {
  const config = shopConfig();
  const back = (reason: string) => NextResponse.redirect(new URL(`/login?reka=${reason}`, request.nextUrl));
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
    const response = NextResponse.redirect(new URL("/", request.nextUrl));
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
