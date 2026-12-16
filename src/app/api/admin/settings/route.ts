import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { garantiConfig } from "@/lib/garanti";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Admin Ayarlar sayfası için TAM ayar satırı (SMTP şifresi, Kargonomi token vb.
// dahil). settings tablosunun gizli kolonları anon/authenticated rollerine
// kapalı (migration 20260926000001) → yalnız admin, sunucu üzerinden okur.
async function requireAdmin(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return { error: NextResponse.json({ error: "Oturum bulunamadı, lütfen tekrar giriş yap." }, { status: 401 }) };
  const supabase = createAdminClient();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if ((profile as any)?.role !== "admin") return { error: NextResponse.json({ error: "Yetkisiz" }, { status: 403 }) };
  return { supabase };
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { supabase } = auth;

  const { data, error } = await (supabase as any)
    .from("settings").select("*").order("id", { ascending: true }).limit(1);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Kart ödemesi: anahtarlar sunucuda (.env) — panel yalnız var mı / test mi canlı mı bilgisini görür (anahtar dönmez)
  const iyzico = {
    configured: !!(process.env.IYZICO_API_KEY && process.env.IYZICO_SECRET_KEY),
    sandbox: !/^https:\/\/api\.iyzipay\.com/.test(process.env.IYZICO_BASE_URL ?? "https://sandbox-api.iyzipay.com"),
  };
  // Telegram ayarları burada dönmez: token tarayıcıya hiç gitmez, ayarlar sayfasının genel "Kaydet"i de
  // Telegram kartının değiştirdiğini eski değerle ezmesin (yönetimi /api/admin/telegram)
  const row = data?.[0] ? { ...data[0] } : null;
  // Basit Kargo da aynı: token / webhook anahtarı yalnız /api/admin/basitkargo üzerinden
  if (row) for (const k of Object.keys(row)) if (k.startsWith("telegram_") || k.startsWith("basitkargo_")) delete row[k];
  // Garanti sanal POS (2026-12-16): şifreler / mağaza anahtarı sunucuda — panel yalnız tanımlı mı, test mi canlı mı görür
  const g = garantiConfig();
  const garanti = { configured: !!g, sandbox: g ? g.mode !== "PROD" : true, refund: !!(g && g.refundPassword), inquiry: !!(g && g.authPassword) };
  return NextResponse.json({ ok: true, settings: row, iyzico, garanti });
}

// Kaydet: güncellenecek satırı SUNUCU bulur (istemciden gelen id'ye güvenilmez).
// Tek satırlık ayar deseni: satır varsa güncelle, yoksa oluştur.
export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if ("error" in auth) return auth.error;
  const { supabase } = auth;

  const body = (await req.json().catch(() => ({}))) as { settings?: Record<string, unknown> };
  const payload: Record<string, unknown> = { ...(body.settings || {}) };
  delete payload.id;
  delete payload.created_at;
  payload.updated_at = new Date().toISOString();

  const { data: rows } = await (supabase as any).from("settings").select("id").limit(1);
  const hasRow = !!rows?.length;

  // Tek-satır deseni: (yanlışlıkla birden fazla satır oluşmuşsa bile) TÜM satırlar
  // aynı değeri alır → hangi okuyucu hangi satırı seçerse seçsin tutarlı kalır.
  const { error } = hasRow
    ? await (supabase as any).from("settings").update(payload).not("id", "is", null)
    : await (supabase as any).from("settings").insert(payload);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
