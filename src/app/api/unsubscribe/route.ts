import { NextRequest, NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb } from "@/lib/db/local-sqlite";

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token")?.trim();
  if (!token || token.length < 16) {
    return NextResponse.json({ error: "Invalid unsubscribe token" }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const res = db
      .prepare(
        "UPDATE customers SET marketing_consent = 0, unsubscribed_at = datetime('now') WHERE unsubscribe_token = ?"
      )
      .run(token);
    if (res.changes === 0) {
      return NextResponse.json({ error: "Subscription record not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, unsubscribed: true });
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("customers")
    .update({
      marketing_consent: false,
      unsubscribed_at: new Date().toISOString(),
    })
    .eq("unsubscribe_token", token)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Subscription record not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, unsubscribed: true });
}
