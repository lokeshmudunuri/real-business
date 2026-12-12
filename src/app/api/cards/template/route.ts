import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { cardConfigV1Schema } from "@/domains/card_templates/schema";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, newUuid } from "@/lib/db/local-sqlite";

const updateTemplatePayloadSchema = z.object({
  businessId: z.string().uuid(),
  config: cardConfigV1Schema,
});

export async function PUT(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = updateTemplatePayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid card configuration" },
      { status: 400 }
    );
  }

  const { businessId, config } = parsed.data;
  const auth = await requireBusinessMembership(businessId, ["owner", "manager"]);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const prog = db
      .prepare(
        "SELECT id FROM loyalty_programs WHERE business_id = ? AND is_active = 1 ORDER BY created_at ASC LIMIT 1"
      )
      .get(businessId) as { id: string } | undefined;

    let programId = prog?.id;
    if (programId) {
      db.prepare(
        `UPDATE loyalty_programs
         SET name = ?, program_type = ?, stamps_required = ?, points_per_visit = ?,
             points_reward_threshold = ?, reward_title = ?, reward_description = ?, welcome_stamp = ?
         WHERE id = ? AND business_id = ?`
      ).run(
        config.title,
        config.cardType,
        config.stampCount,
        config.pointsPerVisit ?? 10,
        config.pointsRewardThreshold ?? 100,
        config.rewardTitle,
        config.rewardDescription || null,
        config.welcomeStamp ? 1 : 0,
        programId,
        businessId
      );
    } else {
      programId = newUuid();
      db.prepare(
        `INSERT INTO loyalty_programs (id, business_id, name, program_type, stamps_required, points_per_visit, points_reward_threshold, reward_title, reward_description, welcome_stamp, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        programId,
        businessId,
        config.title,
        config.cardType,
        config.stampCount,
        config.pointsPerVisit ?? 10,
        config.pointsRewardThreshold ?? 100,
        config.rewardTitle,
        config.rewardDescription || null,
        config.welcomeStamp ? 1 : 0
      );
    }

    const tpl = db
      .prepare(
        "SELECT id FROM card_templates WHERE business_id = ? AND program_id = ? AND is_active = 1 LIMIT 1"
      )
      .get(businessId, programId) as { id: string } | undefined;

    if (tpl) {
      db.prepare(
        "UPDATE card_templates SET schema_version = ?, config = ? WHERE id = ? AND business_id = ?"
      ).run(config.schemaVersion, JSON.stringify(config), tpl.id, businessId);
    } else {
      db.prepare(
        "INSERT INTO card_templates (id, business_id, program_id, schema_version, config, is_active) VALUES (?, ?, ?, ?, ?, 1)"
      ).run(
        newUuid(),
        businessId,
        programId,
        config.schemaVersion,
        JSON.stringify(config)
      );
    }

    db.prepare(
      "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, 'card_template.updated', 'loyalty_program', ?, ?)"
    ).run(
      newUuid(),
      businessId,
      auth.membership.userId,
      programId,
      JSON.stringify({ cardType: config.cardType, stampCount: config.stampCount })
    );

    return NextResponse.json({ ok: true, programId, config });
  }

  const admin = createSupabaseAdminClient();

  const { data: program } = await admin
    .from("loyalty_programs")
    .select("id")
    .eq("business_id", businessId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  let programId = program?.id;

  if (programId) {
    await admin
      .from("loyalty_programs")
      .update({
        name: config.title,
        program_type: config.cardType,
        stamps_required: config.stampCount,
        points_per_visit: config.pointsPerVisit ?? 10,
        points_reward_threshold: config.pointsRewardThreshold ?? 100,
        reward_title: config.rewardTitle,
        reward_description: config.rewardDescription || null,
        welcome_stamp: config.welcomeStamp,
      })
      .eq("id", programId)
      .eq("business_id", businessId);
  } else {
    const { data: createdProg, error: progErr } = await admin
      .from("loyalty_programs")
      .insert({
        business_id: businessId,
        name: config.title,
        program_type: config.cardType,
        stamps_required: config.stampCount,
        points_per_visit: config.pointsPerVisit ?? 10,
        points_reward_threshold: config.pointsRewardThreshold ?? 100,
        reward_title: config.rewardTitle,
        reward_description: config.rewardDescription || null,
        welcome_stamp: config.welcomeStamp,
      })
      .select("id")
      .single();

    if (progErr || !createdProg) {
      return NextResponse.json({ error: "Failed to save loyalty program" }, { status: 500 });
    }
    programId = createdProg.id;
  }

  const { data: existingTemplate } = await admin
    .from("card_templates")
    .select("id")
    .eq("business_id", businessId)
    .eq("program_id", programId)
    .eq("is_active", true)
    .maybeSingle();

  if (existingTemplate) {
    await admin
      .from("card_templates")
      .update({
        schema_version: config.schemaVersion,
        config,
      })
      .eq("id", existingTemplate.id)
      .eq("business_id", businessId);
  } else {
    await admin.from("card_templates").insert({
      business_id: businessId,
      program_id: programId,
      schema_version: config.schemaVersion,
      config,
      is_active: true,
    });
  }

  await admin.from("audit_logs").insert({
    business_id: businessId,
    actor_user_id: auth.membership.userId,
    action: "card_template.updated",
    target_type: "loyalty_program",
    target_id: programId,
    metadata: { cardType: config.cardType, stampCount: config.stampCount },
  });

  return NextResponse.json({ ok: true, programId, config });
}
