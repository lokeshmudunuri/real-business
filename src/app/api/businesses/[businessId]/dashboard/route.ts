import { NextRequest, NextResponse } from "next/server";
import { requireBusinessMembership } from "@/domains/businesses/authz";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb } from "@/lib/db/local-sqlite";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ businessId: string }> }
) {
  const { businessId } = await context.params;
  const auth = await requireBusinessMembership(businessId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const search = req.nextUrl.searchParams.get("q")?.trim() || "";
  const noStoreHeaders = { "Cache-Control": "no-store, no-cache, must-revalidate" };

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const business = db
      .prepare(
        `SELECT id, slug, name, category, timezone, whatsapp, logo_url,
                google_reviews_url, website_url, menu_url, contact_phone, contact_email, description,
                status, created_at
         FROM businesses WHERE id = ?`
      )
      .get(businessId);

    const location = db
      .prepare(
        "SELECT name, address, latitude, longitude FROM business_locations WHERE business_id = ? AND is_primary = 1 LIMIT 1"
      )
      .get(businessId);

    const customersCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM customers WHERE business_id = ?")
        .get(businessId) as { c: number }
    ).c;

    const redemptionsCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM redemptions WHERE business_id = ?")
        .get(businessId) as { c: number }
    ).c;

    const stampsRow = db
      .prepare(
        "SELECT COALESCE(SUM(stamps_delta), 0) as s FROM loyalty_transactions WHERE business_id = ? AND stamps_delta > 0"
      )
      .get(businessId) as { s: number };

    const recentRows = db
      .prepare(
        `SELECT lt.id, lt.transaction_type, lt.stamps_delta, lt.points_delta, lt.note, lt.created_at,
                cc.card_code, c.full_name
         FROM loyalty_transactions lt
         JOIN customer_cards cc ON cc.id = lt.customer_card_id
         JOIN customers c ON c.id = cc.customer_id
         WHERE lt.business_id = ?
         ORDER BY lt.created_at DESC LIMIT 15`
      )
      .all(businessId) as Array<{
      id: string;
      transaction_type: string;
      stamps_delta: number;
      points_delta: number;
      note: string | null;
      created_at: string;
      card_code: string;
      full_name: string;
    }>;

    const program = db
      .prepare(
        "SELECT * FROM loyalty_programs WHERE business_id = ? AND is_active = 1 LIMIT 1"
      )
      .get(businessId);

    const tplRow = db
      .prepare(
        "SELECT id, schema_version, config FROM card_templates WHERE business_id = ? AND is_active = 1 LIMIT 1"
      )
      .get(businessId) as
      | { id: string; schema_version: number; config: string }
      | undefined;

    const staff = db
      .prepare(
        "SELECT id, display_name, email, role, is_active, created_at FROM business_users WHERE business_id = ? ORDER BY created_at ASC"
      )
      .all(businessId);

    const like = `%${search}%`;
    const customerRows = (
      search
        ? db
            .prepare(
              `SELECT cc.id, cc.card_code, cc.public_token, cc.stamp_balance, cc.points_balance, cc.lifetime_stamps, cc.created_at,
                      c.id as c_id, c.full_name, c.email, c.phone
               FROM customer_cards cc
               JOIN customers c ON c.id = cc.customer_id
               WHERE cc.business_id = ? AND (cc.card_code LIKE ? OR c.full_name LIKE ? OR c.email LIKE ?)
               ORDER BY cc.created_at DESC LIMIT 25`
            )
            .all(businessId, like, like, like)
        : db
            .prepare(
              `SELECT cc.id, cc.card_code, cc.public_token, cc.stamp_balance, cc.points_balance, cc.lifetime_stamps, cc.created_at,
                      c.id as c_id, c.full_name, c.email, c.phone
               FROM customer_cards cc
               JOIN customers c ON c.id = cc.customer_id
               WHERE cc.business_id = ?
               ORDER BY cc.created_at DESC LIMIT 25`
            )
            .all(businessId)
    ) as Array<{
      id: string;
      card_code: string;
      public_token: string;
      stamp_balance: number;
      points_balance: number;
      lifetime_stamps: number;
      created_at: string;
      c_id: string;
      full_name: string;
      email: string | null;
      phone: string | null;
    }>;

    return NextResponse.json(
      {
        membership: auth.membership,
        business,
        location: location ?? null,
      metrics: {
        totalCustomers: customersCount,
        totalStampsAwarded: stampsRow.s,
        totalRewardsRedeemed: redemptionsCount,
        repeatCustomers: (
          db
            .prepare(
              "SELECT COUNT(*) as c FROM customer_cards WHERE business_id = ? AND lifetime_stamps >= 2"
            )
            .get(businessId) as { c: number }
        ).c,
        activeLast30Days: (
          db
            .prepare(
              "SELECT COUNT(DISTINCT customer_card_id) as c FROM loyalty_transactions WHERE business_id = ? AND created_at >= datetime('now', '-30 days')"
            )
            .get(businessId) as { c: number }
        ).c,
      },
      recentActivity: recentRows.map((r) => ({
        id: r.id,
        transaction_type: r.transaction_type,
        stamps_delta: r.stamps_delta,
        points_delta: r.points_delta,
        note: r.note,
        created_at: r.created_at,
        customer_cards: {
          card_code: r.card_code,
          customers: { full_name: r.full_name },
        },
      })),
      customers: customerRows.map((c) => ({
        id: c.id,
        card_code: c.card_code,
        public_token: c.public_token,
        stamp_balance: c.stamp_balance,
        points_balance: c.points_balance,
        lifetime_stamps: c.lifetime_stamps,
        created_at: c.created_at,
        customers: {
          id: c.c_id,
          full_name: c.full_name,
          email: c.email,
          phone: c.phone,
        },
      })),
      program: program ?? null,
      template: tplRow
        ? {
            id: tplRow.id,
            schema_version: tplRow.schema_version,
            config: JSON.parse(tplRow.config),
          }
        : null,
      staff,
    },
    { headers: noStoreHeaders }
  );
  }

  const admin = createSupabaseAdminClient();

  const [
    { data: business },
    { data: location },
    { data: metricsRows },
    { data: recentActivity },
    { data: program },
    { data: template },
    { data: staff },
  ] = await Promise.all([
    admin
      .from("businesses")
      .select(
        "id, slug, name, category, timezone, whatsapp, logo_url, google_reviews_url, website_url, menu_url, contact_phone, contact_email, description, status, created_at"
      )
      .eq("id", businessId)
      .single(),
    admin
      .from("business_locations")
      .select("name, address, latitude, longitude")
      .eq("business_id", businessId)
      .eq("is_primary", true)
      .limit(1)
      .maybeSingle(),
    // Aggregate in Postgres instead of transferring every transaction row.
    admin.rpc("business_dashboard_metrics", { p_business_id: businessId }),
    admin
      .from("loyalty_transactions")
      .select(
        "id, transaction_type, stamps_delta, points_delta, note, created_at, customer_cards(card_code, customers(full_name))"
      )
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(15),
    admin
      .from("loyalty_programs")
      .select("*")
      .eq("business_id", businessId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle(),
    admin
      .from("card_templates")
      .select("id, schema_version, config")
      .eq("business_id", businessId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle(),
    admin
      .from("business_users")
      .select("id, display_name, email, role, is_active, created_at")
      .eq("business_id", businessId)
      .order("created_at", { ascending: true }),
  ]);

  const metrics =
    Array.isArray(metricsRows) && metricsRows[0]
      ? (metricsRows[0] as {
          total_customers: number | string;
          total_stamps_awarded: number | string;
          total_rewards_redeemed: number | string;
        })
      : null;

  let customersCount = Number(metrics?.total_customers ?? 0);
  let totalStampsAwarded = Number(metrics?.total_stamps_awarded ?? 0);
  let redemptionsCount = Number(metrics?.total_rewards_redeemed ?? 0);

  // Fallback for databases that have not applied
  // 202612130001_qr_storage_and_scaling.sql yet.
  if (!metrics) {
    const [
      { count: customersFallback },
      { count: redemptionsFallback },
      { data: stampTotals },
    ] = await Promise.all([
      admin
        .from("customers")
        .select("*", { count: "exact", head: true })
        .eq("business_id", businessId),
      admin
        .from("redemptions")
        .select("*", { count: "exact", head: true })
        .eq("business_id", businessId),
      admin
        .from("loyalty_transactions")
        .select("stamps_delta")
        .eq("business_id", businessId)
        .gt("stamps_delta", 0),
    ]);
    customersCount = customersFallback ?? 0;
    redemptionsCount = redemptionsFallback ?? 0;
    totalStampsAwarded = (stampTotals ?? []).reduce(
      (sum, row) => sum + (row.stamps_delta || 0),
      0
    );
  }

  let customerQuery = admin
    .from("customer_cards")
    .select(
      "id, card_code, public_token, stamp_balance, points_balance, lifetime_stamps, created_at, customers!inner(id, full_name, email, phone)"
    )
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(25);

  if (search) {
    const safeSearch = search.replace(/[(),.%\\]/g, "");
    if (safeSearch) {
      customerQuery = customerQuery.or(
        `card_code.ilike.%${safeSearch}%,customers.full_name.ilike.%${safeSearch}%,customers.email.ilike.%${safeSearch}%`
      );
    }
  }

  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const [{ data: customers }, { count: repeatCustomers }, { data: recent30dRows }] =
    await Promise.all([
      customerQuery,
      admin
        .from("customer_cards")
        .select("*", { count: "exact", head: true })
        .eq("business_id", businessId)
        .gte("lifetime_stamps", 2),
      admin
        .from("loyalty_transactions")
        .select("customer_card_id")
        .eq("business_id", businessId)
        .gte("created_at", since30d)
        .limit(1000),
    ]);

  const activeLast30Days = new Set(
    (recent30dRows ?? []).map((r) => r.customer_card_id)
  ).size;

  return NextResponse.json(
    {
      membership: auth.membership,
      business,
      location: location ?? null,
      metrics: {
        totalCustomers: customersCount,
        totalStampsAwarded,
        totalRewardsRedeemed: redemptionsCount,
        repeatCustomers: repeatCustomers ?? 0,
        activeLast30Days,
      },
      recentActivity: recentActivity ?? [],
      customers: customers ?? [],
      program,
      template,
      staff: staff ?? [],
    },
    { headers: noStoreHeaders }
  );
}
