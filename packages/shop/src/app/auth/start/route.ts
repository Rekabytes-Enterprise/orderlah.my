import { NextRequest, NextResponse } from "next/server";
import { shopConfig } from "../../../lib/shop.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Kicks off the Reka Bytes OIDC dance server-side and bounces the browser there. */
export async function GET(request: NextRequest) {
  const config = shopConfig();
  if (!config.configured) return NextResponse.redirect(new URL("/login", request.nextUrl));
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
    return NextResponse.redirect(new URL("/login?reka=down", request.nextUrl));
  }
}
