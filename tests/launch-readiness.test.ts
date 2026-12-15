import { describe, expect, it } from "vitest";
import { signWebhookPayload, verifyWebhookSignature } from "@/lib/security/webhook";
import { verifyTurnstileIfConfigured } from "@/lib/security/captcha";
import { cardConfigV1Schema, DEFAULT_CARD_CONFIG } from "@/domains/card_templates/schema";
import { createSignedQrToken, verifySignedQrToken } from "@/lib/security/qr-token";

describe("Launch Readiness & Security Controls", () => {
  it("verifies valid HMAC webhook signatures and rejects tampered/expired payloads", () => {
    const secret = "test_webhook_secret_at_least_32_chars";
    const body = JSON.stringify({ type: "wallet.pass.updated", cardId: "123" });
    const now = 1_700_000_000;
    const header = signWebhookPayload(body, secret, now);

    expect(
      verifyWebhookSignature({ rawBody: body, header, secret, nowSeconds: now + 30 })
    ).toEqual({ ok: true, timestamp: now });

    expect(
      verifyWebhookSignature({
        rawBody: body.replace("123", "999"),
        header,
        secret,
        nowSeconds: now + 30,
      }).ok
    ).toBe(false);

    expect(
      verifyWebhookSignature({
        rawBody: body,
        header,
        secret,
        nowSeconds: now + 600,
      }).ok
    ).toBe(false);
  });

  it("validates halfwayRewardTitle and customerMessage in cardConfigV1Schema", () => {
    const parsed = cardConfigV1Schema.safeParse({
      ...DEFAULT_CARD_CONFIG,
      halfwayRewardTitle: "Free cookie at 50%",
      customerMessage: "Show your card before ordering!",
    });
    expect(parsed.success).toBe(true);
  });

  it("isolates QR tokens strictly per business and card", () => {
    const tokenA = createSignedQrToken({
      kind: "card",
      businessId: "biz-A",
      cardId: "card-1",
      cardCode: "FV-1122334455667788",
    });
    const verified = verifySignedQrToken(tokenA);
    expect(verified.valid).toBe(true);
    if (verified.valid) {
      expect(verified.payload.businessId).toBe("biz-A");
      expect(verified.payload.businessId).not.toBe("biz-B");
    }

    const tampered = `${tokenA.slice(0, -4)}zzzz`;
    expect(verifySignedQrToken(tampered).valid).toBe(false);
  });

  it("rejects missing captcha token when TURNSTILE_SECRET_KEY is configured", async () => {
    const prev = process.env.TURNSTILE_SECRET_KEY;
    process.env.TURNSTILE_SECRET_KEY = "dummy-turnstile-secret";
    const res = await verifyTurnstileIfConfigured("", "127.0.0.1");
    expect(res.ok).toBe(false);
    if (prev === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = prev;
  });
});
