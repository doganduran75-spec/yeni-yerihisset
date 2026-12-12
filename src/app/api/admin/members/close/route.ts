import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { closeAccount } from "@/lib/account-close";

/* eslint-disable @typescript-eslint/no-explicit-any */

// SİPARİŞİ OLAN HESABI KAPAT — yalnız yönetici (kullanıcı 2026-12-12: "bazı mail adreslerini silmek istiyorum ama üye
// sayfasından silemiyorum"). Üyeler › Seçilenleri sil, siparişi olanı atlar (admin_delete_members); onlar için bu uç:
// müşterinin "hesabımı sil"iyle aynı yumuşak kapatma (src/lib/account-close.ts) — siparişler kalır, e-posta gitmez.
//   POST { ids: uuid[] }  →  { closed, skipped: [{ email, reason }] }
export async function POST(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const sb = createAdminClient() as any;
  const { data: me } = await sb.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Yetkisiz" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body?.ids) ? [...new Set((body.ids as unknown[]).map(String))] : [];
  if (!ids.length || ids.length > 200 || ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
    return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  }
  const { data: rows } = await sb.from("profiles").select("id, email, role, deleted_at").in("id", ids);
  let closed = 0;
  const skipped: { email: string; reason: string }[] = [];
  for (const p of (rows as any[]) || []) {
    if (p.id === user.id || p.role === "admin") { skipped.push({ email: p.email, reason: "yönetici hesabı" }); continue; }
    if (p.deleted_at) { skipped.push({ email: p.email, reason: "zaten kapalı" }); continue; }
    try { await closeAccount(sb, p.id); closed++; } catch (e: any) { skipped.push({ email: p.email, reason: e?.message || "hata" }); }
  }
  return NextResponse.json({ closed, skipped });
}
