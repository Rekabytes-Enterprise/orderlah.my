import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { shopConfig, readBounded, verifyToken } from "../../../../../lib/shop.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "session" is only DELETE (sign-out); sellers sign in through /auth/start.
const RESOURCES = new Set(["session", "overview", "uploads", "photos", "push", "revenue", "vouchers", "shops", "categories", "products", "bundles", "orders"]);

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
  if (first === "session") {
    if (request.method !== "DELETE") return error(404, "Not found.");
    return cookie(new NextResponse(null, { status: 204 }), config.cookieName, "", 0, config.production);
  }
  const token = store.get(config.cookieName)?.value ?? "";
  if (!verifyToken(token, config.tokenSecret)) return error(401, "Your session has expired. Please sign in again.");

  const upload = first === "uploads" || first === "photos";
  const sse = path[path.length - 1] === "events";
  let body: Uint8Array | undefined;
  const contentType = request.headers.get("content-type") ?? "";
  const jsonBody = contentType.split(";")[0]?.trim() === "application/json";
  // GET and bodyless DELETE (sign-out) skip this; DELETE /push carries a
  // JSON body, so it reads like any other write.
  if (!sse && request.method !== "GET" && (upload || jsonBody)) {
    if (upload ? !contentType.startsWith("multipart/form-data") : !jsonBody)
      return error(400, upload ? "Expected an image upload." : "Expected a JSON request.");
    try {
      body = await readBounded(request, upload ? 6 * 1024 * 1024 : 64 * 1024);
    } catch {
      return error(413, upload ? "Image must be 5 MB or smaller." : "Request is too large.");
    }
  }

  try {
    const upstream = await fetch(`${config.backend}/v1/shop/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`, {
      method: request.method,
      cache: "no-store",
      redirect: "error",
      // SSE is long-lived: no timeout, and the body is streamed through.
      signal: sse ? undefined : AbortSignal.timeout(upload ? 60_000 : 15_000),
      headers: {
        Accept: sse ? "text/event-stream" : "application/json",
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": upload ? contentType : "application/json" }),
      },
      body: body as BodyInit | undefined,
    });
    if (sse) {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "text/event-stream",
          "Cache-Control": "no-store",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        },
      });
    }
    const raw = Buffer.from(await readBounded(upstream, 4 * 1024 * 1024)).toString("utf8");
    return new NextResponse(upstream.status === 204 ? null : raw, {
      status: upstream.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return error(502, "The backend did not answer. Please try again.");
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
