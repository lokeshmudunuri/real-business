import { NextRequest, NextResponse } from "next/server";
import { readFileSync } from "fs";
import path from "path";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { isSupabaseConfigured } from "@/lib/env";
import { getLocalDataDir } from "@/lib/db/data-dir";
import { isSafeQrId, isSafeQrFileName } from "@/lib/qr/paths";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  if (!isSafeQrId(businessId)) {
    return NextResponse.json({ error: "Invalid business id" }, { status: 400 });
  }
  const auth = await requireBusinessMembership(businessId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const file = req.nextUrl.searchParams.get("file") || "";
  if (!isSafeQrFileName(file)) {
    return NextResponse.json({ error: "Invalid QR file" }, { status: 400 });
  }

  // This route only serves the local development storage. Hosted deployments
  // use the public Supabase Storage URL returned by the API.
  if (isSupabaseConfigured()) {
    return NextResponse.json({ error: "QR file not found" }, { status: 404 });
  }

  const baseDir = path.resolve(getLocalDataDir(), "qr", businessId);
  const filePath = path.resolve(baseDir, file);
  if (!filePath.startsWith(baseDir + path.sep)) {
    return NextResponse.json({ error: "Invalid QR file path" }, { status: 400 });
  }

  try {
    const data = readFileSync(filePath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    return NextResponse.json({ error: "QR file not found" }, { status: 404 });
  }
}
