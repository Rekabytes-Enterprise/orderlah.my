import { NextRequest, NextResponse } from "next/server";
import { webAuthConfig } from "../../../lib/auth.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Clears the customer session; the token itself simply expires. */
export async function GET(request: NextRequest) {
  const config = webAuthConfig();
  const response = NextResponse.redirect(new URL("/", request.nextUrl));
  response.cookies.set(config.cookieName, "", { httpOnly: true, secure: config.production, sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}
