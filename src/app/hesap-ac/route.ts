/* eslint-disable @typescript-eslint/no-explicit-any */
// HOŞ GELDİN BAĞLANTISI (kullanıcı 2026-12-01) — src/lib/welcome-legacy.ts. E-postadaki kalıcı bağlantı (45 gün):
// tıklanınca şifresi yoksa O AN yeni "şifre belirle" bağlantısı üretilir (Supabase kurtarma bağlantısı ~1 saat geçerli,
// e-posta günler sonra açılabilir); şifresi varsa giriş sayfası. Bozuk / süresi geçmiş → giriş sayfası ("Şifremi unuttum").
// "Şifremi unuttum" akışı değişmedi (1 saatlik bağlantı).
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { verifyWelcomeToken } from "@/lib/welcome-legacy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const site = (process.env.NEXT_PUBLIC_SITE_URL || url.origin).replace(/\/$/, "");
  // Reklam / e-posta ölçümü bozulmasın: utm_* parametreleri yönlendirmede taşınır
  const utm = [...url.searchParams.entries()].filter(([k]) => k.startsWith("utm_")).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const withUtm = (path: string) => `${site}${path}${utm ? `${path.includes("?") ? "&" : "?"}${utm}` : ""}`;

  const uid = verifyWelcomeToken(url.searchParams.get("t") || "");
  if (!uid) return NextResponse.redirect(withUtm("/login?hosgeldin=gecersiz"), 302);

  const sb = createAdminClient() as any;
  const { data: prof } = await sb.from("profiles").select("email, deleted_at").eq("id", uid).maybeSingle();
  if (!prof?.email || prof.deleted_at) return NextResponse.redirect(withUtm("/login"), 302);
  const { data: state } = await sb.rpc("account_password_state", { p_email: prof.email });
  if (state === "password") return NextResponse.redirect(withUtm(`/login?redirect=${encodeURIComponent("/account")}&hosgeldin=1`), 302);

  const { data: link, error } = await sb.auth.admin.generateLink({ type: "recovery", email: prof.email, options: { redirectTo: `${site}/sifre-belirle` } });
  const hashed = (link as any)?.properties?.hashed_token;
  if (error || !hashed) return NextResponse.redirect(withUtm("/login?hosgeldin=gecersiz"), 302);
  return NextResponse.redirect(withUtm(`/sifre-belirle?token_hash=${hashed}&type=recovery&hosgeldin=1`), 302);
}
