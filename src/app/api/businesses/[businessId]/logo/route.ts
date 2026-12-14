import { NextRequest, NextResponse } from "next/server";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { randomBytes } from "crypto";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";
import { getLocalDataDir } from "@/lib/db/data-dir";
import { isSafeQrId } from "@/lib/qr/paths";

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function hasValidImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/webp") {
    return (
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  if (!isSafeQrId(businessId)) {
    return NextResponse.json({ error: "Invalid business id" }, { status: 400 });
  }
  const auth = await requireBusinessMembership(businessId, ["owner", "manager"]);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing logo file" }, { status: 400 });
  }

  const ext = ALLOWED_TYPES[file.type];
  if (!ext) {
    return NextResponse.json(
      { error: "Only PNG, JPEG, and WebP images are allowed." },
      { status: 400 }
    );
  }

  if (file.size <= 0 || file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "Logo file must be under 2 MB." },
      { status: 400 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!hasValidImageMagicBytes(buffer, file.type)) {
    return NextResponse.json(
      { error: "File contents do not match declared image type." },
      { status: 400 }
    );
  }

  const fileName = `logo-${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;
  const objectPath = `${businessId}/${fileName}`;
  const logoUrl = `/api/businesses/${businessId}/logo?file=${encodeURIComponent(fileName)}`;

  if (!isSupabaseConfigured()) {
    const dir = path.join(getLocalDataDir(), "logos", businessId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, fileName), buffer);

    const db = getLocalDb();
    db.prepare(
      "UPDATE businesses SET logo_url = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(logoUrl, businessId);
    db.prepare(
      "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, 'business.logo_uploaded', 'business', ?, ?)"
    ).run(
      newUuid(),
      businessId,
      auth.membership.userId,
      businessId,
      JSON.stringify({ objectPath, bytes: buffer.length, mime: file.type })
    );

    return NextResponse.json({ ok: true, logoUrl, objectPath }, { status: 201 });
  }

  const admin = createSupabaseAdminClient();
  const { error: uploadErr } = await admin.storage
    .from("business-logos")
    .upload(objectPath, buffer, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadErr) {
    return NextResponse.json(
      { error: uploadErr.message || "Failed to upload logo to storage" },
      { status: 500 }
    );
  }

  await Promise.all([
    admin.from("businesses").update({ logo_url: logoUrl }).eq("id", businessId),
    admin.from("audit_logs").insert({
      business_id: businessId,
      actor_user_id: auth.membership.userId,
      action: "business.logo_uploaded",
      target_type: "business",
      target_id: businessId,
      metadata: { objectPath, bytes: buffer.length, mime: file.type },
    }),
  ]);

  return NextResponse.json({ ok: true, logoUrl, objectPath }, { status: 201 });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  const fileParam = req.nextUrl.searchParams.get("file") || "";

  if (!isSafeQrId(businessId)) {
    return NextResponse.json({ error: "Invalid business id" }, { status: 400 });
  }

  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|webp)$/.test(fileParam)) {
    return NextResponse.json({ error: "Invalid logo file parameter" }, { status: 400 });
  }

  const ext = fileParam.split(".").pop()!;
  const contentType =
    ext === "png" ? "image/png" : ext === "jpg" ? "image/jpeg" : "image/webp";

  if (!isSupabaseConfigured()) {
    const baseDir = path.resolve(getLocalDataDir(), "logos", businessId);
    const filePath = path.resolve(baseDir, fileParam);
    if (!filePath.startsWith(baseDir + path.sep)) {
      return NextResponse.json({ error: "Invalid logo file path" }, { status: 400 });
    }
    try {
      const data = readFileSync(filePath);
      return new NextResponse(data, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "public, max-age=3600",
        },
      });
    } catch {
      return NextResponse.json({ error: "Logo not found" }, { status: 404 });
    }
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.storage
    .from("business-logos")
    .download(`${businessId}/${fileParam}`);

  if (error || !data) {
    return NextResponse.json({ error: "Logo not found" }, { status: 404 });
  }

  const arrayBuffer = await data.arrayBuffer();
  return new NextResponse(Buffer.from(arrayBuffer), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
