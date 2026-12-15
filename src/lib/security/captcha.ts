/**
 * Optional Cloudflare Turnstile backend verification.
 * Enforced automatically when TURNSTILE_SECRET_KEY is configured in the environment.
 */
export function isTurnstileConfigured(): boolean {
  return Boolean(process.env.TURNSTILE_SECRET_KEY);
}

export async function verifyTurnstileIfConfigured(
  token: string | undefined | null,
  remoteIp?: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    return { ok: true };
  }
  if (!token || token.trim().length < 10) {
    return { ok: false, error: "Verification challenge required." };
  }

  try {
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", token.trim());
    if (remoteIp) form.set("remoteip", remoteIp);

    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      }
    );
    if (!res.ok) {
      return { ok: false, error: "Verification service unavailable." };
    }
    const data = (await res.json()) as { success?: boolean };
    if (!data.success) {
      return { ok: false, error: "Verification challenge failed." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Verification service error." };
  }
}
