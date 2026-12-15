import { createHmac, timingSafeEqual } from "crypto";

const DEFAULT_TOLERANCE_SECONDS = 300; // 5 minutes

export function signWebhookPayload(
  rawBody: string,
  secret: string,
  timestampSeconds = Math.floor(Date.now() / 1000)
): string {
  const signedPayload = `${timestampSeconds}.${rawBody}`;
  const sig = createHmac("sha256", secret).update(signedPayload).digest("hex");
  return `t=${timestampSeconds},v1=${sig}`;
}

export function verifyWebhookSignature(params: {
  rawBody: string;
  header: string | null;
  secret: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): { ok: true; timestamp: number } | { ok: false; reason: string } {
  const {
    rawBody,
    header,
    secret,
    nowSeconds = Math.floor(Date.now() / 1000),
    toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
  } = params;

  if (!secret || secret.length < 16) {
    return { ok: false, reason: "Webhook signing secret is not configured." };
  }
  if (!header) {
    return { ok: false, reason: "Missing signature header." };
  }

  const parts = Object.fromEntries(
    header
      .split(",")
      .map((kv) => kv.trim().split("="))
      .filter((pair) => pair.length === 2)
  ) as { t?: string; v1?: string };

  const ts = Number(parts.t);
  const sigHex = parts.v1;
  if (!Number.isFinite(ts) || !sigHex || !/^[0-9a-f]{64}$/i.test(sigHex)) {
    return { ok: false, reason: "Malformed signature header." };
  }

  if (Math.abs(nowSeconds - ts) > toleranceSeconds) {
    return { ok: false, reason: "Webhook timestamp outside tolerance window." };
  }

  const expectedHex = createHmac("sha256", secret)
    .update(`${ts}.${rawBody}`)
    .digest("hex");

  const provided = Buffer.from(sigHex, "hex");
  const expected = Buffer.from(expectedHex, "hex");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return { ok: false, reason: "Invalid webhook signature." };
  }

  return { ok: true, timestamp: ts };
}
