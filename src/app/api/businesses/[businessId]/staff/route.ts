import { NextRequest, NextResponse } from "next/server";
import { inviteStaffSchema } from "@/domains/identity/schema";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getAppUrl, isSupabaseConfigured } from "@/lib/env";
import { getLocalDb, hashPassword, newUuid } from "@/lib/db/local-sqlite";
import { randomBytes } from "crypto";

export async function POST(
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

  const parsed = inviteStaffSchema.safeParse({
    ...(typeof body === "object" && body !== null ? body : {}),
    businessId,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid staff invite" },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase();

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    let userRow = db
      .prepare("SELECT id FROM local_users WHERE email = ?")
      .get(email) as { id: string } | undefined;

    if (!userRow) {
      const uid = newUuid();
      const tempPass = randomBytes(12).toString("hex");
      db.prepare(
        "INSERT INTO local_users (id, email, password_hash, full_name) VALUES (?, ?, ?, ?)"
      ).run(uid, email, hashPassword(tempPass), parsed.data.displayName);
      userRow = { id: uid };
    }

    db.prepare(
      `INSERT INTO business_users (id, business_id, user_id, role, display_name, email, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)
       ON CONFLICT(business_id, user_id) DO UPDATE SET role = excluded.role, display_name = excluded.display_name, is_active = 1`
    ).run(
      newUuid(),
      businessId,
      userRow.id,
      parsed.data.role,
      parsed.data.displayName,
      email
    );

    db.prepare(
      "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, 'staff.invited', 'business_user', ?, ?)"
    ).run(
      newUuid(),
      businessId,
      auth.membership.userId,
      userRow.id,
      JSON.stringify({ email, role: parsed.data.role })
    );

    return NextResponse.json({ ok: true, email, role: parsed.data.role }, { status: 201 });
  }

  const admin = createSupabaseAdminClient();
  const { data: inviteData, error: inviteError } =
    await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${getAppUrl()}/auth/callback?next=/staff`,
      data: { full_name: parsed.data.displayName },
    });

  let userId = inviteData?.user?.id;
  if (inviteError && !userId) {
    const { data: existingList } = await admin.auth.admin.listUsers();
    const found = existingList?.users?.find(
      (u) => u.email?.toLowerCase() === email
    );
    if (!found) {
      return NextResponse.json(
        { error: inviteError.message || "Could not invite staff user" },
        { status: 400 }
      );
    }
    userId = found.id;
  }

  const { error: upsertErr } = await admin.from("business_users").upsert(
    {
      business_id: businessId,
      user_id: userId,
      role: parsed.data.role,
      display_name: parsed.data.displayName,
      email,
      is_active: true,
    },
    { onConflict: "business_id,user_id" }
  );

  if (upsertErr) {
    return NextResponse.json({ error: "Failed to add staff member" }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    business_id: businessId,
    actor_user_id: auth.membership.userId,
    action: "staff.invited",
    target_type: "business_user",
    target_id: userId,
    metadata: { email, role: parsed.data.role },
  });

  return NextResponse.json({ ok: true, email, role: parsed.data.role }, { status: 201 });
}
