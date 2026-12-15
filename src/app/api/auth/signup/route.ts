import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { signupSchema } from "@/domains/identity/schema";
import {
  DEFAULT_CARD_CONFIG,
  categoryDefaultIcon,
} from "@/domains/card_templates/schema";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { verifyTurnstileIfConfigured } from "@/lib/security/captcha";
import { getClientIp } from "@/lib/security/client-ip";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getLocalDb, hashPassword, newUuid } from "@/lib/db/local-sqlite";
import { createSessionToken, LOCAL_SESSION_COOKIE } from "@/lib/auth/session";
import { createSignedQrToken } from "@/lib/security/qr-token";
import { logEvent } from "@/lib/logger";
import { getPublicOrigin } from "@/lib/http/public-origin";
import { ensureQrAsset } from "@/lib/qr/asset-store";

function slugifyBusinessName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "business"}-${suffix}`;
}

function mapSignupAuthError(rawMessage: string): {
  message: string;
  status: number;
  retryAfter?: number;
} {
  const msg = rawMessage.toLowerCase();
  if (msg.includes("rate limit") || msg.includes("too many")) {
    return {
      message:
        "Account emails are temporarily unavailable because the email service limit was reached. Please try again in a little while.",
      status: 503,
      retryAfter: 300,
    };
  }
  if (msg.includes("already") || msg.includes("registered")) {
    return { message: "An account with this email already exists.", status: 409 };
  }
  if (msg.includes("email") && (msg.includes("invalid") || msg.includes("valid"))) {
    return {
      message: "Please use a valid, deliverable email address.",
      status: 400,
    };
  }
  if (msg.includes("password")) {
    return {
      message: "Please choose a stronger password (at least 8 characters).",
      status: 400,
    };
  }
  return { message: "Could not create your account. Please try again.", status: 400 };
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`signup:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { message: "Too many signup attempts. Please wait a minute." } },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { message: "Invalid JSON payload" } },
      { status: 400 }
    );
  }

  const captcha = await verifyTurnstileIfConfigured(
    typeof body === "object" && body !== null
      ? (body as { turnstileToken?: string }).turnstileToken
      : undefined,
    ip
  );
  if (!captcha.ok) {
    return NextResponse.json(
      { error: { message: captcha.error } },
      { status: 403 }
    );
  }

  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return NextResponse.json(
      {
        error: {
          field: firstIssue?.path[0]?.toString(),
          message: firstIssue?.message || "Invalid signup details",
        },
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const normalizedEmail = data.email.toLowerCase();
  const cardConfig = data.cardConfig ?? {
    ...DEFAULT_CARD_CONFIG,
    title: data.businessName,
    icon: categoryDefaultIcon(data.category),
  };

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const existing = db
      .prepare("SELECT id FROM local_users WHERE email = ?")
      .get(normalizedEmail) as { id: string } | undefined;

    if (existing) {
      return NextResponse.json(
        {
          error: {
            field: "email",
            message: "An account with this email already exists.",
          },
        },
        { status: 409 }
      );
    }

    const userId = newUuid();
    const businessId = newUuid();
    const programId = newUuid();
    const templateId = newUuid();
    const slug = slugifyBusinessName(data.businessName);
    const currency =
      data.timezone.includes("Kolkata") || data.timezone.includes("Calcutta")
        ? "INR"
        : "USD";

    db.exec("BEGIN IMMEDIATE;");
    try {
      db.prepare(
        "INSERT INTO local_users (id, email, password_hash, full_name) VALUES (?, ?, ?, ?)"
      ).run(userId, normalizedEmail, hashPassword(data.password), data.ownerName);

      db.prepare(
        "INSERT INTO businesses (id, slug, name, category, timezone, whatsapp, status) VALUES (?, ?, ?, ?, ?, ?, 'active')"
      ).run(
        businessId,
        slug,
        data.businessName,
        data.category,
        data.timezone,
        data.whatsapp || null
      );

      db.prepare(
        "INSERT INTO business_users (id, business_id, user_id, role, display_name, email, is_active) VALUES (?, ?, ?, 'owner', ?, ?, 1)"
      ).run(newUuid(), businessId, userId, data.ownerName, normalizedEmail);

      db.prepare(
        `INSERT INTO loyalty_programs (id, business_id, name, program_type, stamps_required, points_per_visit, points_reward_threshold, reward_title, reward_description, welcome_stamp, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        programId,
        businessId,
        cardConfig.title,
        cardConfig.cardType,
        cardConfig.stampCount,
        cardConfig.pointsPerVisit ?? 10,
        cardConfig.pointsRewardThreshold ?? 100,
        cardConfig.rewardTitle,
        cardConfig.rewardDescription || null,
        cardConfig.welcomeStamp ? 1 : 0
      );

      db.prepare(
        "INSERT INTO card_templates (id, business_id, program_id, schema_version, config, is_active) VALUES (?, ?, ?, ?, ?, 1)"
      ).run(
        templateId,
        businessId,
        programId,
        cardConfig.schemaVersion,
        JSON.stringify(cardConfig)
      );

      db.prepare(
        "INSERT INTO subscriptions (id, business_id, plan_code, status, free_stamps_limit, currency, amount_cents) VALUES (?, ?, 'starter_free', 'trialing', 100, ?, 0)"
      ).run(newUuid(), businessId, currency);

      db.prepare(
        "INSERT INTO business_locations (id, business_id, name, address, latitude, longitude, is_primary) VALUES (?, ?, ?, ?, ?, ?, 1)"
      ).run(
        newUuid(),
        businessId,
        data.location?.address ? data.location.address.slice(0, 120) : "Main Location",
        data.location?.address ?? null,
        data.location?.latitude ?? null,
        data.location?.longitude ?? null
      );

      const localPublicQr = randomBytes(12).toString("base64url");
      db.prepare(
        "INSERT INTO business_qr_codes (id, business_id, public_code, status, created_by) VALUES (?, ?, ?, 'active', ?)"
      ).run(newUuid(), businessId, localPublicQr, userId);

      db.prepare(
        "INSERT INTO audit_logs (id, business_id, actor_user_id, action, target_type, target_id, metadata) VALUES (?, ?, ?, 'business.created', 'business', ?, ?)"
      ).run(
        newUuid(),
        businessId,
        userId,
        businessId,
        JSON.stringify({ category: data.category, timezone: data.timezone })
      );

      if (data.attributionKey) {
        db.prepare(
          "UPDATE attribution_events SET business_id = ?, converted_at = datetime('now') WHERE attribution_key = ? AND business_id IS NULL"
        ).run(businessId, data.attributionKey);
      }

      db.exec("COMMIT;");
    } catch (err) {
      db.exec("ROLLBACK;");
      return NextResponse.json(
        {
          error: {
            message:
              err instanceof Error ? err.message : "Failed to create business workspace.",
          },
        },
        { status: 500 }
      );
    }

    const origin = getPublicOrigin(req);
    const enrollToken = createSignedQrToken({
      kind: "enroll",
      businessId,
      programId,
    });
    const enrollUrl = `${origin}/enroll?token=${encodeURIComponent(enrollToken)}`;
    const qr = await ensureQrAsset({
      businessId,
      kind: "enrollment",
      referenceId: programId,
      targetUrl: enrollUrl,
      reuseStoredTarget: () => false,
    });

    const res = NextResponse.json(
      {
        ok: true,
        businessId,
        businessSlug: slug,
        email: normalizedEmail,
        verificationRequired: false,
        enrollUrl: qr.targetUrl,
        qrUrl: qr.publicUrl,
        qrDataUrl: qr.publicUrl,
      },
      { status: 201 }
    );

    res.cookies.set(LOCAL_SESSION_COOKIE, createSessionToken(userId, normalizedEmail), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return res;
  }

  // Supabase mode: use auth.signUp so Supabase natively dispatches verification email (or returns session if Confirm Email is off)
  const supabase = await createSupabaseServerClient();
  const origin = getPublicOrigin(req);
  const { data: signUpData, error: authError } = await supabase.auth.signUp({
    email: normalizedEmail,
    password: data.password,
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=/dashboard`,
      data: {
        full_name: data.ownerName,
      },
    },
  });

  if (authError || !signUpData.user) {
    const msg = authError?.message || "Could not create account";
    const mapped = mapSignupAuthError(msg);
    logEvent("warn", "signup.supabase_auth_failed", { message: msg });
    return NextResponse.json(
      {
        error: {
          field: mapped.status === 409 ? "email" : undefined,
          message: mapped.message,
        },
      },
      {
        status: mapped.status,
        ...(mapped.retryAfter
          ? { headers: { "Retry-After": String(mapped.retryAfter) } }
          : {}),
      }
    );
  }

  // Supabase returns identities: [] when an existing confirmed email signs up again
  if (
    Array.isArray(signUpData.user.identities) &&
    signUpData.user.identities.length === 0
  ) {
    return NextResponse.json(
      {
        error: {
          field: "email",
          message: "An account with this email already exists. Please sign in.",
        },
      },
      { status: 409 }
    );
  }

  const admin = createSupabaseAdminClient();
  const userId = signUpData.user.id;
  const slug = slugifyBusinessName(data.businessName);

  const { data: business, error: bizError } = await admin
    .from("businesses")
    .insert({
      slug,
      name: data.businessName,
      category: data.category,
      timezone: data.timezone,
      whatsapp: data.whatsapp || null,
      status: "active",
    })
    .select("id, slug, name")
    .single();

  if (bizError || !business) {
    logEvent("error", "signup.business_insert_failed", {
      code: bizError?.code,
      message: bizError?.message,
    });
    await admin.auth.admin.deleteUser(userId);
    const isPermDenied = bizError?.code === "42501";
    return NextResponse.json(
      {
        error: {
          message: isPermDenied
            ? "Database permissions are not initialized (42501). Run supabase/migrations/202612120001_grants_and_features.sql in your Supabase SQL Editor."
            : "Failed to provision business workspace.",
        },
      },
      { status: 500 }
    );
  }

  const { error: memberError } = await admin.from("business_users").insert({
    business_id: business.id,
    user_id: userId,
    role: "owner",
    display_name: data.ownerName,
    email: normalizedEmail,
    is_active: true,
  });

  if (memberError) {
    logEvent("error", "signup.member_insert_failed", {
      code: memberError.code,
      message: memberError.message,
    });
    await admin.from("businesses").delete().eq("id", business.id);
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: { message: "Failed to assign business owner." } },
      { status: 500 }
    );
  }

  const publicQrCode = randomBytes(12).toString("base64url");
  const { data: qrRow, error: qrError } = await admin
    .from("business_qr_codes")
    .insert({
      business_id: business.id,
      public_code: publicQrCode,
      status: "active",
      created_by: userId,
    })
    .select("id")
    .single();

  if (qrError || !qrRow) {
    logEvent("error", "signup.qr_code_insert_failed", {
      code: qrError?.code,
      message: qrError?.message,
    });
    await admin.from("businesses").delete().eq("id", business.id);
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: { message: "Failed to provision the business QR code." } },
      { status: 500 }
    );
  }

  const { data: program, error: progError } = await admin
    .from("loyalty_programs")
    .insert({
      business_id: business.id,
      name: cardConfig.title,
      program_type: cardConfig.cardType,
      stamps_required: cardConfig.stampCount,
      points_per_visit: cardConfig.pointsPerVisit ?? 10,
      points_reward_threshold: cardConfig.pointsRewardThreshold ?? 100,
      reward_title: cardConfig.rewardTitle,
      reward_description: cardConfig.rewardDescription || null,
      welcome_stamp: cardConfig.welcomeStamp,
      is_active: true,
    })
    .select("id")
    .single();

  if (progError || !program) {
    logEvent("error", "signup.program_insert_failed", {
      code: progError?.code,
      message: progError?.message,
    });
    await admin.from("businesses").delete().eq("id", business.id);
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: { message: "Failed to provision the loyalty programme." } },
      { status: 500 }
    );
  }

  const { error: templateError } = await admin.from("card_templates").insert({
    business_id: business.id,
    program_id: program.id,
    schema_version: cardConfig.schemaVersion,
    config: cardConfig,
    is_active: true,
  });

  if (templateError) {
    logEvent("error", "signup.template_insert_failed", {
      code: templateError.code,
      message: templateError.message,
    });
    await admin.from("businesses").delete().eq("id", business.id);
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: { message: "Failed to provision the loyalty card design." } },
      { status: 500 }
    );
  }

  await Promise.all([
    admin.from("subscriptions").insert({
      business_id: business.id,
      plan_code: "starter_free",
      status: "trialing",
      free_stamps_limit: 100,
      currency: data.timezone.includes("Kolkata") || data.timezone.includes("Calcutta") ? "INR" : "USD",
      amount_cents: 0,
    }),
    admin.from("business_locations").insert({
      business_id: business.id,
      name: data.location?.address ? data.location.address.slice(0, 120) : "Main Location",
      address: data.location?.address ?? null,
      latitude: data.location?.latitude ?? null,
      longitude: data.location?.longitude ?? null,
      is_primary: true,
    }),
    admin.from("audit_logs").insert({
      business_id: business.id,
      actor_user_id: userId,
      action: "business.created",
      target_type: "business",
      target_id: business.id,
      metadata: { category: data.category, timezone: data.timezone },
    }),
  ]);

  if (data.attributionKey) {
    await admin
      .from("attribution_events")
      .update({
        business_id: business.id,
        converted_at: new Date().toISOString(),
      })
      .eq("attribution_key", data.attributionKey)
      .is("business_id", null);
  }

  const hasSession = Boolean(signUpData.session);
  const hubUrl = `${origin}/b/${encodeURIComponent(publicQrCode)}`;
  const enrollToken = createSignedQrToken({
    kind: "enroll",
    businessId: business.id,
    programId: program.id,
  });
  const enrollUrl = `${origin}/enroll?token=${encodeURIComponent(enrollToken)}`;

  const [hubQr, enrollmentQr] = hasSession
    ? await Promise.all([
        ensureQrAsset({
          businessId: business.id,
          kind: "hub",
          referenceId: qrRow.id,
          targetUrl: hubUrl,
          reuseStoredTarget: () => false,
        }),
        ensureQrAsset({
          businessId: business.id,
          kind: "enrollment",
          referenceId: program.id,
          targetUrl: enrollUrl,
          reuseStoredTarget: () => false,
        }),
      ])
    : [null, null];

  return NextResponse.json(
    {
      ok: true,
      businessId: business.id,
      businessSlug: slug,
      email: normalizedEmail,
      verificationRequired: !hasSession,
      ...(hasSession && hubQr && enrollmentQr
        ? {
            enrollUrl: enrollmentQr.targetUrl,
            qrUrl: enrollmentQr.publicUrl,
            qrDataUrl: enrollmentQr.publicUrl,
            hubUrl: hubQr.targetUrl,
            hubQrUrl: hubQr.publicUrl,
          }
        : {}),
    },
    { status: 201 }
  );
}
