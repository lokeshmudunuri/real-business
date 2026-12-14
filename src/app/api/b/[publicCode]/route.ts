import { NextRequest, NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSignedQrToken } from "@/lib/security/qr-token";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";
import { getLocalDb } from "@/lib/db/local-sqlite";
import { getWalletIntegrationStatus } from "@/domains/wallet_integrations";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate" };

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ publicCode: string }> }
) {
  const rl = await checkRateLimit(`hub:${getClientIp(req)}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please try again in a minute." },
      { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } }
    );
  }

  const { publicCode } = await context.params;
  if (!publicCode || publicCode.length < 8) {
    return NextResponse.json({ error: "Invalid business QR code" }, { status: 400, headers: NO_STORE });
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const qrRow = db
      .prepare(
        "SELECT business_id, status FROM business_qr_codes WHERE public_code = ? LIMIT 1"
      )
      .get(publicCode) as { business_id: string; status: string } | undefined;

    if (!qrRow) {
      return NextResponse.json({ error: "QR code not found" }, { status: 404, headers: NO_STORE });
    }
    if (qrRow.status !== "active") {
      return NextResponse.json(
        { error: "This QR code has been revoked by the business.", revoked: true },
        { status: 410, headers: NO_STORE }
      );
    }

    const biz = db
      .prepare(
        `SELECT name, category, status, logo_url, google_reviews_url, website_url, menu_url, contact_phone, contact_email, description
         FROM businesses WHERE id = ?`
      )
      .get(qrRow.business_id) as Record<string, unknown> | undefined;

    if (biz?.status === "suspended") {
      return NextResponse.json(
        { error: "This business is temporarily unavailable.", suspended: true },
        { status: 410, headers: NO_STORE }
      );
    }

    const location = db
      .prepare(
        "SELECT name, address, latitude, longitude FROM business_locations WHERE business_id = ? AND is_primary = 1 LIMIT 1"
      )
      .get(qrRow.business_id) as Record<string, unknown> | undefined;

    const program = db
      .prepare(
        `SELECT id, name, program_type, stamps_required, points_per_visit, points_reward_threshold, reward_title, reward_description, welcome_stamp
         FROM loyalty_programs WHERE business_id = ? AND is_active = 1 LIMIT 1`
      )
      .get(qrRow.business_id) as { id: string } & Record<string, unknown> | undefined;

    if (!biz || !program) {
      return NextResponse.json(
        { error: "Loyalty programme unavailable" },
        { status: 404, headers: NO_STORE }
      );
    }

    const enrollToken = createSignedQrToken({
      kind: "enroll",
      businessId: qrRow.business_id,
      programId: program.id,
    });

    return NextResponse.json(
      {
        business: biz,
        location: location ?? null,
        program,
        enrollToken,
        walletStatus: getWalletIntegrationStatus(),
      },
      { headers: NO_STORE }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: qrRow } = await admin
    .from("business_qr_codes")
    .select("business_id, status")
    .eq("public_code", publicCode)
    .maybeSingle();

  if (!qrRow) {
    return NextResponse.json({ error: "QR code not found" }, { status: 404, headers: NO_STORE });
  }
  if (qrRow.status !== "active") {
    return NextResponse.json(
      { error: "This QR code has been revoked by the business.", revoked: true },
      { status: 410, headers: NO_STORE }
    );
  }

  const [{ data: biz }, { data: location }, { data: program }] = await Promise.all([
    admin
      .from("businesses")
      .select(
        "name, category, status, logo_url, google_reviews_url, website_url, menu_url, contact_phone, contact_email, description"
      )
      .eq("id", qrRow.business_id)
      .single(),
    admin
      .from("business_locations")
      .select("name, address, latitude, longitude")
      .eq("business_id", qrRow.business_id)
      .eq("is_primary", true)
      .limit(1)
      .maybeSingle(),
    admin
      .from("loyalty_programs")
      .select(
        "id, name, program_type, stamps_required, points_per_visit, points_reward_threshold, reward_title, reward_description, welcome_stamp"
      )
      .eq("business_id", qrRow.business_id)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle(),
  ]);

  if (!biz || !program) {
    return NextResponse.json(
      { error: "Loyalty programme unavailable" },
      { status: 404, headers: NO_STORE }
    );
  }

  if ((biz as { status?: string }).status === "suspended") {
    return NextResponse.json(
      { error: "This business is temporarily unavailable.", suspended: true },
      { status: 410, headers: NO_STORE }
    );
  }

  const enrollToken = createSignedQrToken({
    kind: "enroll",
    businessId: qrRow.business_id,
    programId: program.id,
  });

  return NextResponse.json(
    {
      business: biz,
      location: location ?? null,
      program,
      enrollToken,
      walletStatus: getWalletIntegrationStatus(),
    },
    { headers: NO_STORE }
  );
}
