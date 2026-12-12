import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth/session";

export async function POST() {
  if (!isSupabaseConfigured()) {
    const res = NextResponse.json({ ok: true });
    res.cookies.delete(LOCAL_SESSION_COOKIE);
    return res;
  }

  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  return NextResponse.json({ ok: true });
}
