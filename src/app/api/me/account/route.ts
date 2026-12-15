import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { LOCAL_SESSION_COOKIE, getLocalSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getLocalDb } from "@/lib/db/local-sqlite";
import { logEvent } from "@/lib/logger";

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate" };

const updateAccountSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
});

const deleteAccountSchema = z.object({
  confirm: z.literal("DELETE"),
});

async function getAuthUser(): Promise<{
  id: string;
  email: string;
  displayName?: string;
} | null> {
  if (!isSupabaseConfigured()) {
    const sess = await getLocalSession();
    return sess ? { id: sess.userId, email: sess.email } : null;
  }
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user || !data.user.email) return null;
  return {
    id: data.user.id,
    email: data.user.email,
    displayName: (data.user.user_metadata?.full_name as string | undefined) ?? "",
  };
}

export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const row = db
      .prepare("SELECT full_name as display_name, email, created_at FROM local_users WHERE id = ?")
      .get(user.id) as
      | { display_name: string | null; email: string; created_at: string }
      | undefined;
    const memberships = db
      .prepare(
        `SELECT bu.business_id, bu.role, b.name as business_name, b.status as business_status
         FROM business_users bu
         JOIN businesses b ON b.id = bu.business_id
         WHERE bu.user_id = ? AND bu.is_active = 1`
      )
      .all(user.id) as Array<{
      business_id: string;
      role: string;
      business_name: string;
      business_status: string;
    }>;

    return NextResponse.json(
      {
        account: {
          id: user.id,
          email: row?.email ?? user.email,
          displayName: row?.display_name ?? user.displayName ?? "",
          phone: "",
          createdAt: row?.created_at ?? null,
        },
        subscriptions: memberships.map((m) => ({
          businessId: m.business_id,
          businessName: m.business_name,
          role: m.role,
          plan: "starter",
          status: m.business_status === "active" ? "active" : m.business_status,
        })),
      },
      { headers: NO_STORE }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: authUser } = await admin.auth.admin.getUserById(user.id);
  const { data: memberships } = await admin
    .from("business_users")
    .select("business_id, role, display_name, businesses(name, status)")
    .eq("user_id", user.id)
    .eq("is_active", true);

  const bizIds = (memberships ?? []).map((m) => m.business_id);
  const { data: subs } = bizIds.length
    ? await admin
        .from("subscriptions")
        .select("business_id, plan_code, status, current_period_end")
        .in("business_id", bizIds)
    : { data: [] };

  const subMap = new Map((subs ?? []).map((s) => [s.business_id, s]));

  return NextResponse.json(
    {
      account: {
        id: user.id,
        email: authUser?.user?.email ?? user.email,
        displayName:
          (authUser?.user?.user_metadata?.full_name as string | undefined) ??
          user.displayName ??
          "",
        phone:
          (authUser?.user?.user_metadata?.phone as string | undefined) ??
          authUser?.user?.phone ??
          "",
        createdAt: authUser?.user?.created_at ?? null,
      },
      subscriptions: (memberships ?? []).map((m) => {
        const b = Array.isArray(m.businesses) ? m.businesses[0] : m.businesses;
        const sub = subMap.get(m.business_id);
        return {
          businessId: m.business_id,
          businessName: (b as { name?: string } | null)?.name ?? "Business",
          role: m.role,
          plan: sub?.plan_code ?? "starter",
          status: sub?.status ?? "active",
          currentPeriodEnd: sub?.current_period_end ?? null,
        };
      }),
    },
    { headers: NO_STORE }
  );
}

export async function PATCH(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = updateAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid account fields" },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    try {
      db.exec("ALTER TABLE local_users ADD COLUMN phone TEXT;");
    } catch {
      // column may already exist
    }
    if (parsed.data.displayName !== undefined) {
      db.prepare("UPDATE local_users SET full_name = ? WHERE id = ?").run(
        parsed.data.displayName,
        user.id
      );
      db.prepare("UPDATE business_users SET display_name = ? WHERE user_id = ?").run(
        parsed.data.displayName,
        user.id
      );
    }
    if (parsed.data.phone !== undefined) {
      db.prepare("UPDATE local_users SET phone = ? WHERE id = ?").run(
        parsed.data.phone ?? "",
        user.id
      );
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }

  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin.auth.admin.getUserById(user.id);
  const currentMeta = (existing?.user?.user_metadata ?? {}) as Record<string, unknown>;
  const nextMeta = {
    ...currentMeta,
    ...(parsed.data.displayName !== undefined
      ? { full_name: parsed.data.displayName }
      : {}),
    ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone ?? "" } : {}),
  };

  const { error } = await admin.auth.admin.updateUserById(user.id, {
    user_metadata: nextMeta,
  });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400, headers: NO_STORE });
  }

  if (parsed.data.displayName !== undefined) {
    await admin
      .from("business_users")
      .update({ display_name: parsed.data.displayName })
      .eq("user_id", user.id);
  }

  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}

export async function DELETE(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = deleteAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Type DELETE to confirm account deletion." },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    db.prepare("UPDATE business_users SET is_active = 0 WHERE user_id = ?").run(user.id);
    db.prepare("DELETE FROM local_users WHERE id = ?").run(user.id);
    const res = NextResponse.json({ ok: true, deleted: true }, { headers: NO_STORE });
    res.cookies.delete(LOCAL_SESSION_COOKIE);
    return res;
  }

  const admin = createSupabaseAdminClient();
  await admin.from("business_users").update({ is_active: false }).eq("user_id", user.id);
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400, headers: NO_STORE });
  }

  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut().catch(() => {});
  logEvent("info", "account.deleted", { userId: user.id });

  return NextResponse.json({ ok: true, deleted: true }, { headers: NO_STORE });
}
