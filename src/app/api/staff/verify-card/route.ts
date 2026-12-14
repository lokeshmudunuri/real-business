import { NextRequest, NextResponse } from "next/server";
import { verifyCardTokenSchema } from "@/domains/transactions/schema";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { verifySignedQrToken } from "@/lib/security/qr-token";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb } from "@/lib/db/local-sqlite";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = verifyCardTokenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid verification request" },
      { status: 400 }
    );
  }

  const { businessId, qrTokenOrCode } = parsed.data;
  const auth = await requireBusinessMembership(businessId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  // Card codes are short and human-typable, so bound failed lookups per staff
  // member/IP to stop scripted enumeration.
  const verifyLimit = await checkRateLimit(
    `verify-card:${auth.membership.userId}:${getClientIp(req)}`,
    30,
    60_000
  );
  if (!verifyLimit.allowed) {
    return NextResponse.json(
      { error: "Too many card lookups. Please wait a minute." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  let cardIdFilter: string | null = null;
  let cardCodeFilter: string | null = null;

  if (qrTokenOrCode.includes(".")) {
    const verified = verifySignedQrToken(qrTokenOrCode);
    if (!verified.valid || verified.payload.kind !== "card") {
      return NextResponse.json({ error: "Invalid customer card QR token" }, { status: 403 });
    }
    if (verified.payload.businessId !== businessId) {
      return NextResponse.json(
        { error: "This loyalty card belongs to a different business." },
        { status: 403 }
      );
    }
    cardIdFilter = verified.payload.cardId;
  } else {
    cardCodeFilter = qrTokenOrCode.toUpperCase();
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const row = (
      cardIdFilter
        ? db
            .prepare(
              `SELECT cc.id, cc.business_id, cc.card_code, cc.stamp_balance, cc.points_balance, cc.lifetime_stamps, cc.lifetime_points, cc.status,
                      c.id as c_id, c.full_name as c_name, c.email as c_email, c.phone as c_phone,
                      lp.id as p_id, lp.name as p_name, lp.program_type as p_type, lp.stamps_required as p_stamps, lp.points_per_visit as p_ppv, lp.points_reward_threshold as p_prt, lp.reward_title as p_reward
               FROM customer_cards cc
               JOIN customers c ON c.id = cc.customer_id
               JOIN loyalty_programs lp ON lp.id = cc.program_id
               WHERE cc.business_id = ? AND cc.id = ?`
            )
            .get(businessId, cardIdFilter)
        : db
            .prepare(
              `SELECT cc.id, cc.business_id, cc.card_code, cc.stamp_balance, cc.points_balance, cc.lifetime_stamps, cc.lifetime_points, cc.status,
                      c.id as c_id, c.full_name as c_name, c.email as c_email, c.phone as c_phone,
                      lp.id as p_id, lp.name as p_name, lp.program_type as p_type, lp.stamps_required as p_stamps, lp.points_per_visit as p_ppv, lp.points_reward_threshold as p_prt, lp.reward_title as p_reward
               FROM customer_cards cc
               JOIN customers c ON c.id = cc.customer_id
               JOIN loyalty_programs lp ON lp.id = cc.program_id
               WHERE cc.business_id = ? AND cc.card_code = ?`
            )
            .get(businessId, cardCodeFilter!)
    ) as
      | {
          id: string;
          business_id: string;
          card_code: string;
          stamp_balance: number;
          points_balance: number;
          lifetime_stamps: number;
          lifetime_points: number;
          status: string;
          c_id: string;
          c_name: string;
          c_email: string | null;
          c_phone: string | null;
          p_id: string;
          p_name: string;
          p_type: string;
          p_stamps: number;
          p_ppv: number;
          p_prt: number;
          p_reward: string;
        }
      | undefined;

    if (!row) {
      return NextResponse.json({ error: "Customer card not found" }, { status: 404 });
    }

    const rewards = db
      .prepare(
        "SELECT id, title, status, unlocked_at, redeemed_at FROM rewards WHERE customer_card_id = ? AND business_id = ? ORDER BY unlocked_at DESC LIMIT 10"
      )
      .all(row.id, businessId);

    const transactions = db
      .prepare(
        "SELECT id, transaction_type, stamps_delta, points_delta, note, created_at FROM loyalty_transactions WHERE customer_card_id = ? AND business_id = ? ORDER BY created_at DESC LIMIT 15"
      )
      .all(row.id, businessId);

    return NextResponse.json({
      card: {
        id: row.id,
        business_id: row.business_id,
        card_code: row.card_code,
        stamp_balance: row.stamp_balance,
        points_balance: row.points_balance,
        lifetime_stamps: row.lifetime_stamps,
        lifetime_points: row.lifetime_points,
        status: row.status,
        customers: {
          id: row.c_id,
          full_name: row.c_name,
          email: row.c_email,
          phone: row.c_phone,
        },
        loyalty_programs: {
          id: row.p_id,
          name: row.p_name,
          program_type: row.p_type,
          stamps_required: row.p_stamps,
          points_per_visit: row.p_ppv,
          points_reward_threshold: row.p_prt,
          reward_title: row.p_reward,
        },
      },
      rewards,
      transactions,
    });
  }

  const admin = createSupabaseAdminClient();
  let query = admin
    .from("customer_cards")
    .select(
      `
      id,
      business_id,
      card_code,
      stamp_balance,
      points_balance,
      lifetime_stamps,
      lifetime_points,
      status,
      customers (id, full_name, email, phone),
      loyalty_programs (id, name, program_type, stamps_required, points_per_visit, points_reward_threshold, reward_title)
    `
    )
    .eq("business_id", businessId);

  if (cardIdFilter) {
    query = query.eq("id", cardIdFilter);
  } else if (cardCodeFilter) {
    query = query.eq("card_code", cardCodeFilter);
  }

  const { data: card, error } = await query.maybeSingle();

  if (error || !card) {
    return NextResponse.json({ error: "Customer card not found" }, { status: 404 });
  }

  const [{ data: rewards }, { data: transactions }] = await Promise.all([
    admin
      .from("rewards")
      .select("id, title, status, unlocked_at, redeemed_at")
      .eq("customer_card_id", card.id)
      .eq("business_id", businessId)
      .order("unlocked_at", { ascending: false })
      .limit(10),
    admin
      .from("loyalty_transactions")
      .select("id, transaction_type, stamps_delta, points_delta, note, created_at")
      .eq("customer_card_id", card.id)
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(15),
  ]);

  return NextResponse.json(
    {
      card,
      rewards: rewards ?? [],
      transactions: transactions ?? [],
    },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
  );
}
