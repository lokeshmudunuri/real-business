import { describe, expect, it, beforeEach } from "vitest";
import {
  createSignedQrToken,
  verifySignedQrToken,
} from "../src/lib/security/qr-token";
import {
  checkRateLimit,
  clearRateLimitStore,
} from "../src/lib/security/rate-limit";
import {
  cardConfigV1Schema,
  DEFAULT_CARD_CONFIG,
} from "../src/domains/card_templates/schema";
import { customerEnrollmentSchema } from "../src/domains/customers/schema";
import {
  issueLoyaltySchema,
  redeemRewardSchema,
} from "../src/domains/transactions/schema";
import {
  createGoogleWalletSaveUrl,
  generateAppleWalletPass,
  getWalletIntegrationStatus,
} from "../src/domains/wallet_integrations";
import { isSupabaseConfigured } from "../src/lib/env";

describe("QR Token Security", () => {
  const secret = "test-secret-key-at-least-32-chars-long";

  it("signs and verifies an enrollment QR token", () => {
    const token = createSignedQrToken(
      {
        kind: "enroll",
        businessId: "11111111-1111-1111-1111-111111111111",
        programId: "22222222-2222-2222-2222-222222222222",
      },
      secret
    );
    const result = verifySignedQrToken(token, secret);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.payload.kind).toBe("enroll");
      expect(result.payload.businessId).toBe(
        "11111111-1111-1111-1111-111111111111"
      );
    }
  });

  it("rejects tampered QR tokens", () => {
    const token = createSignedQrToken(
      {
        kind: "card",
        businessId: "11111111-1111-1111-1111-111111111111",
        cardId: "33333333-3333-3333-3333-333333333333",
        cardCode: "FV-1234",
      },
      secret
    );
    const tampered = `${token.slice(0, -1)}X`;
    const result = verifySignedQrToken(tampered, secret);
    expect(result.valid).toBe(false);
  });
});

describe("Rate Limiter", () => {
  beforeEach(() => clearRateLimitStore());

  it("enforces request caps within window", async () => {
    expect((await checkRateLimit("enroll:1.2.3.4", 2, 60_000)).allowed).toBe(true);
    expect((await checkRateLimit("enroll:1.2.3.4", 2, 60_000)).allowed).toBe(true);
    expect((await checkRateLimit("enroll:1.2.3.4", 2, 60_000)).allowed).toBe(false);
  });
});

describe("Domain Validation Schemas", () => {
  it("validates versioned card config v1 and enforces 4-12 stamps", () => {
    expect(cardConfigV1Schema.safeParse(DEFAULT_CARD_CONFIG).success).toBe(true);
    expect(
      cardConfigV1Schema.safeParse({ ...DEFAULT_CARD_CONFIG, stampCount: 3 })
        .success
    ).toBe(false);
    expect(
      cardConfigV1Schema.safeParse({ ...DEFAULT_CARD_CONFIG, stampCount: 13 })
        .success
    ).toBe(false);
    expect(
      cardConfigV1Schema.safeParse({
        ...DEFAULT_CARD_CONFIG,
        backgroundColor: "not-hex",
      }).success
    ).toBe(false);
  });

  it("requires email or phone on customer enrollment", () => {
    expect(
      customerEnrollmentSchema.safeParse({
        token: "abcdefghij.signature",
        fullName: "Alex Rivera",
      }).success
    ).toBe(false);

    expect(
      customerEnrollmentSchema.safeParse({
        token: "abcdefghij.signature",
        fullName: "Alex Rivera",
        email: "alex@example.com",
      }).success
    ).toBe(true);
  });

  it("requires idempotencyKey on staff stamp and redeem calls", () => {
    expect(
      issueLoyaltySchema.safeParse({
        businessId: "11111111-1111-1111-1111-111111111111",
        customerCardId: "22222222-2222-2222-2222-222222222222",
        amount: 1,
      }).success
    ).toBe(false);

    expect(
      redeemRewardSchema.safeParse({
        businessId: "11111111-1111-4111-8111-111111111111",
        rewardId: "33333333-3333-4333-8333-333333333333",
        idempotencyKey: "redeem-uuid-12345678",
      }).success
    ).toBe(true);
  });
});

describe("Wallet Integration Gating", () => {
  it("never fakes configured state when credentials are absent", async () => {
    const status = getWalletIntegrationStatus();
    expect(status.apple.configured).toBe(false);
    expect(status.google.configured).toBe(false);

    const apple = await generateAppleWalletPass({
      serialNumber: "123",
      authToken: "auth-123",
      webServiceUrl: "https://example.com/api/wallet/apple",
      businessName: "Test",
      cardTitle: "Club",
      customerName: "Alex",
      stampBalance: 1,
      stampsRequired: 8,
      rewardTitle: "Free Coffee",
      backgroundColor: "#111111",
      foregroundColor: "#ffffff",
      barcodeValue: "FV-123",
    });
    expect(apple.ok).toBe(false);

    const google = await createGoogleWalletSaveUrl({
      cardId: "11111111-1111-4111-8111-111111111111",
      programId: "22222222-2222-4222-8222-222222222222",
      businessName: "Test",
      cardTitle: "Club",
      customerName: "Alex",
      cardCode: "FV-123",
      stampBalance: 1,
      stampsRequired: 8,
      barcodeValue: "FV-123",
      origin: "https://example.com",
    });
    expect(google.ok).toBe(false);
  });
});

describe("Production Database Guard", () => {
  it("refuses silent fallback to SQLite when VERCEL=1 and Supabase is unconfigured", () => {
    const prevVercel = process.env.VERCEL;
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.VERCEL = "1";
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    try {
      expect(() => isSupabaseConfigured()).toThrow(
        /Supabase configuration is required in production/
      );
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    }
  });
});
