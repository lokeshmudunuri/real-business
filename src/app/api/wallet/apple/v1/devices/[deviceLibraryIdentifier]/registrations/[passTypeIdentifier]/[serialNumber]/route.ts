import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isAppleWalletConfigured, isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

function tokensMatch(a: string | null | undefined, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export async function POST(
  req: NextRequest,
  context: {
    params: Promise<{
      deviceLibraryIdentifier: string;
      passTypeIdentifier: string;
      serialNumber: string;
    }>;
  }
) {
  if (!isAppleWalletConfigured() || !isSupabaseConfigured()) {
    return NextResponse.json({ error: "Apple Wallet not configured" }, { status: 501 });
  }

  const { serialNumber } = await context.params;
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^ApplePass\s+/i, "").trim();
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let pushToken: string | null = null;
  try {
    const body = (await req.json()) as { pushToken?: string };
    pushToken = body.pushToken ?? null;
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: pass } = await admin
    .from("wallet_passes")
    .select("id, auth_token")
    .eq("platform", "apple")
    .eq("serial_number", serialNumber)
    .maybeSingle();

  if (!pass || !tokensMatch(pass.auth_token, token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await admin
    .from("wallet_passes")
    .update({
      push_token: pushToken,
      status: "updated",
      last_synced_at: new Date().toISOString(),
    })
    .eq("id", pass.id);

  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function DELETE(
  req: NextRequest,
  context: {
    params: Promise<{
      deviceLibraryIdentifier: string;
      passTypeIdentifier: string;
      serialNumber: string;
    }>;
  }
) {
  if (!isAppleWalletConfigured() || !isSupabaseConfigured()) {
    return NextResponse.json({ error: "Apple Wallet not configured" }, { status: 501 });
  }

  const { serialNumber } = await context.params;
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^ApplePass\s+/i, "").trim();

  const admin = createSupabaseAdminClient();
  const { data: pass } = await admin
    .from("wallet_passes")
    .select("id, auth_token")
    .eq("platform", "apple")
    .eq("serial_number", serialNumber)
    .maybeSingle();

  if (!pass || !tokensMatch(pass.auth_token, token)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await admin
    .from("wallet_passes")
    .update({ push_token: null, status: "revoked" })
    .eq("id", pass.id);

  return NextResponse.json({ ok: true }, { status: 200 });
}
