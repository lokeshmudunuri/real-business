import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BUSINESS_CATEGORIES } from "@/domains/card_templates/schema";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";

const optionalHttpUrl = z
  .string()
  .trim()
  .max(400)
  .refine(
    (v) => v === "" || v.startsWith("https://") || v.startsWith("http://"),
    "Must be a valid http:// or https:// URL"
  )
  .optional()
  .or(z.literal(""));

const profileUpdateSchema = z.object({
  name: z.string().trim().min(2, "Business name must be at least 2 characters").max(80),
  category: z.enum(BUSINESS_CATEGORIES),
  timezone: z.string().trim().min(1).max(80),
  whatsapp: z
    .string()
    .trim()
    .regex(/^[+\d\s()-]{7,24}$/, "Enter a valid WhatsApp number")
    .optional()
    .or(z.literal("")),
  googleReviewsUrl: optionalHttpUrl,
  websiteUrl: optionalHttpUrl,
  menuUrl: optionalHttpUrl,
  contactPhone: z.string().trim().max(32).optional().or(z.literal("")),
  contactEmail: z.string().trim().email().max(120).optional().or(z.literal("")),
  description: z.string().trim().max(300).optional().or(z.literal("")),
  address: z.string().trim().max(240).optional().or(z.literal("")),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  const auth = await requireBusinessMembership(businessId, ["owner", "manager"]);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid business profile" },
      { status: 400 }
    );
  }

  const d = parsed.data;

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    db.prepare(
      `UPDATE businesses
       SET name = ?, category = ?, timezone = ?, whatsapp = ?,
           google_reviews_url = ?, website_url = ?, menu_url = ?,
           contact_phone = ?, contact_email = ?, description = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      d.name,
      d.category,
      d.timezone,
      d.whatsapp || null,
      d.googleReviewsUrl || null,
      d.websiteUrl || null,
      d.menuUrl || null,
      d.contactPhone || null,
      d.contactEmail || null,
      d.description || null,
      businessId
    );

    if (d.address !== undefined) {
      db.prepare(
        `UPDATE business_locations
         SET address = ?, latitude = COALESCE(?, latitude), longitude = COALESCE(?, longitude)
         WHERE business_id = ? AND is_primary = 1`
      ).run(d.address || null, d.latitude ?? null, d.longitude ?? null, businessId);
    }

    db.prepare(
      "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, 'business.updated', 'business', ?, ?)"
    ).run(
      newUuid(),
      businessId,
      auth.membership.userId,
      businessId,
      JSON.stringify({ name: d.name, category: d.category, timezone: d.timezone })
    );

    return NextResponse.json({ ok: true });
  }

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("businesses")
    .update({
      name: d.name,
      category: d.category,
      timezone: d.timezone,
      whatsapp: d.whatsapp || null,
      google_reviews_url: d.googleReviewsUrl || null,
      website_url: d.websiteUrl || null,
      menu_url: d.menuUrl || null,
      contact_phone: d.contactPhone || null,
      contact_email: d.contactEmail || null,
      description: d.description || null,
    })
    .eq("id", businessId);

  if (error) {
    return NextResponse.json({ error: "Failed to update business profile" }, { status: 500 });
  }

  if (d.address !== undefined) {
    await admin
      .from("business_locations")
      .update({
        address: d.address || null,
        ...(d.latitude !== undefined ? { latitude: d.latitude } : {}),
        ...(d.longitude !== undefined ? { longitude: d.longitude } : {}),
      })
      .eq("business_id", businessId)
      .eq("is_primary", true);
  }

  await admin.from("audit_logs").insert({
    business_id: businessId,
    actor_user_id: auth.membership.userId,
    action: "business.updated",
    target_type: "business",
    target_id: businessId,
    metadata: { name: d.name, category: d.category, timezone: d.timezone },
  });

  return NextResponse.json({ ok: true });
}
