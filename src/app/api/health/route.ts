import { NextResponse } from "next/server";
import { connection } from "next/server";
import {
  isGoogleWalletConfigured,
  isSupabaseConfigured,
} from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb } from "@/lib/db/local-sqlite";
import { logEvent } from "@/lib/logger";

export async function GET() {
  await connection();

  const envCheck = {
    supabaseUrl: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    supabaseAnonKey: Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    supabaseServiceRole: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
    qrTokenSecret: Boolean(
      process.env.QR_TOKEN_SECRET && process.env.QR_TOKEN_SECRET.length >= 16
    ),
  };

  const integrations = {
    googleWallet: isGoogleWalletConfigured() ? "configured" : "not_configured",
    // PassKit JSON can be built, but a signed .pkpass archive cannot yet.
    appleWallet: "not_implemented",
    umamiAnalytics: process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID
      ? "configured"
      : "not_configured",
  };

  const headers = {
    "Cache-Control": "no-store, no-cache, must-revalidate",
  };

  try {
    if (isSupabaseConfigured()) {
      const admin = createSupabaseAdminClient();
      const { error } = await admin.from("businesses").select("id").limit(1);
      if (error) {
        logEvent("error", "healthcheck.supabase_failed", {
          code: error.code,
          message: error.message,
        });
        return NextResponse.json(
          {
            ok: false,
            app: "available",
            database: { provider: "supabase", connected: false, code: error.code },
            environment: envCheck,
            integrations,
            error: "Database query failed",
          },
          { status: 503, headers }
        );
      }
      return NextResponse.json(
        {
          ok: true,
          app: "available",
          database: { provider: "supabase", connected: true },
          environment: envCheck,
          integrations,
        },
        { headers }
      );
    }

    const db = getLocalDb();
    db.prepare("SELECT 1 as ok").get();
    return NextResponse.json(
      {
        ok: true,
        app: "available",
        database: { provider: "local_sqlite", connected: true },
        environment: envCheck,
        integrations,
      },
      { headers }
    );
  } catch (err) {
    logEvent("error", "healthcheck.failed", {
      message: err instanceof Error ? err.message : "Unknown error",
    });
    return NextResponse.json(
      {
        ok: false,
        app: "available",
        database: { provider: "unknown", connected: false },
        environment: envCheck,
        integrations,
        error: "Health check failed",
      },
      { status: 503, headers }
    );
  }
}
