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
    if (admins.length > 0 && !admins.includes(session.email.toLowerCase())) {
      return NextResponse.json({ error: "Platform admin access required" }, { status: 403 });
    }

    const db = getLocalDb();
    const businesses = db
      .prepare(
        "SELECT id, slug, name, category, timezone, status, created_at FROM businesses ORDER BY created_at DESC LIMIT 100"
      )
      .all();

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
        totalBusinesses: businesses.length,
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
    admin.from("customers").select("*", { count: "exact", head: true }),
    admin.from("customer_cards").select("*", { count: "exact", head: true }),
    admin.from("loyalty_transactions").select("*", { count: "exact", head: true }),
    admin.from("redemptions").select("*", { count: "exact", head: true }),
  ]);

  return NextResponse.json({
    stats: {
      totalBusinesses: businesses?.length ?? 0,
      totalCustomers: totalCustomers ?? 0,
      totalCards: totalCards ?? 0,
      totalTransactions: totalTransactions ?? 0,
      totalRedemptions: totalRedemptions ?? 0,
    },
    businesses: businesses ?? [],
  });
}
