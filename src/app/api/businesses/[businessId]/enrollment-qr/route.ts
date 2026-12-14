import { NextRequest, NextResponse } from "next/server";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSignedQrToken, verifySignedQrToken } from "@/lib/security/qr-token";
import { isSupabaseConfigured } from "@/lib/env";
import { getLocalDb } from "@/lib/db/local-sqlite";
import { getPublicOrigin } from "@/lib/http/public-origin";
import { ensureQrAsset } from "@/lib/qr/asset-store";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate" };

function enrollmentTokenFromUrl(
  value: string,
  businessId: string,
  programId: string
): string | null {
  try {
    const url = new URL(value, "http://placeholder.local");
    const token = url.searchParams.get("token");
    if (!token) return null;
    const verified = verifySignedQrToken(token);
    if (
      !verified.valid ||
      verified.payload.kind !== "enroll" ||
      verified.payload.businessId !== businessId ||
      verified.payload.programId !== programId
    ) {
      return null;
    }
    return token;
  } catch {
    return null;
  }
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

  let program: { id: string; name: string } | null = null;
  let businessStatus = "active";

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const business = db
      .prepare("SELECT status FROM businesses WHERE id = ?")
      .get(businessId) as { status: string } | undefined;
    businessStatus = business?.status ?? "unknown";

    program =
      (db
        .prepare(
          "SELECT id, name FROM loyalty_programs WHERE business_id = ? AND is_active = 1 LIMIT 1"
        )
        .get(businessId) as { id: string; name: string } | undefined) ?? null;
  } else {
    const admin = createSupabaseAdminClient();
    const [{ data: business }, { data: programRow }] = await Promise.all([
      admin.from("businesses").select("status").eq("id", businessId).maybeSingle(),
      admin
        .from("loyalty_programs")
        .select("id, name")
        .eq("business_id", businessId)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle(),
    ]);
    businessStatus = business?.status ?? "unknown";
    program = programRow;
  }

  if (businessStatus === "suspended") {
    return NextResponse.json(
      { error: "This business is suspended. Enrollment QR codes are disabled." },
      { status: 403, headers: NO_STORE }
    );
  }

  if (!program) {
    return NextResponse.json(
      { error: "No active loyalty program found for this business" },
      { status: 404, headers: NO_STORE }
    );
  }

  const origin = getPublicOrigin(req);
  const token = createSignedQrToken({
    kind: "enroll",
    businessId,
    programId: program.id,
  });
  const enrollUrl = `${origin}/enroll?token=${encodeURIComponent(token)}`;

  const asset = await ensureQrAsset({
    businessId,
    kind: "enrollment",
    referenceId: program.id,
    targetUrl: enrollUrl,
    reuseStoredTarget: (stored) =>
      enrollmentTokenFromUrl(stored, businessId, program.id) !== null,
  });

  const activeToken =
    enrollmentTokenFromUrl(asset.targetUrl, businessId, program.id) ?? token;

  return NextResponse.json(
    {
      enrollUrl: asset.targetUrl,
      qrUrl: asset.publicUrl,
      qrDataUrl: asset.publicUrl,
      token: activeToken,
      programId: program.id,
      programName: program.name,
      storage: asset.storagePath ? "stored" : "inline",
    },
    { headers: NO_STORE }
  );
}
