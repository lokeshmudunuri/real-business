import { NextResponse } from "next/server";
import { connection } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getLocalSession } from "@/lib/auth/session";
import { getLocalDb } from "@/lib/db/local-sqlite";

export async function GET() {
  await connection();
  if (!isSupabaseConfigured()) {
    const session = await getLocalSession();
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    const db = getLocalDb();
    const rows = db
      .prepare(
        `SELECT bu.business_id, bu.role, bu.display_name, bu.is_active,
                b.id as b_id, b.slug as b_slug, b.name as b_name, b.category as b_category, b.timezone as b_timezone, b.status as b_status
         FROM business_users bu
         JOIN businesses b ON b.id = bu.business_id
         WHERE bu.user_id = ? AND bu.is_active = 1`
      )
      .all(session.userId) as Array<{
      business_id: string;
      role: string;
      display_name: string;
      is_active: number;
      b_id: string;
      b_slug: string;
      b_name: string;
      b_category: string;
      b_timezone: string;
      b_status: string;
    }>;

    return NextResponse.json({
      user: { id: session.userId, email: session.email },
      memberships: rows.map((r) => ({
        business_id: r.business_id,
        role: r.role,
        display_name: r.display_name,
        is_active: Boolean(r.is_active),
        businesses: {
          id: r.b_id,
          slug: r.b_slug,
          name: r.b_name,
          category: r.b_category,
          timezone: r.b_timezone,
          status: r.b_status,
        },
      })),
    });
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { data: memberships, error } = await supabase
    .from("business_users")
    .select(
      "business_id, role, display_name, is_active, businesses(id, slug, name, category, timezone, status)"
    )
    .eq("user_id", user.id)
    .eq("is_active", true);

  if (error) {
    return NextResponse.json({ error: "Failed to load businesses" }, { status: 500 });
  }

  return NextResponse.json({
    user: { id: user.id, email: user.email },
    memberships: memberships ?? [],
  });
}
