import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { shopConfig, readBounded, safeEqual, sessionSeconds, verifyToken } from "../../../../../lib/shop.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RESOURCES = new Set(["session", "overview", "uploads", "shops", "categories", "products", "orders"]);

function error(status: number, message: string) {
  return NextResponse.json({ error: { message } }, { status, headers: { "Cache-Control": "no-store" } });
}

function cookie(response: NextResponse, name: string, value: string, maxAge: number, secure: boolean) {
  response.cookies.set(name, value, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge });
  return response;
}

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const config = shopConfig();
  if (!config.configured) return error(404, "Not found.");
  const { path } = await context.params;
  const first = path[0] ?? "";
  if (!RESOURCES.has(first) || path.length > 3) return error(404, "Not found.");

  // State changes must come from this shop origin.
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    try {
      const url = new URL(origin ?? "");
      if (url.host !== request.headers.get("host") || (config.production && url.protocol !== "https:"))
        return error(403, "This action requires the shop origin.");
    } catch {
      return error(403, "This action requires the shop origin.");
    }
  }

  const store = await cookies();
  const login = first === "session" && request.method === "POST";
  const logout = first === "session" && request.method === "DELETE";
  if (logout) return cookie(new NextResponse(null, { status: 204 }), config.cookieName, "", 0, config.production);
  const token = store.get(config.cookieName)?.value ?? "";
  if (!login && !verifyToken(token, config.tokenSecret)) return error(401, "Your session has expired. Please sign in again.");

  const upload = first === "uploads";
  let body: Uint8Array | undefined;
  const contentType = request.headers.get("content-type") ?? "";
  if (request.method !== "GET" && request.method !== "DELETE") {
    if (upload ? !contentType.startsWith("multipart/form-data") : contentType.split(";")[0]?.trim() !== "application/json")
      return error(400, upload ? "Expected an image upload." : "Expected a JSON request.");
    try {
      body = await readBounded(request, upload ? 6 * 1024 * 1024 : 64 * 1024);
    } catch {
      return error(413, upload ? "Image must be 5 MB or smaller." : "Request is too large.");
    }
  }

  if (login) {
    try {
      const value = JSON.parse(Buffer.from(body ?? []).toString("utf8"));
      if (typeof value?.urlKey !== "string" || !safeEqual(value.urlKey, config.urlKey)) return error(404, "Not found.");
      body = Buffer.from(JSON.stringify({ username: String(value.username ?? ""), password: String(value.password ?? "") }));
    } catch {
      return error(400, "Invalid sign-in request.");
    }
  }

  try {
    const upstream = await fetch(`${config.backend}/v1/shop/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`, {
      method: request.method,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(upload ? 60_000 : 15_000),
      headers: {
        Accept: "application/json",
        ...(login ? {} : { Authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { "Content-Type": upload ? contentType : "application/json" }),
      },
      body: body as BodyInit | undefined,
    });
    const raw = Buffer.from(await readBounded(upstream, 4 * 1024 * 1024)).toString("utf8");
    if (login && upstream.ok) {
      const value = JSON.parse(raw);
      if (typeof value?.token !== "string" || !verifyToken(value.token, config.tokenSecret))
        return error(502, "Backend token check failed. Make sure SHOP_TOKEN_SECRET matches in both .env files.");
      return cookie(NextResponse.json({ authenticated: true }), config.cookieName, value.token, sessionSeconds, config.production);
    }
    return new NextResponse(upstream.status === 204 ? null : raw, {
      status: upstream.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return error(502, "The backend did not answer. Please try again.");
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
