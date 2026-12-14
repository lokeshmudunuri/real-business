import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";
import { logEvent } from "@/lib/logger";
import { getPublicOrigin } from "@/lib/http/public-origin";
import { ensureQrAsset } from "@/lib/qr/asset-store";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate" };
const REGENERATION_ATTEMPTS = 3;

function newPublicCode(): string {
  return randomBytes(12).toString("base64url");
}

interface ActiveQrCode {
  id: string;
  public_code: string;
}

async function getOrCreateSupabaseCode(
  businessId: string,
  userId: string
): Promise<ActiveQrCode> {
  const admin = createSupabaseAdminClient();

  const { data: existing } = await admin
    .from("business_qr_codes")
    .select("id, public_code")
    .eq("business_id", businessId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.public_code) return existing as ActiveQrCode;

  for (let attempt = 0; attempt < REGENERATION_ATTEMPTS; attempt++) {
    const code = newPublicCode();
    const { data: inserted, error } = await admin
      .from("business_qr_codes")
      .insert({
        business_id: businessId,
        public_code: code,
        status: "active",
        created_by: userId,
      })
      .select("id, public_code")
      .single();

    if (!error && inserted) return inserted as ActiveQrCode;

    // Another concurrent request created the active row first.
    if (error?.code === "23505") {
      const { data: winner } = await admin
        .from("business_qr_codes")
        .select("id, public_code")
        .eq("business_id", businessId)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (winner?.public_code) return winner as ActiveQrCode;
      continue;
    }

    throw new Error(error?.message || "Failed to create business QR code");
  }

  throw new Error("Failed to create business QR code");
}

