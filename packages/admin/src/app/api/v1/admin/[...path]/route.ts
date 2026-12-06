import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { adminConfig, readBounded, verifyToken } from "../../../../../lib/admin.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RESOURCES = new Set(["overview", "shops", "orders", "products", "customers"]);

function error(status: number, message: string) {
  return NextResponse.json({ error: { message } }, { status, headers: { "Cache-Control": "no-store" } });
}

function cookie(response: NextResponse, name: string, value: string, maxAge: number, secure: boolean) {
  response.cookies.set(name, value, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge });
  return response;
}

/** Same-origin check for state changes, like the shop proxy. */
function sameOrigin(request: NextRequest, production: boolean): boolean {
  try {
    const url = new URL(request.headers.get("origin") ?? "");
    return url.host === request.headers.get("host") && (!production || url.protocol === "https:");
  } catch {
    return false;
  }
}

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const config = adminConfig();
  if (!config.configured) return error(404, "Not found.");
  const { path } = await context.params;
  const first = path[0] ?? "";

  // POST /auth/login: verify the key upstream, then set the session cookie.
  if (first === "auth" && path[1] === "login" && path.length === 2) {
    if (request.method !== "POST" || !sameOrigin(request, config.production)) return error(403, "Not allowed.");
    let body: Uint8Array;
    try {
      body = await readBounded(request, 8 * 1024);
    } catch {
      return error(413, "Request is too large.");
    }
    if ((request.headers.get("content-type") ?? "").split(";")[0]?.trim() !== "application/json")
      return error(400, "Expected a JSON request.");
    try {
      const upstream = await fetch(`${config.backend}/v1/admin/auth/login`, {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: body as BodyInit,
      });
      if (!upstream.ok) {
        const value = await upstream.json().catch(() => null);
        return error(upstream.status, value?.error?.message ?? "Sign-in failed.");
      }
      const value = (await upstream.json()) as { token: string; expiresIn: number };
      return cookie(new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } }), config.cookieName, value.token, value.expiresIn, config.production);
    } catch {
      return error(502, "The backend did not answer. Please try again.");
    }
  }

  // DELETE /session: clear the cookie.
  if (first === "session" && path.length === 1) {
    if (request.method !== "DELETE" || !sameOrigin(request, config.production)) return error(404, "Not found.");
    return cookie(new NextResponse(null, { status: 204 }), config.cookieName, "", 0, config.production);
  }

  // Everything else: read-only GETs behind the session cookie.
  if (!RESOURCES.has(first) || path.length > 2 || request.method !== "GET") return error(404, "Not found.");
  const token = (await cookies()).get(config.cookieName)?.value ?? "";
  if (!verifyToken(token, config.tokenSecret)) return error(401, "Your admin session has expired. Sign in again.");

  try {
    const upstream = await fetch(`${config.backend}/v1/admin/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`, {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    });
    const raw = Buffer.from(await readBounded(upstream, 4 * 1024 * 1024)).toString("utf8");
    return new NextResponse(raw, {
      status: upstream.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return error(502, "The backend did not answer. Please try again.");
  }
}

export { handle as GET, handle as POST, handle as DELETE };
