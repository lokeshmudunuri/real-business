import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import QRCode from "qrcode";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { getAppUrl, isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";
import { logEvent } from "@/lib/logger";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate" };

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  const auth = await requireBusinessMembership(businessId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  }

  let activeCode = "";
  let revokedCount = 0;

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    let row = db
      .prepare(
        "SELECT public_code FROM business_qr_codes WHERE business_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1"
      )
      .get(businessId) as { public_code: string } | undefined;

    if (!row) {
      const code = randomBytes(12).toString("base64url");
      db.prepare(
        "INSERT INTO business_qr_codes (id, business_id, public_code, status, created_by) VALUES (?, ?, ?, 'active', ?)"
      ).run(newUuid(), businessId, code, auth.membership.userId);
      row = { public_code: code };
    }
    activeCode = row.public_code;
    const rev = db
      .prepare(
        "SELECT COUNT(*) as c FROM business_qr_codes WHERE business_id = ? AND status = 'revoked'"
      )
      .get(businessId) as { c: number };
    revokedCount = rev.c;
  } else {
    const admin = createSupabaseAdminClient();
    const { data: existing } = await admin
      .from("business_qr_codes")
      .select("public_code")
      .eq("business_id", businessId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing?.public_code) {
      activeCode = existing.public_code;
    } else {
      const code = randomBytes(12).toString("base64url");
      await admin.from("business_qr_codes").insert({
        business_id: businessId,
        public_code: code,
        status: "active",
        created_by: auth.membership.userId,
      });
      activeCode = code;
    }

    const { count } = await admin
      .from("business_qr_codes")
      .select("*", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("status", "revoked");
    revokedCount = count ?? 0;
  }

  const origin = req.nextUrl.origin || getAppUrl();
  const hubUrl = `${origin}/b/${encodeURIComponent(activeCode)}`;
  const qrDataUrl = await QRCode.toDataURL(hubUrl, {
    width: 360,
    margin: 2,
    errorCorrectionLevel: "M",
  });

  return NextResponse.json(
    {
      publicCode: activeCode,
      hubUrl,
      qrDataUrl,
      revokedCount,
    },
    { headers: NO_STORE }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  const auth = await requireBusinessMembership(businessId, ["owner", "manager"]);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  }

  const newCode = randomBytes(12).toString("base64url");

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    db.exec("BEGIN IMMEDIATE;");
    try {
      db.prepare(
        "UPDATE business_qr_codes SET status = 'revoked', revoked_at = datetime('now') WHERE business_id = ? AND status = 'active'"
      ).run(businessId);
      db.prepare(
        "INSERT INTO business_qr_codes (id, business_id, public_code, status, created_by) VALUES (?, ?, ?, 'active', ?)"
      ).run(newUuid(), businessId, newCode, auth.membership.userId);
      db.prepare(
        "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, 'business_qr.regenerated', 'business', ?, ?)"
      ).run(
        newUuid(),
        businessId,
        auth.membership.userId,
        businessId,
        JSON.stringify({ publicCode: newCode })
      );
      db.exec("COMMIT;");
    } catch (err) {
      db.exec("ROLLBACK;");
      logEvent("error", "qr_hub.regenerate_failed", {
        message: err instanceof Error ? err.message : "Unknown",
      });
      return NextResponse.json({ error: "Failed to regenerate QR" }, { status: 500 });
    }
  } else {
    const admin = createSupabaseAdminClient();
    await admin
      .from("business_qr_codes")
      .update({ status: "revoked", revoked_at: new Date().toISOString() })
      .eq("business_id", businessId)
      .eq("status", "active");

    const { error } = await admin.from("business_qr_codes").insert({
      business_id: businessId,
      public_code: newCode,
      status: "active",
      created_by: auth.membership.userId,
    });

    if (error) {
      logEvent("error", "qr_hub.supabase_regenerate_failed", {
        code: error.code,
        message: error.message,
      });
      return NextResponse.json({ error: "Failed to regenerate QR" }, { status: 500 });
    }

    await admin.from("audit_logs").insert({
      business_id: businessId,
      actor_user_id: auth.membership.userId,
      action: "business_qr.regenerated",
      target_type: "business",
      target_id: businessId,
      metadata: { publicCode: newCode },
    });
  }

  const origin = req.nextUrl.origin || getAppUrl();
  const hubUrl = `${origin}/b/${encodeURIComponent(newCode)}`;
  const qrDataUrl = await QRCode.toDataURL(hubUrl, {
    width: 360,
    margin: 2,
    errorCorrectionLevel: "M",
  });

  return NextResponse.json(
    {
      ok: true,
      publicCode: newCode,
      hubUrl,
      qrDataUrl,
    },
    { status: 201, headers: NO_STORE }
  );
}
