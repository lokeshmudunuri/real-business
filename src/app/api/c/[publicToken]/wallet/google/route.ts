import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getPublicOrigin } from "@/lib/http/public-origin";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";
import { isGoogleWalletConfigured, isSupabaseConfigured } from "@/lib/env";
import { createGoogleWalletSaveUrl } from "@/domains/wallet_integrations";
import { createSignedQrToken } from "@/lib/security/qr-token";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb } from "@/lib/db/local-sqlite";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ publicToken: string }> }
) {
  const rl = await checkRateLimit(`wallet:${getClientIp(req)}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  if (!isGoogleWalletConfigured()) {
    return NextResponse.json(
      {
        error:
          "Google Wallet is not configured. Supply GOOGLE_WALLET_ISSUER_ID, GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL, and GOOGLE_WALLET_PRIVATE_KEY.",
      },
      { status: 501 }
    );
  }

  const { publicToken } = await context.params;
  let cardData: {
    id: string;
    businessId: string;
    programId: string;
    cardCode: string;
    stampBalance: number;
    stampsRequired: number;
    businessName: string;
    cardTitle: string;
    customerName: string;
  } | null = null;

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const row = db
      .prepare(
        `SELECT cc.id, cc.business_id, cc.program_id, cc.card_code, cc.stamp_balance,
                lp.stamps_required, lp.name as card_title,
                b.name as business_name, c.full_name as customer_name
         FROM customer_cards cc
         JOIN businesses b ON b.id = cc.business_id
         JOIN customers c ON c.id = cc.customer_id
         JOIN loyalty_programs lp ON lp.id = cc.program_id
         WHERE cc.public_token = ?`
      )
      .get(publicToken) as
      | {
          id: string;
          business_id: string;
          program_id: string;
          card_code: string;
          stamp_balance: number;
          stamps_required: number;
          card_title: string;
          business_name: string;
          customer_name: string;
        }
      | undefined;

    if (row) {
      cardData = {
        id: row.id,
        businessId: row.business_id,
        programId: row.program_id,
        cardCode: row.card_code,
        stampBalance: row.stamp_balance,
        stampsRequired: row.stamps_required,
        businessName: row.business_name,
        cardTitle: row.card_title,
        customerName: row.customer_name,
      };
    }
  } else {
    const admin = createSupabaseAdminClient();
    const { data: card } = await admin
      .from("customer_cards")
      .select(
        "id, business_id, program_id, card_code, stamp_balance, businesses(name), customers(full_name), loyalty_programs(name, stamps_required)"
      )
      .eq("public_token", publicToken)
      .maybeSingle();

    if (card) {
      const biz = card.businesses as unknown as { name: string } | null;
      const cust = card.customers as unknown as { full_name: string } | null;
      const prog = card.loyalty_programs as unknown as {
        name: string;
        stamps_required: number;
      } | null;
      cardData = {
        id: card.id,
        businessId: card.business_id,
        programId: card.program_id,
        cardCode: card.card_code,
        stampBalance: card.stamp_balance,
        stampsRequired: prog?.stamps_required ?? 8,
        businessName: biz?.name ?? "Loyalty Card",
        cardTitle: prog?.name ?? "Loyalty Card",
        customerName: cust?.full_name ?? "Member",
      };
    }
  }

  if (!cardData) {
    return NextResponse.json({ error: "Card not found" }, { status: 404 });
  }

  const qrToken = createSignedQrToken({
    kind: "card",
    businessId: cardData.businessId,
    cardId: cardData.id,
    cardCode: cardData.cardCode,
  });

  const origin = getPublicOrigin(req);
  let location: { latitude: number; longitude: number } | null = null;
  if (isSupabaseConfigured()) {
    const admin = createSupabaseAdminClient();
    const { data: loc } = await admin
      .from("business_locations")
      .select("latitude, longitude")
      .eq("business_id", cardData.businessId)
      .eq("is_primary", true)
      .limit(1)
      .maybeSingle();
    if (typeof loc?.latitude === "number" && typeof loc?.longitude === "number") {
      location = { latitude: loc.latitude, longitude: loc.longitude };
    }
  }

  const result = await createGoogleWalletSaveUrl({
    cardId: cardData.id,
    programId: cardData.programId,
    businessName: cardData.businessName,
    cardTitle: cardData.cardTitle,
    customerName: cardData.customerName,
    cardCode: cardData.cardCode,
    stampBalance: cardData.stampBalance,
    stampsRequired: cardData.stampsRequired,
    barcodeValue: qrToken,
    origin,
    location,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 501 });
  }

  if (isSupabaseConfigured()) {
    const admin = createSupabaseAdminClient();
    await admin.from("wallet_passes").upsert(
      {
        business_id: cardData.businessId,
        customer_card_id: cardData.id,
        platform: "google",
        serial_number: result.objectId,
        auth_token: randomBytes(16).toString("hex"),
        status: "issued",
        last_synced_at: new Date().toISOString(),
      },
      { onConflict: "platform,serial_number" }
    );
  }

  return NextResponse.json({ ok: true, saveUrl: result.saveUrl });
}
