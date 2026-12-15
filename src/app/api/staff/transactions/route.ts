import { NextRequest, NextResponse } from "next/server";
import { issueLoyaltySchema } from "@/domains/transactions/schema";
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

  const parsed = issueLoyaltySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid transaction payload" },
      { status: 400 }
    );
  }

  const { businessId, customerCardId, amount, idempotencyKey, note } = parsed.data;
  const auth = await requireBusinessMembership(businessId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  // Scope the client key to this card + operation. The DB unique index is
  // (business_id, idempotency_key); without scoping, the same key reused on a
  // different card silently suppressed a legitimate stamp.
  const scopedKey = scopedIdempotencyKey("stamp", customerCardId, idempotencyKey);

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
        const cardBal = db
          .prepare(
            "SELECT stamp_balance, points_balance FROM customer_cards WHERE id = ? AND business_id = ?"
          )
          .get(customerCardId, businessId) as
          | { stamp_balance: number; points_balance: number }
          | undefined;
        db.exec("COMMIT;");
        return NextResponse.json(
          {
            ok: true,
            duplicate: true,
            transactionId: existingTx.id,
            stampBalance: cardBal?.stamp_balance ?? 0,
            pointsBalance: cardBal?.points_balance ?? 0,
            message: "Duplicate transaction ignored (idempotent).",
          },
          { status: 200 }
        );
      }

      const card = db
        .prepare(
          "SELECT id, program_id, stamp_balance, points_balance FROM customer_cards WHERE id = ? AND business_id = ? AND status = 'active'"
        )
        .get(customerCardId, businessId) as
        | {
            id: string;
            program_id: string;
            stamp_balance: number;
            points_balance: number;
          }
        | undefined;

      if (!card) {
        db.exec("ROLLBACK;");
        return NextResponse.json(
          { error: "Active customer card not found for business" },
          { status: 404 }
        );
      }

      const program = db
        .prepare(
          "SELECT id, program_type, stamps_required, points_per_visit, points_reward_threshold, reward_title FROM loyalty_programs WHERE id = ? AND business_id = ?"
        )
        .get(card.program_id, businessId) as {
        id: string;
        program_type: string;
        stamps_required: number;
        points_per_visit: number;
        points_reward_threshold: number;
        reward_title: string;
      };

      const isStamps = program.program_type === "stamps";
      const stampsDelta = isStamps ? amount : 0;
      const pointsDelta = isStamps ? 0 : amount * program.points_per_visit;
      const newStamps = card.stamp_balance + stampsDelta;
      const newPoints = card.points_balance + pointsDelta;
      const txType = isStamps ? "stamp_add" : "points_add";

      db.prepare(
        `UPDATE customer_cards
         SET stamp_balance = ?, points_balance = ?,
             lifetime_stamps = lifetime_stamps + ?,
             lifetime_points = lifetime_points + ?
         WHERE id = ? AND business_id = ?`
      ).run(newStamps, newPoints, stampsDelta, pointsDelta, card.id, businessId);

      const txId = newUuid();
      db.prepare(
        `INSERT INTO loyalty_transactions (id, business_id, customer_card_id, staff_user_id, transaction_type, stamps_delta, points_delta, idempotency_key, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        txId,
        businessId,
        card.id,
        auth.membership.userId,
        txType,
        stampsDelta,
        pointsDelta,
        scopedKey,
        note ?? null
      );

      let unlockedRewardId: string | null = null;
      const reachedThreshold = isStamps
        ? newStamps >= program.stamps_required
        : newPoints >= program.points_reward_threshold;

      if (reachedThreshold) {
        const existingReward = db
          .prepare(
            "SELECT id FROM rewards WHERE customer_card_id = ? AND business_id = ? AND status = 'unlocked' LIMIT 1"
          )
          .get(card.id, businessId) as { id: string } | undefined;

        if (!existingReward) {
          unlockedRewardId = newUuid();
          db.prepare(
            "INSERT INTO rewards (id, business_id, customer_card_id, program_id, title, status) VALUES (?, ?, ?, ?, ?, 'unlocked')"
          ).run(unlockedRewardId, businessId, card.id, program.id, program.reward_title);
        }
      } else if (isStamps) {
        const tplRow = db
          .prepare(
            "SELECT config FROM card_templates WHERE business_id = ? AND is_active = 1 LIMIT 1"
          )
          .get(businessId) as { config: string } | undefined;
        let halfwayTitle = "";
        if (tplRow) {
          try {
            const parsedCfg = JSON.parse(tplRow.config) as { halfwayRewardTitle?: string };
            halfwayTitle = parsedCfg.halfwayRewardTitle?.trim() || "";
          } catch {}
        }
        const halfwayThreshold = Math.ceil(program.stamps_required / 2);
        if (halfwayTitle && newStamps >= halfwayThreshold) {
          const existingHalfway = db
            .prepare(
              "SELECT id FROM rewards WHERE customer_card_id = ? AND business_id = ? AND title = ? AND status = 'unlocked' LIMIT 1"
            )
            .get(card.id, businessId, halfwayTitle) as { id: string } | undefined;
          if (!existingHalfway) {
            const halfwayId = newUuid();
            db.prepare(
              "INSERT INTO rewards (id, business_id, customer_card_id, program_id, title, status) VALUES (?, ?, ?, ?, ?, 'unlocked')"
            ).run(halfwayId, businessId, card.id, program.id, halfwayTitle);
            unlockedRewardId = halfwayId;
          }
        }
      }

      db.prepare(
        "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, 'loyalty.transaction_issued', 'customer_card', ?, ?)"
      ).run(
        newUuid(),
        businessId,
        auth.membership.userId,
        card.id,
        JSON.stringify({ transaction_id: txId, stamps_delta: stampsDelta, points_delta: pointsDelta })
      );

      db.exec("COMMIT;");
      return NextResponse.json(
        {
          ok: true,
          duplicate: false,
          transactionId: txId,
          stampBalance: newStamps,
          pointsBalance: newPoints,
          unlockedRewardId,
        },
        { status: 201 }
      );
    } catch (err) {
      db.exec("ROLLBACK;");
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to issue loyalty transaction" },
        { status: 400 }
      );
    }
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("issue_loyalty_transaction", {
    p_business_id: businessId,
    p_customer_card_id: customerCardId,
    p_staff_user_id: auth.membership.userId,
    p_idempotency_key: scopedKey,
    p_amount: amount,
    p_note: note ?? null,
  });

  if (error || !data || !Array.isArray(data) || data.length === 0) {
    return NextResponse.json(
      { error: error?.message || "Failed to issue loyalty transaction" },
      { status: 400 }
    );
  }

  const row = data[0] as {
    transaction_id: string;
    duplicate: boolean;
    stamp_balance: number;
    points_balance: number;
    unlocked_reward_id: string | null;
  };

  if (row.duplicate) {
    return NextResponse.json(
      {
        ok: true,
        duplicate: true,
        transactionId: row.transaction_id,
        stampBalance: row.stamp_balance,
        pointsBalance: row.points_balance,
        message: "Duplicate transaction ignored (idempotent).",
      },
      { status: 200, headers: NO_STORE }
    );
  }

  let unlockedRewardId = row.unlocked_reward_id;
  if (!unlockedRewardId && row.stamp_balance > 0) {
    const { data: tplData } = await admin
      .from("card_templates")
      .select("config")
      .eq("business_id", businessId)
      .eq("is_active", true)
      .maybeSingle();
    const halfwayTitle =
      (tplData?.config as { halfwayRewardTitle?: string } | null)?.halfwayRewardTitle?.trim() || "";
    const { data: progData } = await admin
      .from("loyalty_programs")
      .select("id, stamps_required")
      .eq("business_id", businessId)
      .eq("is_active", true)
      .maybeSingle();
    if (
      halfwayTitle &&
      progData &&
      row.stamp_balance >= Math.ceil(progData.stamps_required / 2) &&
      row.stamp_balance < progData.stamps_required
    ) {
      const { data: existingHalfway } = await admin
        .from("rewards")
        .select("id")
        .eq("customer_card_id", customerCardId)
        .eq("business_id", businessId)
        .eq("title", halfwayTitle)
        .eq("status", "unlocked")
        .maybeSingle();
      if (!existingHalfway) {
        const { data: insertedHalfway } = await admin
          .from("rewards")
          .insert({
            business_id: businessId,
            customer_card_id: customerCardId,
            program_id: progData.id,
            title: halfwayTitle,
            status: "unlocked",
          })
          .select("id")
          .single();
        if (insertedHalfway?.id) {
          unlockedRewardId = insertedHalfway.id;
        }
      }
    }
  }

  let walletSynced = false;
  if (isGoogleWalletConfigured()) {
    const { data: gPass } = await admin
      .from("wallet_passes")
      .select("id")
      .eq("customer_card_id", customerCardId)
      .eq("business_id", businessId)
      .eq("platform", "google")
      .maybeSingle();

    if (gPass) {
      const syncRes = await syncGoogleWalletObject({
        cardId: customerCardId,
        balance: row.stamp_balance || row.points_balance,
      });
      walletSynced = syncRes.ok;
      if (!syncRes.ok) {
        logEvent("warn", "google_wallet.sync_failed", {
          businessId,
          customerCardId,
          error: syncRes.error,
        });
        await admin.from("background_jobs").insert({
          business_id: businessId,
          job_type: "google_wallet_sync",
          payload: { customerCardId, balance: row.stamp_balance || row.points_balance },
          status: "queued",
          last_error: syncRes.error,
        });
      }
    }
  }

  return NextResponse.json(
    {
      ok: true,
      duplicate: false,
      transactionId: row.transaction_id,
      stampBalance: row.stamp_balance,
      pointsBalance: row.points_balance,
      unlockedRewardId,
      walletSynced,
    },
    { status: 201, headers: NO_STORE }
  );
}
