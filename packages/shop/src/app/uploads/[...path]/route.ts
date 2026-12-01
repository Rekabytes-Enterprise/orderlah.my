import { NextRequest, NextResponse } from "next/server";
const backendOrigin = () => new URL(process.env.BACKEND_URL || "http://127.0.0.1:50210").origin;

export const runtime = "nodejs";

export async function GET(_request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const name = path.join("/");
  if (path.length !== 1 || !/^[\w-]+\.(jpg|png|gif|webp|avif)$/.test(name)) return new NextResponse(null, { status: 404 });
  const upstream = await fetch(`${backendOrigin()}/uploads/${name}`, { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!upstream?.ok || !upstream.body) return new NextResponse(null, { status: upstream?.status ?? 502 });
  return new NextResponse(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
