import type { NextRequest } from "next/server";
import { getAppUrl } from "@/lib/env";

/**
 * Build the canonical public origin used inside QR codes and emailed links.
 *
 * `NEXT_PUBLIC_APP_URL` wins when configured, which avoids encoding an
 * internal/preview deployment host into printed QR codes. Otherwise we use
 * the proxy headers populated by Vercel/production reverse proxies.
 */
export function getPublicOrigin(req: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  const host =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host")?.trim();
  if (host) {
    const proto =
      req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
    return `${proto}://${host}`;
  }

  return req.nextUrl.origin?.replace(/\/+$/, "") || getAppUrl();
}
