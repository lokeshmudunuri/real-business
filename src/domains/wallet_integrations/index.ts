import { createSign } from "crypto";
import { isAppleWalletConfigured, isGoogleWalletConfigured } from "@/lib/env";

export interface WalletIntegrationStatus {
  apple: {
    configured: boolean;
    reason: string | null;
  };
  google: {
    configured: boolean;
    reason: string | null;
  };
}

export function getWalletIntegrationStatus(): WalletIntegrationStatus {
  const googleConfigured = isGoogleWalletConfigured();

  return {
    apple: {
      // The repository can build the PassKit JSON payload, but it does not yet
      // sign a .pkpass archive (PKCS#7 + manifest). Until that ships, never
      // advertise an Apple Wallet button that would download an unusable file.
      configured: false,
      reason:
        "Apple Wallet is not available in this release. Use the web card or bookmark it to your home screen.",
    },
    google: {
      configured: googleConfigured,
      reason: googleConfigured
        ? null
        : "Google Wallet service account credentials (GOOGLE_WALLET_ISSUER_ID, SERVICE_ACCOUNT_EMAIL, PRIVATE_KEY) are not configured.",
    },
  };
}

export interface ApplePassPayload {
  serialNumber: string;
  authToken: string;
  webServiceUrl: string;
  businessName: string;
  cardTitle: string;
  customerName: string;
  stampBalance: number;
  stampsRequired: number;
  rewardTitle: string;
  backgroundColor: string;
  foregroundColor: string;
  barcodeValue: string;
}

export async function generateAppleWalletPass(
  payload: ApplePassPayload
): Promise<{ ok: true; passJson: Record<string, unknown> } | { ok: false; error: string }> {
  if (!isAppleWalletConfigured()) {
    return {
      ok: false,
      error: "Apple Wallet is disabled until PassKit signing certificates are configured.",
    };
  }

  return {
    ok: true,
    passJson: {
      formatVersion: 1,
      passTypeIdentifier: process.env.APPLE_WALLET_PASS_TYPE_ID,
      teamIdentifier: process.env.APPLE_WALLET_TEAM_ID,
      serialNumber: payload.serialNumber,
      authenticationToken: payload.authToken,
      webServiceURL: payload.webServiceUrl,
      organizationName: payload.businessName,
      description: payload.cardTitle,
      backgroundColor: payload.backgroundColor,
      foregroundColor: payload.foregroundColor,
      storeCard: {
        primaryFields: [
          {
            key: "stamps",
            label: "STAMPS",
            value: `${payload.stampBalance} / ${payload.stampsRequired}`,
          },
        ],
        secondaryFields: [
          { key: "member", label: "MEMBER", value: payload.customerName },
          { key: "reward", label: "REWARD", value: payload.rewardTitle },
        ],
      },
      barcodes: [
        {
          format: "PKBarcodeFormatQR",
          message: payload.barcodeValue,
          messageEncoding: "iso-8859-1",
        },
      ],
    },
  };
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

export async function createGoogleWalletSaveUrl(payload: {
  cardId: string;
  programId: string;
  businessName: string;
  cardTitle: string;
  customerName: string;
  cardCode: string;
  stampBalance: number;
  stampsRequired: number;
  barcodeValue: string;
  origin: string;
  location?: { latitude: number; longitude: number } | null;
}): Promise<{ ok: true; saveUrl: string; objectId: string } | { ok: false; error: string }> {
  if (!isGoogleWalletConfigured()) {
    return {
      ok: false,
      error: "Google Wallet is disabled until issuer credentials are configured.",
    };
  }

  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID!;
  const serviceEmail = process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL!;
  const privateKey = process.env.GOOGLE_WALLET_PRIVATE_KEY!.replace(/\\n/g, "\n");

  const classId = `${issuerId}.${payload.programId.replace(/-/g, "_")}`;
  const objectId = `${issuerId}.${payload.cardId.replace(/-/g, "_")}`;

  const locationEntries = payload.location
    ? [{ latitude: payload.location.latitude, longitude: payload.location.longitude }]
    : undefined;

  const claims = {
    iss: serviceEmail,
    aud: "google",
    typ: "savetowallet",
    iat: Math.floor(Date.now() / 1000),
    origins: [payload.origin],
    payload: {
      loyaltyClasses: [
        {
          id: classId,
          issuerName: payload.businessName,
          programName: payload.cardTitle,
          reviewStatus: "UNDER_REVIEW",
          ...(locationEntries ? { locations: locationEntries } : {}),
        },
      ],
      loyaltyObjects: [
        {
          id: objectId,
          classId,
          state: "ACTIVE",
          accountId: payload.cardCode,
          accountName: payload.customerName,
          loyaltyPoints: {
            label: "Stamps",
            balance: { int: payload.stampBalance },
          },
          barcode: {
            type: "QR_CODE",
            value: payload.barcodeValue,
          },
          ...(locationEntries ? { locations: locationEntries } : {}),
        },
      ],
    },
  };

  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = base64Url(JSON.stringify(claims));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${body}`);
  const signature = signer.sign(privateKey, "base64url");
  const jwt = `${header}.${body}.${signature}`;

  return {
    ok: true,
    objectId,
    saveUrl: `https://pay.google.com/gp/v/save/${jwt}`,
  };
}

export async function syncGoogleWalletObject(payload: {
  cardId: string;
  balance: number;
  label?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isGoogleWalletConfigured()) {
    return { ok: false, error: "Google Wallet not configured" };
  }

  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID!;
  const serviceEmail = process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL!;
  const privateKey = process.env.GOOGLE_WALLET_PRIVATE_KEY!.replace(/\\n/g, "\n");
  const objectId = `${issuerId}.${payload.cardId.replace(/-/g, "_")}`;

  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const assertion = base64Url(
    JSON.stringify({
      iss: serviceEmail,
      scope: "https://www.googleapis.com/auth/wallet_object.issuer",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${assertion}`);
  const sig = signer.sign(privateKey, "base64url");

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${header}.${assertion}.${sig}`,
      }),
    });
    if (!tokenRes.ok) {
      return { ok: false, error: `OAuth token error (${tokenRes.status})` };
    }
    const { access_token } = (await tokenRes.json()) as { access_token: string };

    const patchRes = await fetch(
      `https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(
        objectId
      )}`,
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${access_token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          loyaltyPoints: {
            label: payload.label || "Stamps",
            balance: { int: payload.balance },
          },
        }),
      }
    );

    if (!patchRes.ok) {
      return { ok: false, error: `Wallet PATCH error (${patchRes.status})` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Google Wallet sync failed",
    };
  }
}
