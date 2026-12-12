import { createHmac, timingSafeEqual } from "crypto";
import { getQrTokenSecret } from "@/lib/env";

export interface EnrollmentQrPayload {
  kind: "enroll";
  businessId: string;
  programId: string;
  iat: number;
}

export interface CustomerCardQrPayload {
  kind: "card";
  businessId: string;
  cardId: string;
  cardCode: string;
  iat: number;
}

export type QrPayload = EnrollmentQrPayload | CustomerCardQrPayload;

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

function sign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function createSignedQrToken(
  payload: Omit<EnrollmentQrPayload, "iat"> | Omit<CustomerCardQrPayload, "iat">,
  secret = getQrTokenSecret()
): string {
  const fullPayload: QrPayload = {
    ...payload,
    iat: Math.floor(Date.now() / 1000),
  };
  const encoded = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = sign(encoded, secret);
  return `${encoded}.${signature}`;
}

export function verifySignedQrToken(
  token: string,
  secret = getQrTokenSecret()
): { valid: true; payload: QrPayload } | { valid: false; error: string } {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return { valid: false, error: "Malformed QR token" };
  }
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) {
    return { valid: false, error: "Empty QR token segment" };
  }

  const expectedSig = sign(encoded, secret);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, error: "Invalid QR token signature" };
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as QrPayload;
    if (!parsed || typeof parsed !== "object" || !parsed.kind || !parsed.businessId) {
      return { valid: false, error: "Invalid QR token payload" };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, error: "Corrupted QR token payload" };
  }
}
