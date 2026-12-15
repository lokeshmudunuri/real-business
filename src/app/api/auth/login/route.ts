import { NextRequest, NextResponse } from "next/server";
import { loginSchema } from "@/domains/identity/schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getLocalDb, verifyPassword } from "@/lib/db/local-sqlite";
import { createSessionToken, LOCAL_SESSION_COOKIE } from "@/lib/auth/session";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`login:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: { message: "Too many sign-in attempts. Please wait a minute." } },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: { message: "Invalid JSON payload" } }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { message: parsed.error.issues[0]?.message || "Invalid credentials" } },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase();
  const acctRl = await checkRateLimit(`login:acct:${email}`, 10, 60_000);
  if (!acctRl.allowed) {
    return NextResponse.json(
      { error: { message: "Too many sign-in attempts for this account. Please wait a minute." } },
      { status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" } }
    );
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const user = db
      .prepare("SELECT id, email, password_hash FROM local_users WHERE email = ?")
      .get(email) as { id: string; email: string; password_hash: string } | undefined;

    if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
      return NextResponse.json(
        { error: { message: "Invalid email or password" } },
        { status: 401 }
      );
    }

    const res = NextResponse.json(
      {
        ok: true,
        user: { id: user.id, email: user.email },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    res.cookies.set(LOCAL_SESSION_COOKIE, createSessionToken(user.id, user.email), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    return NextResponse.json(
      { error: { message: error?.message || "Invalid email or password" } },
      { status: 401 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      user: {
        id: data.user.id,
        email: data.user.email,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
