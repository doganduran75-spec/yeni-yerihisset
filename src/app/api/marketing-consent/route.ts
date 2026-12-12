import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { setMarketingConsent, verifyConsentToken, verifyContactConsentToken, CLIENT_SOURCES, LINK_SOURCES, type ConsentSource } from "@/lib/marketing-consent";
import { rateLimited, clientIp, TOO_MANY } from "@/lib/rate-limit";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Kampanya e-postası izni — ver / geri al / durumu oku.
//   GET  ?t=<token>                 → { granted, email (maskeli) }   (e-postadaki bağlantı sayfası)
//   POST { granted, t? }            → t varsa e-posta bağlantısıyla (giriş gerekmez), yoksa oturumdaki üye
//   POST { granted: true, orderId } → sipariş tamam ekranı (misafir de): yalnız İZİN VERME, sipariş son 2 saatte verilmişse
//   src: hangi ekran (CLIENT_SOURCES / LINK_SOURCES) — 10 günlük karşılaştırma için kayda yazılır (2026-12-12)
const ORDER_WINDOW_MS = 2 * 3600_000;
const mask = (e?: string | null) => {
  if (!e) return null;
  const [u, d] = e.split("@");
  return d ? `${u.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}` : null;
};

async function resolveUser(req: NextRequest, token?: string | null): Promise<{ userId: string | null; viaLink: boolean }> {
  if (token) return { userId: verifyConsentToken(token), viaLink: true };
  const user = await getAuthUserFromRequest(req);
  return { userId: user?.id ?? null, viaLink: false };
}

export async function GET(req: NextRequest) {
  if (rateLimited("marketing-consent", clientIp(req), 60, 600000)) return NextResponse.json(TOO_MANY, { status: 429 });
  const tq = new URL(req.url).searchParams.get("t");
  // Üye olmayan kişi (bülten abonesi): "c." önekli bağlantı
  const contactId = tq ? verifyContactConsentToken(tq) : null;
  if (contactId) {
    const { data: c } = await (createAdminClient() as any).from("contacts").select("email, marketing_consent").eq("id", contactId).maybeSingle();
    if (!c) return NextResponse.json({ error: "Bağlantı geçersiz" }, { status: 400 });
    return NextResponse.json({ ok: true, granted: !!c.marketing_consent, email: mask(c.email) });
  }
  const { userId } = await resolveUser(req, tq);
  if (!userId) return NextResponse.json({ error: "Bağlantı geçersiz" }, { status: 400 });
  const { data: p } = await (createAdminClient() as any).from("profiles").select("email, marketing_consent").eq("id", userId).maybeSingle();
  if (!p) return NextResponse.json({ error: "Bağlantı geçersiz" }, { status: 400 });
  return NextResponse.json({ ok: true, granted: !!p.marketing_consent, email: mask(p.email) });
}

export async function POST(req: NextRequest) {
  if (rateLimited("marketing-consent", clientIp(req), 60, 600000)) return NextResponse.json(TOO_MANY, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { granted?: unknown; t?: string; src?: string; orderId?: string };
  if (typeof body.granted !== "boolean") return NextResponse.json({ error: "granted gerekli" }, { status: 400 });
  const contactId = body.t ? verifyContactConsentToken(body.t) : null;
  if (contactId) {
    const now = new Date().toISOString();
    const sb = createAdminClient() as any;
    const { data: before } = await sb.from("contacts").select("email, marketing_consent").eq("id", contactId).maybeSingle();
    const { error } = await sb.from("contacts").update(body.granted
      ? { marketing_consent: true, marketing_consent_at: now, marketing_opt_out_at: null }
      : { marketing_consent: false, marketing_opt_out_at: now }).eq("id", contactId);
    if (error) return NextResponse.json({ error: "Kaydedilemedi" }, { status: 500 });
    // Bülten çift onayı (güvenlik 2026-11-16): izin bu bağlantıyla İLK kez verildiyse hoş geldin e-postası şimdi gider
    if (body.granted && before && !before.marketing_consent && before.email) {
      const { sendNewsletterWelcome } = await import("@/lib/newsletter");
      await sendNewsletterWelcome(contactId, before.email).catch(() => null);
    }
    return NextResponse.json({ ok: true, granted: body.granted });
  }
  // Sipariş tamam ekranı: siparişin kimliği yalnız sipariş sonrası yönlendirmede verilir (/api/orders/summary ile aynı ilke)
  if (body.orderId && !body.t) {
    if (body.granted !== true || !/^[0-9a-f-]{36}$/i.test(body.orderId)) return NextResponse.json({ error: "Geçersiz" }, { status: 400 });
    const { data: o } = await (createAdminClient() as any).from("orders").select("user_id, created_at").eq("id", body.orderId).maybeSingle();
    if (!o?.user_id || Date.now() - new Date(o.created_at).getTime() > ORDER_WINDOW_MS) return NextResponse.json({ error: "Geçersiz" }, { status: 400 });
    const r = await setMarketingConsent(o.user_id, true, "order_done");
    if (!r.ok) return NextResponse.json({ error: "Kaydedilemedi" }, { status: 500 });
    return NextResponse.json({ ok: true, granted: true });
  }
  const { userId, viaLink } = await resolveUser(req, body.t);
  if (!userId) return NextResponse.json({ error: viaLink ? "Bağlantı geçersiz" : "Giriş yapmalısınız" }, { status: viaLink ? 400 : 401 });
  const src = String(body.src || "") as ConsentSource;
  const source: ConsentSource = viaLink ? (LINK_SOURCES.has(src) ? src : "email_link") : (CLIENT_SOURCES.has(src) ? src : "account");
  const r = await setMarketingConsent(userId, body.granted, body.granted ? source : (viaLink ? "email_link" : "account"));
  if (!r.ok) return NextResponse.json({ error: "Kaydedilemedi" }, { status: 500 });
  return NextResponse.json({ ok: true, granted: body.granted });
}
