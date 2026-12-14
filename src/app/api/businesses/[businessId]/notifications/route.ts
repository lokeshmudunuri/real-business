import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";

const notificationSchema = z.object({
  customerId: z.string().uuid(),
  channel: z.enum(["email", "sms", "whatsapp"]),
  subject: z.string().trim().min(2).max(120),
  dedupeKey: z.string().trim().min(4).max(120),
});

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

  const { customerId, channel, subject, dedupeKey } = parsed.data;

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
        "SELECT id, marketing_consent, unsubscribed_at FROM customers WHERE id = ? AND business_id = ?"
      )
      .get(customerId, businessId) as
      | { id: string; marketing_consent: number; unsubscribed_at: string | null }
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

    const status =
      cust.unsubscribed_at || !cust.marketing_consent ? "skipped_unsubscribed" : "queued";
    db.prepare(
      "INSERT INTO notification_logs (id, business_id, customer_id, channel, dedupe_key, subject, status) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(newUuid(), businessId, customerId, channel, dedupeKey, subject, status);

    return NextResponse.json({ ok: true, duplicate: false, status }, { status: 201 });
  }

  const admin = createSupabaseAdminClient();
  const { data: cust } = await admin
    .from("customers")
    .select("id, marketing_consent, unsubscribed_at")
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

  const status =
    cust.unsubscribed_at || !cust.marketing_consent ? "skipped_unsubscribed" : "queued";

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
