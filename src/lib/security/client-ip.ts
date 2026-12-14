import type { NextRequest } from "next/server";

/**
 * Resolve the client IP from proxy headers.
 *
 * Vercel sets `x-real-ip` / `x-vercel-forwarded-for` for every request. When
 * self-hosting behind a reverse proxy, configure the proxy to overwrite these
 * headers so clients cannot spoof them.
 */
export function getClientIpFromHeaders(headers: Headers): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const vercelForwarded = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelForwarded) return vercelForwarded;

  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;

  return "unknown";
}

export function getClientIp(req: NextRequest): string {
  return getClientIpFromHeaders(req.headers);
}
