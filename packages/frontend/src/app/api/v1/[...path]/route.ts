import { NextRequest, NextResponse } from "next/server";
import { backendOrigin } from "../../../../lib/server";
import { webAuthConfig } from "../../../../lib/auth.server";
import { cookies } from "next/headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only the public shop API is reachable from the browser. The customer bearer
// is attached to every call so the cart and order history are session-scoped.
const ALLOWED: Record<string, string[]> = {
  shops: ["GET"],
  districts: ["GET"],
  products: ["GET"],
  orders: ["GET", "POST"],
  cart: ["GET", "PUT", "DELETE"],
  loyalty: ["GET"],
  receipts: ["POST"],
  vouchers: ["POST"],
};

// orders/{id} is 2 segments; orders/{id}/events is 3 and only for GET (SSE).
function allowed(first: string, method: string, segments: number): boolean {
  if (!ALLOWED[first]?.includes(method)) return false;
  if (segments <= 2) return true;
  return first === "orders" && method === "GET" && segments === 3;
}

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const first = path[0] ?? "";
  const sse = path[path.length - 1] === "events";
  if (!allowed(first, request.method, path.length)) {
    return NextResponse.json({ error: { message: "Not found" } }, { status: 404 });
  }
  const upload = first === "receipts";
  let body: string | ArrayBuffer | undefined;
  const headers: Record<string, string> = { Accept: sse ? "text/event-stream" : "application/json" };
  if (request.method === "POST" || request.method === "PUT") {
    if (upload) {
      const ct = request.headers.get("content-type") ?? "";
      if (!ct.startsWith("multipart/form-data"))
        return NextResponse.json({ error: { message: "Expected a file upload." } }, { status: 400 });
      const buf = await request.arrayBuffer();
      if (buf.byteLength > 6 * 1024 * 1024)
        return NextResponse.json({ error: { message: "Receipt must be 5 MB or smaller." } }, { status: 413 });
      headers["Content-Type"] = ct;
      body = buf;
    } else {
      const text = await request.text();
      if (text.length > 64 * 1024)
        return NextResponse.json({ error: { message: "Request is too large" } }, { status: 413 });
      headers["Content-Type"] = "application/json";
      body = text;
    }
  }
  try {
    const config = webAuthConfig();
    const token = config.tokenSecret ? (await cookies()).get(config.cookieName)?.value ?? "" : "";
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const upstream = await fetch(
      `${backendOrigin()}/v1/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`,
      {
        method: request.method,
        cache: "no-store",
        redirect: "error",
        // SSE is a long-lived stream: no timeout on the fetch itself.
        signal: sse ? undefined : AbortSignal.timeout(upload ? 30000 : 15000),
        headers,
        body,
      },
    );
    // Stream event-source responses through without buffering.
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
    const text = await upstream.text();
    // Browsing data tolerates 5s of staleness; the rest never caches.
    const cacheable = request.method === "GET" && (first === "shops" || first === "districts" || first === "products") && upstream.status === 200;
    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": cacheable ? "public, max-age=5, stale-while-revalidate=60" : "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: { message: "The cafe service did not answer. Please try again." } }, { status: 502 });
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
