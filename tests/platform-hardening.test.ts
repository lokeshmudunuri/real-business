import { describe, expect, it, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { getClientIpFromHeaders } from "@/lib/security/client-ip";
import { getPublicOrigin } from "@/lib/http/public-origin";
import { QR_BUCKET } from "@/lib/qr/asset-store";
import { isSafeQrFileName, isSafeQrId } from "@/lib/qr/paths";

afterEach(() => {
  delete process.env.NEXT_PUBLIC_APP_URL;
});

describe("Client IP resolution", () => {
  it("prefers proxy-set headers over a client supplied x-forwarded-for", () => {
    const headers = new Headers({
      "x-real-ip": "203.0.113.10",
      "x-forwarded-for": "1.2.3.4, 203.0.113.10",
    });
    expect(getClientIpFromHeaders(headers)).toBe("203.0.113.10");
  });

  it("falls back to the first forwarded address when proxy headers are absent", () => {
    const headers = new Headers({ "x-forwarded-for": "198.51.100.7, 10.0.0.1" });
    expect(getClientIpFromHeaders(headers)).toBe("198.51.100.7");
  });

  it("returns 'unknown' instead of crashing when no address headers exist", () => {
    expect(getClientIpFromHeaders(new Headers())).toBe("unknown");
  });
});

describe("Public origin resolution", () => {
  it("uses NEXT_PUBLIC_APP_URL when configured", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://loyalty.example.com/";
    const req = new NextRequest("http://internal-host/api/health", {
      headers: { host: "preview.vercel.app" },
    });
    expect(getPublicOrigin(req)).toBe("https://loyalty.example.com");
  });

  it("honours forwarded host and proto for self-hosted proxies", () => {
    process.env.NEXT_PUBLIC_APP_URL = "";
    const req = new NextRequest("http://internal-host/api/health", {
      headers: {
        "x-forwarded-host": "cards.example.com",
        "x-forwarded-proto": "https",
      },
    });
    expect(getPublicOrigin(req)).toBe("https://cards.example.com");
  });
});

describe("QR asset path validation", () => {
  it("accepts generated identifiers and filenames", () => {
    expect(isSafeQrId("0f4f33c4-2fd5-4f88-a27e-0d766a9c1f65")).toBe(true);
    expect(isSafeQrFileName("hub-0f4f33c4-2fd5-4f88-a27e-0d766a9c1f65-9a5a766c.png")).toBe(true);
  });

  it("rejects traversal and unexpected file types", () => {
    expect(isSafeQrFileName("../../.env")).toBe(false);
    expect(isSafeQrFileName("qr.svg")).toBe(false);
    expect(isSafeQrFileName("..\\secret.png")).toBe(false);
    expect(isSafeQrId("../businesses")).toBe(false);
  });

  it("keeps the storage bucket name stable", () => {
    expect(QR_BUCKET).toBe("business-qr");
  });
});
