import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { landingAttributionSchema } from "@/domains/identity/schema";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`landing:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = landingAttributionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid attribution payload" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const hasTags = Boolean(
    d.utm_source || d.utm_medium || d.utm_campaign || d.utm_content || d.referral_code
  );
  const attributionKey = `attr_${randomUUID().replace(/-/g, "").slice(0, 24)}`;

  if (isSupabaseConfigured()) {
    const admin = createSupabaseAdminClient();
    await admin.from("attribution_events").insert({
      attribution_key: attributionKey,
      utm_source: d.utm_source ?? null,
      utm_medium: d.utm_medium ?? null,
      utm_campaign: d.utm_campaign ?? null,
      utm_content: d.utm_content ?? null,
      referral_code: d.referral_code ?? null,
      referrer: d.referrer ?? null,
    });
  } else {
    const db = getLocalDb();
    db.prepare(
      `INSERT INTO attribution_events (id, attribution_key, utm_source, utm_medium, utm_campaign, utm_content, referral_code, referrer)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newUuid(),
      attributionKey,
      d.utm_source ?? null,
      d.utm_medium ?? null,
      d.utm_campaign ?? null,
      d.utm_content ?? null,
      d.referral_code ?? null,
      d.referrer ?? null
    );
  }

  return NextResponse.json({
    key: attributionKey,
    tagged: hasTags,
  });
}
