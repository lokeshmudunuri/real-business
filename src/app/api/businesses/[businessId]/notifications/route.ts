import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  getAppUrl,
  getResendConfig,
  isResendConfigured,
  isSupabaseConfigured,
} from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";
import { logEvent } from "@/lib/logger";

const notificationSchema = z.object({
  customerId: z.string().uuid(),
  channel: z.enum(["email", "sms", "whatsapp"]),
  subject: z.string().trim().min(2).max(120),
  message: z.string().trim().max(1000).optional(),
  dedupeKey: z.string().trim().min(4).max(120),
});

async function sendResendEmail(params: {
  to: string;
  subject: string;
  message: string;
  unsubscribeToken?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const { apiKey, fromEmail } = getResendConfig();
  const appUrl = getAppUrl();
  const unsubLine = params.unsubscribeToken
    ? `\n\nUnsubscribe: ${appUrl}/api/unsubscribe?token=${encodeURIComponent(params.unsubscribeToken)}`
    : "";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.to],
        subject: params.subject,
        text: `${params.message}${unsubLine}`,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { ok: false, error: `Resend HTTP ${res.status}: ${body.slice(0, 120)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Resend request failed" };
  }
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  const auth = await requireBusinessMembership(businessId, ["owner", "manager"]);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const noStore = { "Cache-Control": "no-store, no-cache, must-revalidate" };
  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const logs = db
      .prepare(
        `SELECT nl.id, nl.customer_id, nl.channel, nl.subject, nl.status, nl.created_at,
                c.full_name, c.email
         FROM notification_logs nl
         JOIN customers c ON c.id = nl.customer_id
         WHERE nl.business_id = ?
         ORDER BY nl.created_at DESC LIMIT 20`
      )
      .all(businessId);
    return NextResponse.json(
      { ok: true, resendConfigured: isResendConfigured(), logs },
      { headers: noStore }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: logs } = await admin
    .from("notification_logs")
    .select("id, customer_id, channel, subject, status, created_at, customers(full_name, email)")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(20);

  return NextResponse.json(
    { ok: true, resendConfigured: isResendConfigured(), logs: logs ?? [] },
    { headers: noStore }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  const auth = await requireBusinessMembership(businessId, ["owner", "manager"]);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rl = await checkRateLimit(`notify:${businessId}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Notification rate limit exceeded" }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = notificationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid notification payload" },
      { status: 400 }
    );
  }

  const { customerId, channel, subject, message, dedupeKey } = parsed.data;

  if (channel === "sms" || channel === "whatsapp") {
    return NextResponse.json(
      {
        error: `${channel.toUpperCase()} provider credentials are not configured. Only email queue logging is active.`,
      },
      { status: 501 }
    );
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const cust = db
      .prepare(
        "SELECT id, email, marketing_consent, unsubscribed_at, unsubscribe_token FROM customers WHERE id = ? AND business_id = ?"
      )
      .get(customerId, businessId) as
      | {
          id: string;
          email: string | null;
          marketing_consent: number;
          unsubscribed_at: string | null;
          unsubscribe_token: string | null;
        }
      | undefined;

    if (!cust) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }

    const existing = db
      .prepare(
        "SELECT id, status FROM notification_logs WHERE business_id = ? AND dedupe_key = ? LIMIT 1"
      )
      .get(businessId, dedupeKey) as { id: string; status: string } | undefined;

    if (existing) {
      return NextResponse.json({ ok: true, duplicate: true, status: existing.status });
    }

    let status =
      cust.unsubscribed_at || !cust.marketing_consent ? "skipped_unsubscribed" : "queued";
    if (status === "queued" && isResendConfigured() && cust.email) {
      const sent = await sendResendEmail({
        to: cust.email,
        subject,
        message: message || subject,
        unsubscribeToken: cust.unsubscribe_token,
      });
      status = sent.ok ? "sent" : "failed";
      if (!sent.ok) {
        logEvent("warn", "notifications.resend_failed", { businessId, error: sent.error });
      }
    }
    db.prepare(
      "INSERT INTO notification_logs (id, business_id, customer_id, channel, dedupe_key, subject, status) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(newUuid(), businessId, customerId, channel, dedupeKey, subject, status);

    return NextResponse.json({ ok: true, duplicate: false, status }, { status: 201 });
  }

  const admin = createSupabaseAdminClient();
  const { data: cust } = await admin
    .from("customers")
    .select("id, email, marketing_consent, unsubscribed_at, unsubscribe_token")
    .eq("id", customerId)
    .eq("business_id", businessId)
    .maybeSingle();

  if (!cust) {
    return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  }

  const { data: existing } = await admin
    .from("notification_logs")
    .select("id, status")
    .eq("business_id", businessId)
    .eq("dedupe_key", dedupeKey)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ ok: true, duplicate: true, status: existing.status });
  }

  let status =
    cust.unsubscribed_at || !cust.marketing_consent ? "skipped_unsubscribed" : "queued";

  if (status === "queued" && isResendConfigured() && cust.email) {
    const sent = await sendResendEmail({
      to: cust.email,
      subject,
      message: message || subject,
      unsubscribeToken: cust.unsubscribe_token,
    });
    status = sent.ok ? "sent" : "failed";
    if (!sent.ok) {
      logEvent("warn", "notifications.resend_failed", { businessId, error: sent.error });
    }
  }

  await admin.from("notification_logs").insert({
    business_id: businessId,
    customer_id: customerId,
    channel,
    dedupe_key: dedupeKey,
    subject,
    status,
  });

  return NextResponse.json({ ok: true, duplicate: false, status }, { status: 201 });
}
