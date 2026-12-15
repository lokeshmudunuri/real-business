import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { getPublicOrigin } from "@/lib/http/public-origin";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";
import { isAppleWalletConfigured, isSupabaseConfigured } from "@/lib/env";
import { generateAppleWalletPass } from "@/domains/wallet_integrations";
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
  if (!isAppleWalletConfigured()) {
    return NextResponse.json(
      {
        error:
          "Apple Wallet is not configured. Supply APPLE_WALLET_PASS_TYPE_ID, TEAM_ID, CERT_PEM_BASE64, KEY_PEM_BASE64, and WWDR_PEM_BASE64 to enable .pkpass generation.",
      },
      { status: 501 }
    );
  }

  const { publicToken } = await context.params;
  let cardData: {
    id: string;
    businessId: string;
    cardCode: string;
    stampBalance: number;
    stampsRequired: number;
    businessName: string;
    cardTitle: string;
    customerName: string;
    rewardTitle: string;
  } | null = null;

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const row = db
      .prepare(
        `SELECT cc.id, cc.business_id, cc.card_code, cc.stamp_balance,
                lp.stamps_required, lp.name as card_title, lp.reward_title,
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
          card_code: string;
          stamp_balance: number;
          stamps_required: number;
          card_title: string;
          reward_title: string;
          business_name: string;
          customer_name: string;
        }
      | undefined;

    if (row) {
      cardData = {
        id: row.id,
        businessId: row.business_id,
        cardCode: row.card_code,
        stampBalance: row.stamp_balance,
        stampsRequired: row.stamps_required,
        businessName: row.business_name,
        cardTitle: row.card_title,
        customerName: row.customer_name,
        rewardTitle: row.reward_title,
      };
    }
  } else {
    const admin = createSupabaseAdminClient();
    const { data: card } = await admin
      .from("customer_cards")
      .select(
        "id, business_id, card_code, stamp_balance, businesses(name), customers(full_name), loyalty_programs(name, stamps_required, reward_title)"
      )
      .eq("public_token", publicToken)
      .maybeSingle();

    if (card) {
      const biz = card.businesses as unknown as { name: string } | null;
      const cust = card.customers as unknown as { full_name: string } | null;
      const prog = card.loyalty_programs as unknown as {
        name: string;
        stamps_required: number;
        reward_title: string;
      } | null;
      cardData = {
        id: card.id,
        businessId: card.business_id,
        cardCode: card.card_code,
        stampBalance: card.stamp_balance,
        stampsRequired: prog?.stamps_required ?? 8,
        businessName: biz?.name ?? "Loyalty Card",
        cardTitle: prog?.name ?? "Loyalty Card",
        customerName: cust?.full_name ?? "Member",
        rewardTitle: prog?.reward_title ?? "Reward",
      };
    }
  }

  if (!cardData) {
    return NextResponse.json({ error: "Card not found" }, { status: 404 });
  }

  const serialNumber = cardData.id;
  const authToken = randomBytes(20).toString("hex");
  const qrToken = createSignedQrToken({
    kind: "card",
    businessId: cardData.businessId,
    cardId: cardData.id,
    cardCode: cardData.cardCode,
  });

  if (isSupabaseConfigured()) {
    const admin = createSupabaseAdminClient();
    await admin.from("wallet_passes").upsert(
      {
        business_id: cardData.businessId,
        customer_card_id: cardData.id,
        platform: "apple",
        serial_number: serialNumber,
        auth_token: authToken,
        status: "issued",
        last_synced_at: new Date().toISOString(),
      },
      { onConflict: "platform,serial_number" }
    );
  }

  const origin = getPublicOrigin(req);
  const pass = await generateAppleWalletPass({
    serialNumber,
    authToken,
    webServiceUrl: `${origin}/api/wallet/apple`,
    businessName: cardData.businessName,
    cardTitle: cardData.cardTitle,
    customerName: cardData.customerName,
    stampBalance: cardData.stampBalance,
    stampsRequired: cardData.stampsRequired,
    rewardTitle: cardData.rewardTitle,
    backgroundColor: "#141619",
    foregroundColor: "#f8fafc",
    barcodeValue: qrToken,
  });

  if (!pass.ok) {
    return NextResponse.json({ error: pass.error }, { status: 501 });
  }

  return NextResponse.json({ ok: true, passJson: pass.passJson });
}
