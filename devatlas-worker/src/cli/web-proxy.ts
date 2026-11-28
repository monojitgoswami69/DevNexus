// Staged as Next.js proxy.ts by `devatlas serve`.
import { NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  const localUrl = process.env.DEVATLAS_LOCAL_ORIGIN;
  if (!localUrl) return NextResponse.json({ error: "Missing local origin." }, { status: 403 });
  const origin = request.headers.get("origin");
  if (request.headers.get("host") !== new URL(localUrl).host ||
      (origin !== null && origin !== localUrl) ||
      request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "This workspace accepts requests from its loopback origin only." }, { status: 403 });
  }
  return NextResponse.next();
}

// Pipeline callbacks carry full snapshots and authenticate inside their route.
// Routing them through Proxy would buffer and truncate large request bodies.
export const config = { matcher: "/api/((?!indexes/[^/]+/pipeline(?:/|$)).*)" };
