import { NextRequest, NextResponse } from "next/server";
import { webAuthConfig } from "../../../lib/auth.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const local = (path: string) =>
  new NextResponse(null, { status: 303, headers: { location: path, "cache-control": "no-store" } });

/** Kicks off customer Reka Bytes sign-in and bounces the browser there. */
export async function GET(request: NextRequest) {
  const config = webAuthConfig();
  const back = request.nextUrl.searchParams.get("next") || "/checkout";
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
    return NextResponse.redirect(url);
  } catch {
    return local("/?auth=down");
  }
}
