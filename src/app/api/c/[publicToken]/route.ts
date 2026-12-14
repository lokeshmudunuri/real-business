import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSignedQrToken } from "@/lib/security/qr-token";
import { getWalletIntegrationStatus } from "@/domains/wallet_integrations";
import { getLocalDb } from "@/lib/db/local-sqlite";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ publicToken: string }> }
) {
  const rl = await checkRateLimit(`card:${getClientIp(req)}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please try again in a minute." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  const { publicToken } = await context.params;
  if (!publicToken || publicToken.length < 16) {
    return NextResponse.json({ error: "Invalid card token" }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const card = db
      .prepare(
        `SELECT cc.id, cc.business_id, cc.customer_id, cc.program_id, cc.card_code,
                cc.stamp_balance, cc.points_balance, cc.lifetime_stamps, cc.lifetime_points,
                cc.status, cc.created_at,
                b.name as b_name, b.category as b_category,
                c.full_name as c_full_name,
                lp.name as p_name, lp.program_type as p_type, lp.stamps_required as p_stamps,
                lp.points_per_visit as p_ppv, lp.points_reward_threshold as p_prt,
                lp.reward_title as p_reward_title, lp.reward_description as p_reward_desc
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
          customer_id: string;
          program_id: string;
          card_code: string;
          stamp_balance: number;
          points_balance: number;
          lifetime_stamps: number;
          lifetime_points: number;
          status: string;
          created_at: string;
          b_name: string;
          b_category: string;
          c_full_name: string;
          p_name: string;
          p_type: string;
          p_stamps: number;
          p_ppv: number;
          p_prt: number;
          p_reward_title: string;
          p_reward_desc: string | null;
        }
      | undefined;

    if (!card) {
      return NextResponse.json({ error: "Loyalty card not found" }, { status: 404 });
    }

    const tpl = db
      .prepare(
        "SELECT schema_version, config FROM card_templates WHERE business_id = ? AND program_id = ? AND is_active = 1 LIMIT 1"
      )
      .get(card.business_id, card.program_id) as
      | { schema_version: number; config: string }
      | undefined;

    const rewards = db
      .prepare(
        "SELECT id, title, status, unlocked_at, redeemed_at FROM rewards WHERE customer_card_id = ? AND business_id = ? ORDER BY unlocked_at DESC LIMIT 10"
      )
      .all(card.id, card.business_id);

    const transactions = db
      .prepare(
        "SELECT id, transaction_type, stamps_delta, points_delta, note, created_at FROM loyalty_transactions WHERE customer_card_id = ? AND business_id = ? ORDER BY created_at DESC LIMIT 20"
      )
      .all(card.id, card.business_id);

    const staffScanToken = createSignedQrToken({
      kind: "card",
      businessId: card.business_id,
      cardId: card.id,
      cardCode: card.card_code,
    });

    const qrDataUrl = await QRCode.toDataURL(staffScanToken, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "M",
    });

    return NextResponse.json(
      {
        card: {
          id: card.id,
          cardCode: card.card_code,
          stampBalance: card.stamp_balance,
          pointsBalance: card.points_balance,
          lifetimeStamps: card.lifetime_stamps,
          lifetimePoints: card.lifetime_points,
          status: card.status,
          createdAt: card.created_at,
        },
        business: { id: card.business_id, name: card.b_name, category: card.b_category },
        customer: { id: card.customer_id, full_name: card.c_full_name },
        program: {
          id: card.program_id,
          name: card.p_name,
          program_type: card.p_type,
          stamps_required: card.p_stamps,
          points_per_visit: card.p_ppv,
          points_reward_threshold: card.p_prt,
          reward_title: card.p_reward_title,
          reward_description: card.p_reward_desc,
        },
        template: tpl
          ? { schema_version: tpl.schema_version, config: JSON.parse(tpl.config) }
          : null,
        rewards,
        transactions,
        staffScanToken,
        qrDataUrl,
        walletStatus: getWalletIntegrationStatus(),
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: card, error } = await admin
    .from("customer_cards")
    .select(
      `
      id,
      business_id,
      customer_id,
      program_id,
      card_code,
      stamp_balance,
      points_balance,
      lifetime_stamps,
      lifetime_points,
      status,
      created_at,
      businesses (id, name, category, logo_url),
      customers (id, full_name),
      loyalty_programs (id, name, program_type, stamps_required, points_per_visit, points_reward_threshold, reward_title, reward_description)
    `
    )
    .eq("public_token", publicToken)
    .maybeSingle();

  if (error || !card) {
    return NextResponse.json({ error: "Loyalty card not found" }, { status: 404 });
  }

  const [{ data: template }, { data: rewards }, { data: transactions }] =
    await Promise.all([
      admin
        .from("card_templates")
        .select("schema_version, config")
        .eq("business_id", card.business_id)
        .eq("program_id", card.program_id)
        .eq("is_active", true)
        .maybeSingle(),
      admin
        .from("rewards")
        .select("id, title, status, unlocked_at, redeemed_at")
        .eq("customer_card_id", card.id)
        .eq("business_id", card.business_id)
        .order("unlocked_at", { ascending: false })
        .limit(10),
      admin
        .from("loyalty_transactions")
        .select("id, transaction_type, stamps_delta, points_delta, note, created_at")
        .eq("customer_card_id", card.id)
        .eq("business_id", card.business_id)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

  const staffScanToken = createSignedQrToken({
    kind: "card",
    businessId: card.business_id,
    cardId: card.id,
    cardCode: card.card_code,
  });

  const qrDataUrl = await QRCode.toDataURL(staffScanToken, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: "M",
  });

  return NextResponse.json(
    {
      card: {
        id: card.id,
        cardCode: card.card_code,
        stampBalance: card.stamp_balance,
        pointsBalance: card.points_balance,
        lifetimeStamps: card.lifetime_stamps,
        lifetimePoints: card.lifetime_points,
        status: card.status,
        createdAt: card.created_at,
      },
      business: card.businesses,
      customer: card.customers,
      program: card.loyalty_programs,
      template: template ?? null,
      rewards: rewards ?? [],
      transactions: transactions ?? [],
      staffScanToken,
      qrDataUrl,
      walletStatus: getWalletIntegrationStatus(),
    },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
  );
}
