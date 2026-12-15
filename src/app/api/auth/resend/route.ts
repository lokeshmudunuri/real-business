import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicOrigin } from "@/lib/http/public-origin";
import { isSupabaseConfigured } from "@/lib/env";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";

const resendSchema = z.object({
  email: z.string().trim().email(),
});

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`resend:${ip}`, 5, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many resend requests. Please wait a minute." },
      { status: 429 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Email verification is only used in Supabase mode." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = resendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid email required" }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const origin = getPublicOrigin(req);
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data.email.toLowerCase(),
    options: {
      emailRedirectTo: `${origin}/auth/callback?next=/dashboard`,
    },
  });

  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("rate limit") || msg.includes("too many")) {
      return NextResponse.json(
        { error: "Verification emails are temporarily rate limited. Please try again later." },
        { status: 429, headers: { "Retry-After": "300" } }
      );
    }
    return NextResponse.json(
      { error: "Could not resend the verification email. Please try again." },
      { status: 400 }
    );
  }

  return NextResponse.json({ ok: true });
}
