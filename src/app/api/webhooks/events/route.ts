import { NextRequest, NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/security/webhook";
import { logEvent } from "@/lib/logger";

export async function POST(req: NextRequest) {
  const secret = process.env.WEBHOOK_SIGNING_SECRET || "";
  if (!secret || secret.length < 16) {
    return NextResponse.json(
      { error: "Webhook signing secret is not configured." },
      { status: 501 }
    );
  }

  const rawBody = await req.text();
  const sigHeader = req.headers.get("x-stampcraft-signature");
  const check = verifyWebhookSignature({
    rawBody,
    header: sigHeader,
    secret,
  });

  if (!check.ok) {
    logEvent("warn", "webhook.signature_rejected", { reason: check.reason });
    return NextResponse.json({ error: check.reason }, { status: 401 });
  }

  let eventType = "unknown";
  try {
    const parsed = JSON.parse(rawBody) as { type?: string };
    if (parsed?.type) eventType = parsed.type;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  logEvent("info", "webhook.verified", {
    eventType,
    timestamp: check.timestamp,
  });

  return NextResponse.json({ ok: true, received: true, eventType });
}
