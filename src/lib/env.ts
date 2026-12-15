export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const configured = Boolean(
    url &&
      anonKey &&
      serviceKey &&
      !url.includes("your-project.supabase.co") &&
      !anonKey.includes("your-anon-key")
  );

  if (!configured) {
    const isHostedProd =
      process.env.VERCEL === "1" ||
      (process.env.NODE_ENV === "production" &&
        process.env.ALLOW_LOCAL_SQLITE !== "true");
    if (isHostedProd) {
      throw new Error(
        "Supabase configuration is required in production. Refusing to fall back to local SQLite."
      );
    }
  }

  return configured;
}

export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY environment variables."
    );
  }
  return { url, anonKey };
}

export function getSupabaseServiceRoleKey(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY environment variable.");
  }
  return key;
}

export function getQrTokenSecret(): string {
  const secret = process.env.QR_TOKEN_SECRET;
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("QR_TOKEN_SECRET must be set to at least 16 characters in production.");
  }
  return "dev-only-insecure-qr-secret-change-me";
}

export function getAppUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
}

export function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isAppleWalletConfigured(): boolean {
  return Boolean(
    process.env.APPLE_WALLET_PASS_TYPE_ID &&
      process.env.APPLE_WALLET_TEAM_ID &&
      process.env.APPLE_WALLET_CERT_PEM_BASE64 &&
      process.env.APPLE_WALLET_KEY_PEM_BASE64 &&
      process.env.APPLE_WALLET_WWDR_PEM_BASE64
  );
}

export function isGoogleWalletConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_WALLET_ISSUER_ID &&
      process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL &&
      process.env.GOOGLE_WALLET_PRIVATE_KEY
  );
}

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
}

export function getResendConfig() {
  return {
    apiKey: process.env.RESEND_API_KEY || "",
    fromEmail: process.env.RESEND_FROM_EMAIL || "",
  };
}
