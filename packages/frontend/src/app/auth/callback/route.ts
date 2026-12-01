import { NextRequest, NextResponse } from "next/server";
import { sessionSeconds, verifyCustomerToken, webAuthConfig } from "../../../lib/auth.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const local = (path: string) =>
  new NextResponse(null, { status: 303, headers: { location: path, "cache-control": "no-store" } });

/** Reka Bytes redirect target: exchanges code+state, sets the customer cookie. */
export async function GET(request: NextRequest) {
  const config = webAuthConfig();
  if (!config.tokenSecret) return local("/");
  const code = request.nextUrl.searchParams.get("code") ?? "";
  const state = request.nextUrl.searchParams.get("state") ?? "";
  if (!code || !state) return local("/?auth=failed");
  try {
    const upstream = await fetch(`${config.backend}/v1/auth/callback`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ code, state }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    const value = await upstream.json().catch(() => null);
    if (!upstream.ok || typeof value?.token !== "string" || !verifyCustomerToken(value.token, config.tokenSecret))
      return local("/?auth=failed");
    // Return to where the customer came from (defaults to checkout).
    const next = request.cookies.get("orderlah.auth_next")?.value || "/checkout";
    const response = local(next);
    response.cookies.set("orderlah.auth_next", "", { path: "/", maxAge: 0 });
    response.cookies.set(config.cookieName, value.token, {
      httpOnly: true,
      secure: config.production,
      sameSite: "lax",
      path: "/",
      maxAge: sessionSeconds,
    });
    return response;
  } catch {
    return local("/?auth=down");
  }
}
