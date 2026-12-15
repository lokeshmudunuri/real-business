import { createHmac, randomInt, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";
import {
  getQrTokenSecret,
  getResendConfig,
  isResendConfigured,
  isSupabaseConfigured,
} from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLocalDb, hashPassword } from "@/lib/db/local-sqlite";
import { logEvent } from "@/lib/logger";

const OTP_COOKIE = "sc_otp_challenge";
const OTP_TTL_SECONDS = 600; // 10 minutes

const sendSchema = z.object({
  action: z.literal("send"),
  email: z.string().trim().email(),
  purpose: z.enum(["register", "reset"]).default("reset"),
});

const verifyResetSchema = z.object({
  action: z.literal("verify_and_reset"),
  email: z.string().trim().email(),
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit verification code"),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(128),
});

function signChallenge(payload: {
  email: string;
  purpose: string;
  codeHash: string;
  exp: number;
}): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getQrTokenSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyChallenge(token: string): {
  email: string;
  purpose: string;
  codeHash: string;
  exp: number;
} | null {
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const expectedSig = createHmac("sha256", getQrTokenSecret())
    .update(encoded)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (typeof parsed.exp !== "number" || Date.now() / 1000 > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function hashOtpCode(email: string, code: string): string {
  return createHmac("sha256", getQrTokenSecret())
    .update(`otp:${email.toLowerCase()}:${code}`)
    .digest("hex");
}

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`otp:${getClientIp(req)}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many verification requests. Please wait a minute." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const sendParsed = sendSchema.safeParse(body);
  if (sendParsed.success) {
    const email = sendParsed.data.email.toLowerCase();
    const code = String(randomInt(100000, 1000000));
    const codeHash = hashOtpCode(email, code);
    const exp = Math.floor(Date.now() / 1000) + OTP_TTL_SECONDS;
    const cookieVal = signChallenge({
      email,
      purpose: sendParsed.data.purpose,
      codeHash,
      exp,
    });

    let deliveredVia: "resend" | "not_configured" = "not_configured";
    if (isResendConfigured()) {
      const { apiKey, fromEmail } = getResendConfig();
      const emailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [email],
          subject: "Your StampCraft verification code",
          text: `Your StampCraft verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not request it, ignore this email.`,
        }),
      });
      if (!emailRes.ok) {
        logEvent("warn", "auth.otp_email_failed", { status: emailRes.status });
        return NextResponse.json(
          { error: "Could not send verification email. Check email configuration." },
          { status: 502 }
        );
      }
      deliveredVia = "resend";
    }

    const res = NextResponse.json({
      ok: true,
      deliveredVia,
      message:
        deliveredVia === "resend"
          ? "A 6-digit verification code has been sent to your email."
          : "Verification code generated, but RESEND_API_KEY is not configured to send external emails.",
    });
    res.cookies.set(OTP_COOKIE, cookieVal, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: OTP_TTL_SECONDS,
    });
    return res;
  }

  const resetParsed = verifyResetSchema.safeParse(body);
  if (!resetParsed.success) {
    return NextResponse.json(
      { error: resetParsed.error.issues[0]?.message || "Invalid request" },
      { status: 400 }
    );
  }

  const cookieToken = req.cookies.get(OTP_COOKIE)?.value;
  if (!cookieToken) {
    return NextResponse.json(
      { error: "No active verification code found. Request a new code." },
      { status: 400 }
    );
  }

  const challenge = verifyChallenge(cookieToken);
  const email = resetParsed.data.email.toLowerCase();
  const verifyRl = await checkRateLimit(`otp:verify:${email}`, 5, OTP_TTL_SECONDS * 1000);
  if (!verifyRl.allowed) {
    const res = NextResponse.json(
      { error: "Too many failed verification attempts. Request a new code." },
      { status: 429 }
    );
    res.cookies.delete(OTP_COOKIE);
    return res;
  }
  if (!challenge || challenge.email !== email || challenge.purpose !== "reset") {
    const res = NextResponse.json(
      { error: "Verification code expired or does not match request." },
      { status: 400 }
    );
    res.cookies.delete(OTP_COOKIE);
    return res;
  }

  const providedHash = Buffer.from(hashOtpCode(email, resetParsed.data.code), "hex");
  const expectedHash = Buffer.from(challenge.codeHash, "hex");
  if (
    providedHash.length !== expectedHash.length ||
    !timingSafeEqual(providedHash, expectedHash)
  ) {
    const res = NextResponse.json(
      { error: "Invalid verification code. Please request a new code." },
      { status: 400 }
    );
    res.cookies.delete(OTP_COOKIE);
    return res;
  }

  if (!isSupabaseConfigured()) {
    const db = getLocalDb();
    const user = db
      .prepare("SELECT id FROM local_users WHERE email = ?")
      .get(email) as { id: string } | undefined;
    if (!user) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }
    db.prepare("UPDATE local_users SET password_hash = ? WHERE id = ?").run(
      hashPassword(resetParsed.data.newPassword),
      user.id
    );
  } else {
    const admin = createSupabaseAdminClient();
    let matched: { id: string; email?: string } | undefined;
    for (let page = 1; page <= 20; page++) {
      const { data: listData, error: listErr } = await admin.auth.admin.listUsers({
        page,
        perPage: 1000,
      });
      if (listErr) {
        return NextResponse.json({ error: "Could not look up account." }, { status: 500 });
      }
      const users = listData?.users ?? [];
      matched = users.find((u) => u.email?.toLowerCase() === email);
      if (matched || users.length < 1000) break;
    }
    if (!matched) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }
    const { error: updErr } = await admin.auth.admin.updateUserById(matched.id, {
      password: resetParsed.data.newPassword,
      email_confirm: true,
    });
    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 400 });
    }
  }

  const res = NextResponse.json({
    ok: true,
    message: "Password updated successfully. You can now sign in.",
  });
  res.cookies.delete(OTP_COOKIE);
  return res;
}
