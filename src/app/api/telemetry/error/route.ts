import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";
import { logEvent } from "@/lib/logger";

const errorSchema = z.object({
  message: z.string().trim().min(1).max(400),
  digest: z.string().trim().max(120).nullable().optional(),
  path: z.string().trim().max(200).optional(),
});

export async function POST(req: NextRequest) {
  const rl = await checkRateLimit(`telemetry:${getClientIp(req)}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  logEvent("error", "client.runtime_error", {
    message: parsed.data.message,
    digest: parsed.data.digest ?? undefined,
    path: parsed.data.path ?? "/",
  });

  return NextResponse.json({ ok: true });
}
