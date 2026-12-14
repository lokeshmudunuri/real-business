import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";

const placesQuerySchema = z.object({
  query: z.string().trim().min(2).max(120),
});

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = await checkRateLimit(`places:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ places: [] }, { status: 429 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ places: [] }, { status: 400 });
  }

  const parsed = placesQuerySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ places: [] }, { status: 400 });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(
      parsed.data.query
    )}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "StampCraft-Loyalty/1.0",
        Accept: "application/json",
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      return NextResponse.json({ places: [] });
    }

    const items = (await res.json()) as Array<{
      display_name: string;
      name?: string;
      lat: string;
      lon: string;
    }>;

    const places = items.map((item) => ({
      name: item.name || item.display_name.split(",")[0] || parsed.data.query,
      address: item.display_name,
      latitude: Number.parseFloat(item.lat),
      longitude: Number.parseFloat(item.lon),
    }));

    return NextResponse.json({ places });
  } catch {
    return NextResponse.json({ places: [] });
  }
}
