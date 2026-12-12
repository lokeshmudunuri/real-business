import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSignedQrToken } from "@/lib/security/qr-token";
import { getAppUrl, isSupabaseConfigured } from "@/lib/env";
import { getLocalDb } from "@/lib/db/local-sqlite";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  const auth = await requireBusinessMembership(businessId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let program: { id: string; name: string } | null = null;

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    program =
      (db
        .prepare(
          "SELECT id, name FROM loyalty_programs WHERE business_id = ? AND is_active = 1 LIMIT 1"
        )
        .get(businessId) as { id: string; name: string } | undefined) ?? null;
  } else {
    const admin = createSupabaseAdminClient();
    const { data } = await admin
      .from("loyalty_programs")
      .select("id, name")
      .eq("business_id", businessId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    program = data;
  }

  if (!program) {
    return NextResponse.json(
      { error: "No active loyalty program found for this business" },
      { status: 404 }
    );
  }

  const token = createSignedQrToken({
    kind: "enroll",
    businessId,
    programId: program.id,
  });

  const origin = req.nextUrl.origin || getAppUrl();
  const enrollUrl = `${origin}/enroll?token=${encodeURIComponent(token)}`;
  const qrDataUrl = await QRCode.toDataURL(enrollUrl, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: "M",
  });

  return NextResponse.json({
    enrollUrl,
    qrDataUrl,
    token,
    programId: program.id,
    programName: program.name,
  });
}
