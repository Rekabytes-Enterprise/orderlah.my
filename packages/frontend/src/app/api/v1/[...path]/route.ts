import { NextRequest, NextResponse } from "next/server";
import { backendOrigin } from "../../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only the public shop API is reachable from the browser.
const ALLOWED: Record<string, string[]> = { shops: ["GET"], products: ["GET"], orders: ["GET", "POST"] };

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const first = path[0] ?? "";
  if (!ALLOWED[first]?.includes(request.method) || path.length > 2) {
    return NextResponse.json({ error: { message: "Not found" } }, { status: 404 });
  }
  let body: string | undefined;
  if (request.method === "POST") {
    body = await request.text();
    if (body.length > 64 * 1024) return NextResponse.json({ error: { message: "Request is too large" } }, { status: 413 });
  }
  try {
    const upstream = await fetch(
      `${backendOrigin()}/v1/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`,
      {
        method: request.method,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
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
