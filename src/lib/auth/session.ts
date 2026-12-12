import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { getQrTokenSecret } from "@/lib/env";

export const LOCAL_SESSION_COOKIE = "sc_session";

interface SessionPayload {
  userId: string;
  email: string;
  exp: number;
}

function sign(data: string): string {
  return createHmac("sha256", getQrTokenSecret()).update(data).digest("base64url");
}

export function createSessionToken(userId: string, email: string): string {
  const payload: SessionPayload = {
    userId,
    email: email.toLowerCase(),
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7, // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${sign(encoded)}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expected = sign(encoded);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SessionPayload;
    if (!parsed?.userId || !parsed?.email || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getLocalSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(LOCAL_SESSION_COOKIE)?.value;
  if (!raw) return null;
  return verifySessionToken(raw);
}
