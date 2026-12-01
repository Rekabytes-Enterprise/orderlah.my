import { NextRequest, NextResponse } from "next/server";
import { backendOrigin } from "../../../../lib/server";
import { webAuthConfig } from "../../../../lib/auth.server";
import { cookies } from "next/headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only the public shop API is reachable from the browser.
const ALLOWED: Record<string, string[]> = { shops: ["GET"], products: ["GET"], orders: ["GET", "POST"], receipts: ["POST"] };

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const first = path[0] ?? "";
  if (!ALLOWED[first]?.includes(request.method) || path.length > 2) {
    return NextResponse.json({ error: { message: "Not found" } }, { status: 404 });
  }
  const upload = first === "receipts";
  let body: string | ArrayBuffer | undefined;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (request.method === "POST") {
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
    const auth: Record<string, string> = {};
    if (request.method === "POST" && first === "orders") {
      const config = webAuthConfig();
      const token = config.tokenSecret ? (await cookies()).get(config.cookieName)?.value ?? "" : "";
      if (token) auth["Authorization"] = `Bearer ${token}`;
    }
    const upstream = await fetch(
      `${backendOrigin()}/v1/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`,
      {
        method: request.method,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(upload ? 30000 : 15000),
        headers: { ...headers, ...auth },
        body,
      },
    );
    const text = await upstream.text();
    // Browsing data tolerates 5s of staleness; orders and POST never cache.
    const cacheable = request.method === "GET" && (first === "shops" || first === "products") && upstream.status === 200;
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

export { handle as GET, handle as POST };
