import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { customerEnrollmentSchema } from "@/domains/customers/schema";
import { verifySignedQrToken } from "@/lib/security/qr-token";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { verifyTurnstileIfConfigured } from "@/lib/security/captcha";
import { getClientIp } from "@/lib/security/client-ip";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";

function generateCardCode(): string {
  // 64 bits of entropy. The previous 32-bit code had a realistic birthday
  // collision around ~65k cards, which would fail a customer's enrollment.
  return `FV-${randomBytes(8).toString("hex").toUpperCase()}`;
}

function generatePublicToken(): string {
  return randomBytes(24).toString("base64url");
}

function envInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const perIpLimit = envInt("ENROLL_RATE_LIMIT_PER_MINUTE", 60);
  const rl = await checkRateLimit(`enroll:${ip}`, perIpLimit, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many enrollment attempts from this connection. Please try again in a minute." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const captcha = await verifyTurnstileIfConfigured(
    typeof body === "object" && body !== null
      ? (body as { turnstileToken?: string }).turnstileToken
      : undefined,
    ip
  );
  if (!captcha.ok) {
    return NextResponse.json({ error: captcha.error }, { status: 403 });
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
        `SELECT lp.id, lp.program_type, lp.points_per_visit, lp.welcome_stamp
         FROM loyalty_programs lp
         JOIN businesses b ON b.id = lp.business_id
         WHERE lp.id = ? AND lp.business_id = ? AND lp.is_active = 1
           AND b.status <> 'suspended'`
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

    // A concurrent enrollment for the same customer can hit the unique
    // indexes while the other transaction commits. Retry so both customers
    // receive the same card instead of a 400.
    for (let attempt = 0; attempt < 3; attempt++) {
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
          // Re-enrollment refreshes the customer's details instead of
          // silently keeping stale ones. Guard the phone update so a number
          // already owned by another customer cannot break the enrollment.
          db.prepare(
            "UPDATE customers SET full_name = ? WHERE id = ? AND business_id = ?"
          ).run(parsed.data.fullName.trim(), customerId, businessId);
          if (emailNorm) {
            db.prepare(
              `UPDATE customers SET email = ?
               WHERE id = ? AND business_id = ? AND (email IS NULL OR lower(email) = ?)`
            ).run(emailNorm, customerId, businessId, emailNorm);
          }
          if (phoneNorm) {
            db.prepare(
              `UPDATE customers SET phone = ?
               WHERE id = ? AND business_id = ?
                 AND NOT EXISTS (
                   SELECT 1 FROM customers
                   WHERE business_id = ? AND phone = ? AND id <> ?
                 )`
            ).run(phoneNorm, customerId, businessId, businessId, phoneNorm, customerId);
          }
          // A fresh opt-in must clear a previous unsubscribe, otherwise the
          // notification pipeline keeps suppressing the customer.
          if (parsed.data.marketingConsent) {
            db.prepare(
              "UPDATE customers SET marketing_consent = 1, consent_updated_at = datetime('now'), unsubscribed_at = NULL WHERE id = ?"
            ).run(customerId);
          }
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
        try {
          db.exec("ROLLBACK;");
        } catch {
          // Transaction was already rolled back by SQLite.
        }

        const message = err instanceof Error ? err.message : String(err);
        const retryable = /UNIQUE constraint failed|database is locked|SQLITE_BUSY/i.test(
          message
        );
        if (retryable && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 25 + attempt * 50));
          continue;
        }

        console.error("[enroll] local enrollment failed:", message);
        return NextResponse.json(
          { error: "Could not enroll customer. Please try again." },
          { status: 500 }
        );
      }
    }

    return NextResponse.json(
      { error: "Could not enroll customer. Please try again." },
      { status: 503, headers: { "Retry-After": "2" } }
    );
  }

  const admin = createSupabaseAdminClient();

  // Check business status in the app as well as in the RPC. The installed
  // enroll_customer_with_card (202612120002) does not verify business status,
  // so without this a suspended business keeps accepting enrollments.
  const { data: businessRow, error: businessError } = await admin
    .from("businesses")
    .select("status")
    .eq("id", businessId)
    .maybeSingle();

  if (businessError) {
    console.error("[enroll] business lookup failed:", businessError.message);
    return NextResponse.json(
      { error: "Could not enroll customer. Please try again." },
      { status: 500 }
    );
  }

  if (!businessRow || businessRow.status === "suspended") {
    return NextResponse.json(
      { error: "This loyalty programme is no longer accepting enrollments." },
      { status: 410 }
    );
  }

  let rpcResult = await admin.rpc("enroll_customer_with_card", {
    p_business_id: businessId,
    p_program_id: programId,
    p_full_name: parsed.data.fullName,
    p_email: parsed.data.email || null,
    p_phone: parsed.data.phone || null,
    p_card_code: generateCardCode(),
    p_public_token: generatePublicToken(),
  });

  // A random card-code/public-token collision is unlikely but possible. Retry
  // once with fresh values instead of failing the customer's enrollment.
  if (rpcResult.error?.code === "23505") {
    await new Promise((resolve) => setTimeout(resolve, 40));
    rpcResult = await admin.rpc("enroll_customer_with_card", {
      p_business_id: businessId,
      p_program_id: programId,
      p_full_name: parsed.data.fullName,
      p_email: parsed.data.email || null,
      p_phone: parsed.data.phone || null,
      p_card_code: generateCardCode(),
      p_public_token: generatePublicToken(),
    });
  }

  const { data, error } = rpcResult;

  if (error || !data || !Array.isArray(data) || data.length === 0) {
    // The RPC raises this for both a missing program and a suspended business;
    // treat it as a client-visible unavailability instead of a 500.
    if (error?.message?.toLowerCase().includes("active loyalty program not found")) {
      return NextResponse.json(
        { error: "Loyalty programme unavailable" },
        { status: 404 }
      );
    }
    console.error("[enroll] Supabase RPC failed:", error?.message || "No rows returned");
    return NextResponse.json(
      { error: "Could not enroll customer. Please try again." },
      { status: 500 }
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
    // Clear any earlier unsubscribe on the fresh opt-in, and refresh contact
    // details that the installed RPC does not update for existing customers.
    const { error: consentError } = await admin
      .from("customers")
      .update({
        full_name: parsed.data.fullName.trim(),
        marketing_consent: true,
        consent_updated_at: new Date().toISOString(),
        unsubscribed_at: null,
        ...(parsed.data.phone ? { phone: parsed.data.phone } : {}),
        ...(parsed.data.email ? { email: parsed.data.email.toLowerCase() } : {}),
      })
      .eq("id", row.customer_id)
      .eq("business_id", businessId);

    if (consentError) {
      // Contact sync must not fail an otherwise successful enrollment; the
      // unique phone/email constraint can reject a conflicting detail.
      console.warn("[enroll] customer detail sync failed:", consentError.message);
    }
  } else {
    const { error: detailError } = await admin
      .from("customers")
      .update({
        full_name: parsed.data.fullName.trim(),
        ...(parsed.data.phone ? { phone: parsed.data.phone } : {}),
      })
      .eq("id", row.customer_id)
      .eq("business_id", businessId);

    if (detailError) {
      console.warn("[enroll] customer detail sync failed:", detailError.message);
    }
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
