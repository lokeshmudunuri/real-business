import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { customerEnrollmentSchema } from "@/domains/customers/schema";
import { verifySignedQrToken } from "@/lib/security/qr-token";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";

function generateCardCode(): string {
  return `FV-${randomBytes(4).toString("hex").toUpperCase()}`;
}

function generatePublicToken(): string {
  return randomBytes(24).toString("base64url");
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rl = checkRateLimit(`enroll:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many enrollment attempts. Please try again in a minute." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = customerEnrollmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid enrollment details" },
      { status: 400 }
    );
  }

  const verified = verifySignedQrToken(parsed.data.token);
  if (!verified.valid || verified.payload.kind !== "enroll") {
    return NextResponse.json(
      { error: "Invalid or expired enrollment QR code." },
      { status: 403 }
    );
  }

  const { businessId, programId } = verified.payload;

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const program = db
      .prepare(
        "SELECT id, program_type, points_per_visit, welcome_stamp FROM loyalty_programs WHERE id = ? AND business_id = ? AND is_active = 1"
      )
      .get(programId, businessId) as
      | {
          id: string;
          program_type: string;
          points_per_visit: number;
          welcome_stamp: number;
        }
      | undefined;

    if (!program) {
      return NextResponse.json(
        { error: "Active loyalty program not found for business" },
        { status: 404 }
      );
    }

    const emailNorm = parsed.data.email?.trim().toLowerCase() || null;
    const phoneNorm = parsed.data.phone?.trim() || null;

    db.exec("BEGIN IMMEDIATE;");
    try {
      let customerId: string | undefined;
      if (emailNorm) {
        const c = db
          .prepare("SELECT id FROM customers WHERE business_id = ? AND lower(email) = ?")
          .get(businessId, emailNorm) as { id: string } | undefined;
        customerId = c?.id;
      }
      if (!customerId && phoneNorm) {
        const c = db
          .prepare("SELECT id FROM customers WHERE business_id = ? AND phone = ?")
          .get(businessId, phoneNorm) as { id: string } | undefined;
        customerId = c?.id;
      }
      if (!customerId) {
        customerId = newUuid();
        const unsubToken = randomBytes(16).toString("hex");
        db.prepare(
          "INSERT INTO customers (id, business_id, full_name, email, phone, marketing_consent, consent_updated_at, unsubscribe_token) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?)"
        ).run(
          customerId,
          businessId,
          parsed.data.fullName.trim(),
          emailNorm,
          phoneNorm,
          parsed.data.marketingConsent ? 1 : 0,
          unsubToken
        );
      }

      const existingCard = db
        .prepare(
          "SELECT id, card_code, public_token, stamp_balance, points_balance FROM customer_cards WHERE business_id = ? AND customer_id = ? AND program_id = ?"
        )
        .get(businessId, customerId, programId) as
        | {
            id: string;
            card_code: string;
            public_token: string;
            stamp_balance: number;
            points_balance: number;
          }
        | undefined;

      if (existingCard) {
        db.exec("COMMIT;");
        return NextResponse.json(
          {
            ok: true,
            cardUrl: `/c/${existingCard.public_token}`,
            publicToken: existingCard.public_token,
            cardCode: existingCard.card_code,
            stampBalance: existingCard.stamp_balance,
            pointsBalance: existingCard.points_balance,
            isNewCard: false,
          },
          { status: 200 }
        );
      }

      const cardId = newUuid();
      const cardCode = generateCardCode();
      const publicToken = generatePublicToken();
      const hasWelcome = program.welcome_stamp === 1;
      const stampBalance =
        hasWelcome && program.program_type === "stamps" ? 1 : 0;
      const pointsBalance =
        hasWelcome && program.program_type === "points"
          ? program.points_per_visit
          : 0;

      db.prepare(
        `INSERT INTO customer_cards (id, business_id, customer_id, program_id, card_code, public_token, stamp_balance, points_balance, lifetime_stamps, lifetime_points)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        cardId,
        businessId,
        customerId,
        programId,
        cardCode,
        publicToken,
        stampBalance,
        pointsBalance,
        stampBalance,
        pointsBalance
      );

      if (hasWelcome) {
        db.prepare(
          `INSERT INTO loyalty_transactions (id, business_id, customer_card_id, staff_user_id, transaction_type, stamps_delta, points_delta, idempotency_key, note)
           VALUES (?, ?, ?, NULL, 'welcome_stamp', ?, ?, ?, 'Welcome bonus on enrollment')`
        ).run(
          newUuid(),
          businessId,
          cardId,
          stampBalance,
          pointsBalance,
          `welcome:${cardId}`
        );
      }

      db.prepare(
        "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, NULL, 'customer.enrolled', 'customer_card', ?, ?)"
      ).run(newUuid(), businessId, cardId, JSON.stringify({ welcome_stamp: hasWelcome }));

      db.exec("COMMIT;");
      return NextResponse.json(
        {
          ok: true,
          cardUrl: `/c/${publicToken}`,
          publicToken,
          cardCode,
          stampBalance,
          pointsBalance,
          isNewCard: true,
        },
        { status: 201 }
      );
    } catch (err) {
      db.exec("ROLLBACK;");
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not enroll customer" },
        { status: 400 }
      );
    }
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("enroll_customer_with_card", {
    p_business_id: businessId,
    p_program_id: programId,
    p_full_name: parsed.data.fullName,
    p_email: parsed.data.email || null,
    p_phone: parsed.data.phone || null,
    p_card_code: generateCardCode(),
    p_public_token: generatePublicToken(),
  });

  if (error || !data || !Array.isArray(data) || data.length === 0) {
    return NextResponse.json(
      { error: error?.message || "Could not enroll customer" },
      { status: 400 }
    );
  }

  const row = data[0] as {
    customer_id: string;
    customer_card_id: string;
    card_code: string;
    public_token: string;
    stamp_balance: number;
    points_balance: number;
    is_new_card: boolean;
  };

  if (parsed.data.marketingConsent) {
    await admin
      .from("customers")
      .update({
        marketing_consent: true,
        consent_updated_at: new Date().toISOString(),
      })
      .eq("id", row.customer_id)
      .eq("business_id", businessId);
  }

  return NextResponse.json(
    {
      ok: true,
      cardUrl: `/c/${row.public_token}`,
      publicToken: row.public_token,
      cardCode: row.card_code,
      stampBalance: row.stamp_balance,
      pointsBalance: row.points_balance,
      isNewCard: row.is_new_card,
    },
    { status: row.is_new_card ? 201 : 200 }
  );
}
