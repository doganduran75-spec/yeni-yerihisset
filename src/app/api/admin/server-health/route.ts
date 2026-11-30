import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { getServerHealth, getServerHistory } from "@/lib/server-health";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Dashboard "Sunucu Sağlığı" kartı — yalnız admin.
export async function GET(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const sb = createAdminClient() as any;
  const { data: me } = await sb.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Yetkisiz" }, { status: 403 });
  try {
    // Son 24 saat (grafik + uyarılar + site hataları); okunamazsa kart yine çalışır
    const [health, history] = await Promise.all([getServerHealth(sb), getServerHistory(sb).catch(() => null)]);
    return NextResponse.json({ ok: true, ...health, history });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Okunamadı" }, { status: 500 });
  }
}
