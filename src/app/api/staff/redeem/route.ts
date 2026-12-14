import { NextRequest, NextResponse } from "next/server";
import { redeemRewardSchema } from "@/domains/transactions/schema";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { isGoogleWalletConfigured, isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";
import { syncGoogleWalletObject } from "@/domains/wallet_integrations";
import { logEvent } from "@/lib/logger";
import { scopedIdempotencyKey } from "@/lib/security/idempotency";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate" };

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = redeemRewardSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid redemption payload" },
      { status: 400 }
    );
  }

  const { businessId, rewardId, idempotencyKey } = parsed.data;
  const auth = await requireBusinessMembership(businessId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  // Scope the client key to this reward + operation so a key already used for
  // a stamp (or another reward) cannot turn a redemption into a silent no-op.
  const scopedKey = scopedIdempotencyKey("redeem", rewardId, idempotencyKey);

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    db.exec("BEGIN IMMEDIATE;");
    try {
      const existingTx = db
        .prepare(
          "SELECT id FROM loyalty_transactions WHERE business_id = ? AND idempotency_key = ? LIMIT 1"
        )
        .get(businessId, scopedKey) as { id: string } | undefined;

      if (existingTx) {
        const existingRedemption = db
          .prepare(
            `SELECT r.id, cc.stamp_balance, cc.points_balance
             FROM redemptions r
             JOIN customer_cards cc ON cc.id = r.customer_card_id
             WHERE r.transaction_id = ? LIMIT 1`
          )
          .get(existingTx.id) as
          | { id: string; stamp_balance: number; points_balance: number }
          | undefined;
        db.exec("COMMIT;");
        return NextResponse.json(
          {
            ok: true,
            duplicate: true,
            redemptionId: existingRedemption?.id,
            stampBalance: existingRedemption?.stamp_balance ?? 0,
            pointsBalance: existingRedemption?.points_balance ?? 0,
          },
          { status: 200 }
        );
      }

      const reward = db
        .prepare(
          "SELECT id, customer_card_id, program_id, title FROM rewards WHERE id = ? AND business_id = ? AND status = 'unlocked'"
        )
        .get(rewardId, businessId) as
        | {
            id: string;
            customer_card_id: string;
            program_id: string;
            title: string;
          }
        | undefined;

      if (!reward) {
        db.exec("ROLLBACK;");
        return NextResponse.json(
          { error: "Eligible unlocked reward not found" },
          { status: 404 }
        );
      }

      const card = db
        .prepare(
          "SELECT id, stamp_balance, points_balance FROM customer_cards WHERE id = ? AND business_id = ?"
        )
        .get(reward.customer_card_id, businessId) as {
        id: string;
        stamp_balance: number;
        points_balance: number;
      };

      const program = db
        .prepare(
          "SELECT program_type, stamps_required, points_reward_threshold FROM loyalty_programs WHERE id = ? AND business_id = ?"
        )
        .get(reward.program_id, businessId) as {
        program_type: string;
        stamps_required: number;
        points_reward_threshold: number;
      };

      const isStamps = program.program_type === "stamps";
      if (isStamps && card.stamp_balance < program.stamps_required) {
        db.exec("ROLLBACK;");
        return NextResponse.json(
          { error: "Insufficient stamps for redemption" },
          { status: 400 }
        );
      }
      if (!isStamps && card.points_balance < program.points_reward_threshold) {
        db.exec("ROLLBACK;");
        return NextResponse.json(
          { error: "Insufficient points for redemption" },
          { status: 400 }
        );
      }

      const stampsDelta = isStamps ? -program.stamps_required : 0;
      const pointsDelta = isStamps ? 0 : -program.points_reward_threshold;
      const newStamps = card.stamp_balance + stampsDelta;
      const newPoints = card.points_balance + pointsDelta;

      db.prepare(
        "UPDATE customer_cards SET stamp_balance = ?, points_balance = ? WHERE id = ?"
      ).run(newStamps, newPoints, card.id);

      db.prepare(
        "UPDATE rewards SET status = 'redeemed', redeemed_at = datetime('now') WHERE id = ?"
      ).run(reward.id);

      const txId = newUuid();
      db.prepare(
        `INSERT INTO loyalty_transactions (id, business_id, customer_card_id, staff_user_id, transaction_type, stamps_delta, points_delta, idempotency_key, note)
         VALUES (?, ?, ?, ?, 'reward_redeem', ?, ?, ?, ?)`
      ).run(
        txId,
        businessId,
        card.id,
        auth.membership.userId,
        stampsDelta,
        pointsDelta,
        scopedKey,
        `Redeemed: ${reward.title}`
      );

      const redemptionId = newUuid();
      db.prepare(
        "INSERT INTO redemptions (id, business_id, reward_id, customer_card_id, staff_user_id, transaction_id) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(
        redemptionId,
        businessId,
        reward.id,
        card.id,
        auth.membership.userId,
        txId
      );

      db.prepare(
        "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, 'reward.redeemed', 'redemption', ?, ?)"
      ).run(
        newUuid(),
        businessId,
        auth.membership.userId,
        redemptionId,
        JSON.stringify({ reward_id: reward.id, customer_card_id: card.id })
      );

      db.exec("COMMIT;");
      return NextResponse.json(
        {
          ok: true,
          duplicate: false,
          redemptionId,
          stampBalance: newStamps,
          pointsBalance: newPoints,
        },
        { status: 201 }
      );
    } catch (err) {
      db.exec("ROLLBACK;");
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to redeem reward" },
        { status: 400 }
      );
    }
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("redeem_customer_reward", {
    p_business_id: businessId,
    p_reward_id: rewardId,
    p_staff_user_id: auth.membership.userId,
    p_idempotency_key: scopedKey,
  });

  if (error || !data || !Array.isArray(data) || data.length === 0) {
    return NextResponse.json(
      { error: error?.message || "Failed to redeem reward" },
      { status: 400 }
    );
  }

  const row = data[0] as {
    redemption_id: string;
    duplicate: boolean;
    stamp_balance: number;
    points_balance: number;
  };

  if (!row.duplicate && isGoogleWalletConfigured()) {
    const { data: rw } = await admin
      .from("rewards")
      .select("customer_card_id")
      .eq("id", rewardId)
      .eq("business_id", businessId)
      .maybeSingle();

    if (rw?.customer_card_id) {
      const { data: gPass } = await admin
        .from("wallet_passes")
        .select("id")
        .eq("customer_card_id", rw.customer_card_id)
        .eq("business_id", businessId)
        .eq("platform", "google")
        .maybeSingle();

      if (gPass) {
        const syncRes = await syncGoogleWalletObject({
          cardId: rw.customer_card_id,
          balance: row.stamp_balance || row.points_balance,
        });
        if (!syncRes.ok) {
          logEvent("warn", "google_wallet.redeem_sync_failed", {
            businessId,
            error: syncRes.error,
          });
          await admin.from("background_jobs").insert({
            business_id: businessId,
            job_type: "google_wallet_sync",
            payload: {
              customerCardId: rw.customer_card_id,
              balance: row.stamp_balance || row.points_balance,
            },
            status: "queued",
            last_error: syncRes.error,
          });
        }
      }
    }
  }

  return NextResponse.json(
    {
      ok: true,
      duplicate: row.duplicate,
      redemptionId: row.redemption_id,
      stampBalance: row.stamp_balance,
      pointsBalance: row.points_balance,
    },
    { status: row.duplicate ? 200 : 201, headers: NO_STORE }
  );
}
