import { NextRequest, NextResponse } from "next/server";
import { inviteStaffSchema } from "@/domains/identity/schema";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/env";
import { getPublicOrigin } from "@/lib/http/public-origin";
import { getLocalDb, hashPassword, newUuid } from "@/lib/db/local-sqlite";
import { randomBytes } from "crypto";

async function findSupabaseUserByEmail(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  email: string
) {
  for (let page = 1; page <= 20; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    const users = data?.users ?? [];
    const found = users.find((u) => u.email?.toLowerCase() === email);
    if (found) return found;
    if (users.length < 1000) break;
  }
  return null;
}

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

  // Managers may add staff, but only an owner may grant manager access.
  if (auth.membership.role === "manager" && parsed.data.role === "manager") {
    return NextResponse.json(
      { error: "Only the business owner can invite managers." },
      { status: 403 }
    );
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    let userRow = db
      .prepare("SELECT id FROM local_users WHERE email = ?")
      .get(email) as { id: string } | undefined;

    let temporaryPassword: string | undefined;
    if (!userRow) {
      const uid = newUuid();
      temporaryPassword = randomBytes(9).toString("base64url");
      db.prepare(
        "INSERT INTO local_users (id, email, password_hash, full_name) VALUES (?, ?, ?, ?)"
      ).run(uid, email, hashPassword(temporaryPassword), parsed.data.displayName);
      userRow = { id: uid };
    }

    // An invite must never demote an existing owner. Role changes for owners
    // require an explicit ownership-transfer flow, which this endpoint is not.
    const existingMember = db
      .prepare(
        "SELECT role FROM business_users WHERE business_id = ? AND user_id = ?"
      )
      .get(businessId, userRow.id) as { role: string } | undefined;
    if (existingMember?.role === "owner") {
      return NextResponse.json(
        { error: "The business owner's role cannot be changed." },
        { status: 403 }
      );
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

    return NextResponse.json(
      {
        ok: true,
        email,
        role: parsed.data.role,
        ...(temporaryPassword ? { temporaryPassword } : {}),
      },
      { status: 201 }
    );
  }

  const admin = createSupabaseAdminClient();

  // Check by email before sending an invite so a manager cannot trigger an
  // owner-demotion attempt (and so we don't spend an email on it).
  const { data: existingByEmail } = await admin
    .from("business_users")
    .select("user_id, role")
    .eq("business_id", businessId)
    .eq("email", email)
    .maybeSingle();

  if (existingByEmail?.role === "owner") {
    return NextResponse.json(
      { error: "The business owner's role cannot be changed." },
      { status: 403 }
    );
  }

  let userId = existingByEmail?.user_id as string | undefined;
  if (!userId) {
    const { data: inviteData, error: inviteError } =
      await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: `${getPublicOrigin(req)}/auth/callback?next=/staff`,
        data: { full_name: parsed.data.displayName },
      });

    userId = inviteData?.user?.id;
    if (inviteError && !userId) {
      const found = await findSupabaseUserByEmail(admin, email);
      if (!found) {
        return NextResponse.json(
          { error: inviteError.message || "Could not invite staff user" },
          { status: 400 }
        );
      }
      userId = found.id;
    }
  }

  // Catch a member whose stored email differs from their auth email.
  const { data: existingByUser } = await admin
    .from("business_users")
    .select("role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .maybeSingle();

  if (existingByUser?.role === "owner") {
    return NextResponse.json(
      { error: "The business owner's role cannot be changed." },
      { status: 403 }
    );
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