async function regenerateSupabaseCode(
  businessId: string,
  userId: string
): Promise<ActiveQrCode> {
  const admin = createSupabaseAdminClient();

  // Preferred path: a single transaction created by
  // supabase/migrations/202612130001_qr_storage_and_scaling.sql.
  const { data: rpcRows, error: rpcError } = await admin.rpc(
    "regenerate_business_qr_code",
    {
      p_business_id: businessId,
      p_created_by: userId,
    }
  );

  if (!rpcError && Array.isArray(rpcRows) && rpcRows[0]?.public_code) {
    return rpcRows[0] as ActiveQrCode;
  }

  const rpcMissing =
    rpcError?.code === "PGRST202" ||
    rpcError?.code === "42883" ||
    rpcError?.message?.toLowerCase().includes("could not find the function");

  if (!rpcMissing) {
    throw new Error(rpcError?.message || "Failed to regenerate QR code");
  }

  logEvent("warn", "qr_hub.rpc_missing", {
    businessId,
    message: "Apply migration 202612130001 for atomic QR regeneration.",
  });

  // Legacy fallback for databases where the new migration has not run yet.
  // Insert-first avoids revoking every active code when the insert fails.
  const { data: oldCodes } = await admin
    .from("business_qr_codes")
    .select("id")
    .eq("business_id", businessId)
    .eq("status", "active");

  const oldIds = (oldCodes ?? []).map((row) => row.id);
  if (oldIds.length > 0) {
    await admin
      .from("business_qr_codes")
      .update({ status: "revoked", revoked_at: new Date().toISOString() })
      .in("id", oldIds);
  }

  const code = newPublicCode();
  const { data: inserted, error } = await admin
    .from("business_qr_codes")
    .insert({
      business_id: businessId,
      public_code: code,
      status: "active",
      created_by: userId,
    })
    .select("id, public_code")
    .single();

  if (!error && inserted) return inserted as ActiveQrCode;

  if (error?.code === "23505") {
    const { data: winner } = await admin
      .from("business_qr_codes")
      .select("id, public_code")
      .eq("business_id", businessId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (winner?.public_code) return winner as ActiveQrCode;
  }

  // Best effort rollback so a temporary failure does not leave no active QR.
  if (oldIds.length > 0) {
    await admin
      .from("business_qr_codes")
      .update({ status: "active", revoked_at: null })
      .in("id", oldIds)
      .then(() => undefined, () => undefined);
  }

  throw new Error(error?.message || "Failed to regenerate QR code");
}

async function buildQrResponse(
  req: NextRequest,
  businessId: string,
  code: ActiveQrCode,
  revokedCount: number,
  status: number
) {
  const origin = getPublicOrigin(req);
  const hubUrl = `${origin}/b/${encodeURIComponent(code.public_code)}`;
  const asset = await ensureQrAsset({
    businessId,
    kind: "hub",
    referenceId: code.id,
    targetUrl: hubUrl,
    reuseStoredTarget: (stored) => stored === hubUrl,
  });

  return NextResponse.json(
    {
      publicCode: code.public_code,
      hubUrl: asset.targetUrl,
      qrUrl: asset.publicUrl,
      qrDataUrl: asset.publicUrl,
      storage: asset.storagePath ? "stored" : "inline",
      revokedCount,
      ...(status === 201 ? { ok: true } : {}),
    },
    { status, headers: NO_STORE }
  );
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  const auth = await requireBusinessMembership(businessId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: NO_STORE });
  }

  let activeCode: ActiveQrCode;
  let revokedCount = 0;

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    let row = db
      .prepare(
        "SELECT id, public_code FROM business_qr_codes WHERE business_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1"
      )
      .get(businessId) as ActiveQrCode | undefined;

    if (!row) {
      const code = newPublicCode();
      const id = newUuid();
      db.prepare(
        "INSERT INTO business_qr_codes (id, business_id, public_code, status, created_by) VALUES (?, ?, ?, 'active', ?)"
      ).run(id, businessId, code, auth.membership.userId);
      row = { id, public_code: code };
    }
    activeCode = row;
    const rev = db
      .prepare(
        "SELECT COUNT(*) as c FROM business_qr_codes WHERE business_id = ? AND status = 'revoked'"
      )
      .get(businessId) as { c: number };
    revokedCount = rev.c;
  } else {
    activeCode = await getOrCreateSupabaseCode(businessId, auth.membership.userId);
    const admin = createSupabaseAdminClient();
    const { count } = await admin
      .from("business_qr_codes")
      .select("*", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("status", "revoked");
    revokedCount = count ?? 0;
  }

  return buildQrResponse(req, businessId, activeCode, revokedCount, 200);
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

  let newCode: ActiveQrCode;
  let revokedCount = 0;

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const id = newUuid();
    const code = newPublicCode();
    db.exec("BEGIN IMMEDIATE;");
    try {
      db.prepare(
        "UPDATE business_qr_codes SET status = 'revoked', revoked_at = datetime('now') WHERE business_id = ? AND status = 'active'"
      ).run(businessId);
      db.prepare(
        "INSERT INTO business_qr_codes (id, business_id, public_code, status, created_by) VALUES (?, ?, ?, 'active', ?)"
      ).run(id, businessId, code, auth.membership.userId);
      db.prepare(
        "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, 'business_qr.regenerated', 'business', ?, ?)"
      ).run(
        newUuid(),
        businessId,
        auth.membership.userId,
        businessId,
        JSON.stringify({ publicCode: code })
      );
      db.exec("COMMIT;");
    } catch (err) {
      db.exec("ROLLBACK;");
      logEvent("error", "qr_hub.regenerate_failed", {
        message: err instanceof Error ? err.message : "Unknown",
      });
      return NextResponse.json({ error: "Failed to regenerate QR" }, { status: 500 });
    }
    newCode = { id, public_code: code };
    const rev = db
      .prepare(
        "SELECT COUNT(*) as c FROM business_qr_codes WHERE business_id = ? AND status = 'revoked'"
      )
      .get(businessId) as { c: number };
    revokedCount = rev.c;
  } else {
    try {
      newCode = await regenerateSupabaseCode(businessId, auth.membership.userId);
    } catch (err) {
      logEvent("error", "qr_hub.supabase_regenerate_failed", {
        message: err instanceof Error ? err.message : "Unknown",
      });
      return NextResponse.json({ error: "Failed to regenerate QR" }, { status: 500 });
    }

    const admin = createSupabaseAdminClient();
    await admin.from("audit_logs").insert({
      business_id: businessId,
      actor_user_id: auth.membership.userId,
      action: "business_qr.regenerated",
      target_type: "business",
      target_id: businessId,
      metadata: { publicCode: newCode.public_code },
    });

    const { count } = await admin
      .from("business_qr_codes")
      .select("*", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("status", "revoked");
    revokedCount = count ?? 0;
  }

  return buildQrResponse(req, businessId, newCode, revokedCount, 201);
}
