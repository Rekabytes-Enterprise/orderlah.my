import { NextRequest, NextResponse } from "next/server";
import { webAuthConfig } from "../../../lib/auth.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const local = (path: string) =>
  new NextResponse(null, { status: 303, headers: { location: path, "cache-control": "no-store" } });

/** Only same-site absolute paths are allowed as a post-login destination. */
function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/checkout";
  return value.slice(0, 200);
}

/** Kicks off customer Reka Bytes sign-in and bounces the browser there. */
export async function GET(request: NextRequest) {
  const config = webAuthConfig();
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  if (!config.tokenSecret) return local("/");
  try {
    const upstream = await fetch(`${config.backend}/v1/auth/start`, {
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
    const response = NextResponse.redirect(url);
    // Remember where to return after the round-trip (10 minutes).
    response.cookies.set("orderlah.auth_next", next, {
      httpOnly: true,
      secure: config.production,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
    return response;
  } catch {
    return local("/?auth=down");
  }
}
