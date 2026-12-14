import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { randomBytes } from "crypto";
import QRCode from "qrcode";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";
import { getLocalDataDir } from "@/lib/db/data-dir";
import { logEvent } from "@/lib/logger";
import { isSafeQrId } from "@/lib/qr/paths";

export const QR_BUCKET = "business-qr";
export type QrAssetKind = "hub" | "enrollment";

export interface EnsureQrAssetInput {
  businessId: string;
  kind: QrAssetKind;
  referenceId: string;
  targetUrl: string;
  /** Return true when an already-stored QR still points at a usable target. */
  reuseStoredTarget: (storedTargetUrl: string) => boolean;
}

export interface QrAssetResult {
  publicUrl: string;
  targetUrl: string;
  storagePath: string | null;
  reused: boolean;
  /** Set only when object storage was unavailable. */
  fallbackDataUrl: string | null;
}

export interface StoredQrAssetRow {
  target_url: string;
  public_url: string;
  storage_path: string | null;
}

function buildFileName(kind: QrAssetKind, referenceId: string): string {
  const suffix = randomBytes(4).toString("hex");
  return `${kind}-${referenceId}-${suffix}.png`;
}

function toDataUrl(buffer: Buffer): string {
  return `data:image/png;base64,${buffer.toString("base64")}`;
}

async function generateQrPng(targetUrl: string): Promise<Buffer> {
  return QRCode.toBuffer(targetUrl, {
    type: "png",
    width: 360,
    margin: 2,
    errorCorrectionLevel: "M",
  });
}

function localPublicUrl(businessId: string, fileName: string): string {
  return `/api/businesses/${businessId}/qr-image?file=${encodeURIComponent(fileName)}`;
}

/**
 * Generate a QR PNG once, persist it to object storage (Supabase Storage in
 * hosted mode, `.data/qr` locally), and return a stable public URL.
 *
 * If the same asset already exists for an unchanged target URL it is reused
 * instead of being regenerated.
 */
export async function ensureQrAsset(input: EnsureQrAssetInput): Promise<QrAssetResult> {
  const { businessId, kind, referenceId, targetUrl, reuseStoredTarget } = input;

  if (!isSafeQrId(businessId) || !isSafeQrId(referenceId)) {
    throw new Error("Invalid QR asset identifier");
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    let existing: StoredQrAssetRow | undefined;
    try {
      existing = db
        .prepare(
          `SELECT target_url, public_url, storage_path
           FROM qr_assets WHERE kind = ? AND reference_id = ? LIMIT 1`
        )
        .get(kind, referenceId) as StoredQrAssetRow | undefined;
    } catch {
      existing = undefined;
    }

    if (existing && reuseStoredTarget(existing.target_url)) {
      return {
        publicUrl: existing.public_url,
        targetUrl: existing.target_url,
        storagePath: existing.storage_path,
        reused: true,
        fallbackDataUrl: null,
      };
    }

    let buffer: Buffer;
    try {
      buffer = await generateQrPng(targetUrl);
    } catch (err) {
      logEvent("error", "qr_asset.generate_failed", {
        businessId,
        kind,
        message: err instanceof Error ? err.message : "Unknown error",
      });
      throw err;
    }

    try {
      const fileName = buildFileName(kind, referenceId);
      const dir = path.join(getLocalDataDir(), "qr", businessId);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, fileName), buffer);
      const publicUrl = localPublicUrl(businessId, fileName);
      const storagePath = `qr/${businessId}/${fileName}`;

      try {
        db.prepare(
          `INSERT INTO qr_assets
             (id, business_id, kind, reference_id, target_url, public_url, storage_path)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(kind, reference_id) DO UPDATE SET
             target_url = excluded.target_url,
             public_url = excluded.public_url,
             storage_path = excluded.storage_path,
             updated_at = datetime('now')`
        ).run(
          newUuid(),
          businessId,
          kind,
          referenceId,
          targetUrl,
          publicUrl,
          storagePath
        );
      } catch (err) {
        // The PNG is still usable even if the metadata row cannot be written.
        logEvent("warn", "qr_asset.local_metadata_failed", {
          businessId,
          kind,
          message: err instanceof Error ? err.message : "Unknown error",
        });
      }

      return {
        publicUrl,
        targetUrl,
        storagePath,
        reused: false,
        fallbackDataUrl: null,
      };
    } catch (err) {
      logEvent("warn", "qr_asset.local_write_failed", {
        businessId,
        kind,
        message: err instanceof Error ? err.message : "Unknown error",
      });
      return {
        publicUrl: toDataUrl(buffer),
        targetUrl,
        storagePath: null,
        reused: false,
        fallbackDataUrl: toDataUrl(buffer),
      };
    }
  }

  const admin = createSupabaseAdminClient();
  let existing: StoredQrAssetRow | undefined;
  try {
    const { data } = await admin
      .from("qr_assets")
      .select("target_url, public_url, storage_path")
      .eq("kind", kind)
      .eq("reference_id", referenceId)
      .maybeSingle();
    existing = (data as StoredQrAssetRow | null) ?? undefined;
  } catch {
    existing = undefined;
  }

  if (existing && reuseStoredTarget(existing.target_url)) {
    return {
      publicUrl: existing.public_url,
      targetUrl: existing.target_url,
      storagePath: existing.storage_path,
      reused: true,
      fallbackDataUrl: null,
    };
  }

  let buffer: Buffer;
  try {
    buffer = await generateQrPng(targetUrl);
  } catch (err) {
    logEvent("error", "qr_asset.generate_failed", {
      businessId,
      kind,
      message: err instanceof Error ? err.message : "Unknown error",
    });
    throw err;
  }

  const fileName = buildFileName(kind, referenceId);
  const storagePath = `qr/${businessId}/${fileName}`;

  try {
    const { error: uploadError } = await admin.storage
      .from(QR_BUCKET)
      .upload(storagePath, buffer, {
        contentType: "image/png",
        cacheControl: "31536000",
        upsert: false,
      });

    if (uploadError) throw new Error(uploadError.message);

    const { data: urlData } = admin.storage.from(QR_BUCKET).getPublicUrl(storagePath);
    const publicUrl = urlData.publicUrl;

    try {
      await admin.from("qr_assets").upsert(
        {
          business_id: businessId,
          kind,
          reference_id: referenceId,
          target_url: targetUrl,
          public_url: publicUrl,
          storage_path: storagePath,
        },
        { onConflict: "kind,reference_id" }
      );
    } catch (err) {
      logEvent("warn", "qr_asset.remote_metadata_failed", {
        businessId,
        kind,
        message: err instanceof Error ? err.message : "Unknown error",
      });
    }

    return {
      publicUrl,
      targetUrl,
      storagePath,
      reused: false,
      fallbackDataUrl: null,
    };
  } catch (err) {
    logEvent("warn", "qr_asset.remote_write_failed", {
      businessId,
      kind,
      message: err instanceof Error ? err.message : "Unknown error",
    });
    const dataUrl = toDataUrl(buffer);
    return {
      publicUrl: dataUrl,
      targetUrl,
      storagePath: null,
      reused: false,
      fallbackDataUrl: dataUrl,
    };
  }
}
