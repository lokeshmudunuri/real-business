import { NextResponse } from "next/server";
import { connection } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getAdminEmails, isSupabaseConfigured } from "@/lib/env";
import { getLocalSession } from "@/lib/auth/session";
import { getLocalDb } from "@/lib/db/local-sqlite";

export async function GET() {
  await connection();
  if (!isSupabaseConfigured()) {
    const session = await getLocalSession();
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    const admins = getAdminEmails();
    // Fail closed: an empty allowlist must not turn every signed-in user into
    // a platform admin.
    if (admins.length === 0) {
      return NextResponse.json(
        { error: "Platform admin access is not configured." },
        { status: 503 }
      );
    }
    if (!admins.includes(session.email.toLowerCase())) {
      return NextResponse.json({ error: "Platform admin access required" }, { status: 403 });
    }

    const db = getLocalDb();
    const businesses = db
      .prepare(
        "SELECT id, slug, name, category, timezone, status, created_at FROM businesses ORDER BY created_at DESC LIMIT 100"
      )
      .all();

    const totalBusinesses = (
      db.prepare("SELECT COUNT(*) as c FROM businesses").get() as { c: number }
    ).c;
    const totalCustomers = (
      db.prepare("SELECT COUNT(*) as c FROM customers").get() as { c: number }
    ).c;
    const totalCards = (
      db.prepare("SELECT COUNT(*) as c FROM customer_cards").get() as { c: number }
    ).c;
    const totalTransactions = (
      db.prepare("SELECT COUNT(*) as c FROM loyalty_transactions").get() as { c: number }
    ).c;
    const totalRedemptions = (
      db.prepare("SELECT COUNT(*) as c FROM redemptions").get() as { c: number }
    ).c;

    return NextResponse.json({
      stats: {
        totalBusinesses,
        totalCustomers,
        totalCards,
        totalTransactions,
        totalRedemptions,
      },
      businesses,
    });
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const admins = getAdminEmails();
  if (!admins.includes(user.email.toLowerCase())) {
    return NextResponse.json({ error: "Platform admin access required" }, { status: 403 });
  }

  const admin = createSupabaseAdminClient();
  const [
    { data: businesses },
    { count: totalBusinesses },
    { count: totalCustomers },
    { count: totalCards },
    { count: totalTransactions },
    { count: totalRedemptions },
  ] = await Promise.all([
    admin
      .from("businesses")
      .select("id, slug, name, category, timezone, status, created_at")
      .order("created_at", { ascending: false })
      .limit(100),
    // Exact count is cheap for the (small) business table. The larger tables
    // use `estimated` so the admin page does not full-scan them on every load.
    admin.from("businesses").select("*", { count: "exact", head: true }),
    admin.from("customers").select("*", { count: "estimated", head: true }),
    admin.from("customer_cards").select("*", { count: "estimated", head: true }),
    admin
      .from("loyalty_transactions")
      .select("*", { count: "estimated", head: true }),
    admin.from("redemptions").select("*", { count: "estimated", head: true }),
  ]);

  return NextResponse.json({
    stats: {
      totalBusinesses: totalBusinesses ?? businesses?.length ?? 0,
      totalCustomers: totalCustomers ?? 0,
      totalCards: totalCards ?? 0,
      totalTransactions: totalTransactions ?? 0,
      totalRedemptions: totalRedemptions ?? 0,
    },
    businesses: businesses ?? [],
  });
}
