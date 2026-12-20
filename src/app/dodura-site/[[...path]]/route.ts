import { NextRequest, NextResponse } from "next/server";
import { getDoduraData, type DoduraData } from "@/lib/dodura-site/data";
import { PATHS, T, type Lang } from "@/lib/dodura-site/i18n";
import { FAVICON, homePage, modelFromSlug, modelPage, notFoundPage, partnerPage, robotsTxt, sitemapXml, type Company } from "@/lib/dodura-site/render";
import { getCompany, waNumber } from "@/lib/static-pages";
import { createAdminClient } from "@/lib/supabase-admin";
import { rateLimited, clientIp } from "@/lib/rate-limit";
import { botVerdict, botResponse, logBotBlock } from "@/lib/bot-guard";
import { issuePowChallenge, verifyPow } from "@/lib/pow";
import { looksFakeBrowser } from "@/lib/bot-ua";
import { notifyPartnerRequest } from "@/lib/telegram";

// DODURA VİTRİN SİTESİ — dodura.com'un bütün sayfaları bu uçtan (kullanıcı 2026-12-20). src/proxy.ts o alan adına gelen isteği
// içeriden /dodura-site/<yol> olarak buraya verir; yerihisset.com'da bu yol kapalı. Sayfa düzeni (layout) YOK: route handler kendi
// HTML'ini döner → yerihisset menüsü, çerez kutusu, analitik / reklam kodları dodura.com'a girmez. Türkçe kökte, İngilizce /en.
// "Ürünlerimizi satmak ister misiniz?" formu (POST /satis-ortakligi, /en/become-a-retailer) → feedback tablosu (Talepler) + Telegram.
export const dynamic = "force-dynamic";

const HTML = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400" };

let companyCache: { at: number; c: Company } | null = null;
async function company(): Promise<Company> {
  if (companyCache && Date.now() - companyCache.at < 10 * 60 * 1000) return companyCache.c;
  const c = await getCompany();
  const out: Company = { title: c.title, address: c.address, email: c.email, whatsapp: c.whatsappButton ? waNumber(c.whatsapp) : null, whatsappHours: c.whatsappHours };
  companyCache = { at: Date.now(), c: out };
  return out;
}

const html = (body: string, status = 200) => new Response(body, { status, headers: status === 200 ? HTML : { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

function parse(path: string[]): { lang: Lang; parts: string[] } {
  const parts = path.map((p) => { try { return decodeURIComponent(p); } catch { return p; } }).filter(Boolean).map((p) => p.toLowerCase());
  if (parts[0] === "en") return { lang: "en", parts: parts.slice(1) };
  return { lang: "tr", parts };
}
const isPartner = (lang: Lang, parts: string[]) => `${lang === "en" ? "/en" : ""}/${parts.join("/")}` === PATHS.partner[lang];

export async function GET(req: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  const { lang, parts } = parse(path);
  const first = parts[0] || "";

  // Veri gerektirmeyen dosyalar
  if (lang === "tr" && first === "robots.txt") return new Response(robotsTxt(), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
  if (lang === "tr" && first === "favicon.svg") return new Response(FAVICON, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=604800" } });
  // Görünmez doğrulama bulmacası (src/lib/pow-core.ts) — başvuru formu gönderirken alır (aynı adres: dodura.com/pow)
  if (lang === "tr" && first === "pow" && parts.length === 1) {
    if (rateLimited("dodura-pow", clientIp(req), 60, 3600000)) return NextResponse.json({ error: "too many" }, { status: 429 });
    return NextResponse.json(issuePowChallenge(), { headers: { "Cache-Control": "no-store" } });
  }

  const c = await company();
  let d: DoduraData;
  try {
    d = await getDoduraData();
  } catch {
    return html(notFoundPage(c, lang, [], true), 503);
  }

  if (!parts.length) return html(homePage(d, c, lang));
  if (lang === "tr" && first === "sitemap.xml") return new Response(sitemapXml(d), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
  if (isPartner(lang, parts)) return html(partnerPage(d, c, lang));
  if (first === "model" && parts.length === 2) {
    const key = modelFromSlug(lang, parts[1]);
    const m = key && d.models.find((x) => x.key === key);
    if (m) {
      const color = req.nextUrl.searchParams.get(lang === "en" ? "color" : "renk") || req.nextUrl.searchParams.get("renk") || req.nextUrl.searchParams.get("color");
      return html(modelPage(d, m, c, lang, color));
    }
  }
  return html(notFoundPage(c, lang, d.models), 404);
}

// ── Satış ortaklığı başvurusu ──
// Kullanıcı 2026-12-20: "formlar otomatik dolduruluyor, önlem almayı unutma". Katmanlar (yerihisset bülten formuyla aynı):
// bal küpü + gönderim süresi (en az 5 sn) + anlamsız metin + görünmez doğrulama (e-postaya bağlı PoW) + düğmeye gerçekten
// basıldı mı (_s) + eski / sahte tarayıcı + IP başına saatte 3, günde 6 + aynı e-posta 24 saatte bir kez + bağlantı yığını.
// Bot → sahte başarı (öğrenmesin), hiçbir şey kaydedilmez / bildirilmez. Formdan kimseye e-posta GİTMEZ.
const MAIL_RE = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;
const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const recent = new Map<string, number>(); // e-posta → son başvuru (sunucu belleği; asıl tekrar kontrolü veritabanında)

export async function POST(req: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  const { lang, parts } = parse(path);
  if (!isPartner(lang, parts)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const tx = T[lang];
  const ip = clientIp(req);
  const tooMany = NextResponse.json({ error: lang === "en" ? "Too many attempts. Please try again later." : "Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar deneyin." }, { status: 429 });
  if (rateLimited("dodura-partner", ip, 3, 3600000) || rateLimited("dodura-partner-day", ip, 6, 86400000)) return tooMany;

  const body = await req.json().catch(() => ({}));
  const f = {
    name: clip(body.name, 120), company: clip(body.company, 120), email: clip(body.email, 160).toLowerCase(), phone: clip(body.phone, 30),
    city: clip(body.city, 120), channel: clip(body.channel, 80), web: clip(body.web, 200), message: String(body.message ?? "").trim().slice(0, 2000),
  };
  const blocked = botResponse("dodura-partner", botVerdict(body, { minMs: 5000, named: { name: f.name, company: f.company, city: f.city }, texts: [f.message] }), ip);
  if (blocked) return blocked;

  const err = (key: "required" | "email") => NextResponse.json({
    error: key === "email" ? (lang === "en" ? "Please enter a valid email address." : "Geçerli bir e-posta adresi girin.") : (lang === "en" ? "Please fill in the required fields." : "Lütfen zorunlu alanları doldurun."),
  }, { status: 400 });
  if (!f.name || !f.company || !f.city || !f.channel || !f.email) return err("required");
  if (!MAIL_RE.test(f.email)) return err("email");
  if (!(tx.partner.channels as string[]).includes(f.channel)) return botResponse("dodura-partner", { kind: "silent", reason: "channel" }, ip)!;

  if (!verifyPow(body.pow, f.email)) {
    logBotBlock("dodura-partner", { kind: "retry", reason: "pow" }, ip);
    return NextResponse.json({ error: lang === "en" ? "Couldn't send. Please refresh the page and try again." : "Gönderilemedi. Sayfayı yenileyip tekrar dener misiniz?" }, { status: 429 });
  }
  if (body._s !== 1 || looksFakeBrowser(req.headers.get("user-agent"))) {
    return botResponse("dodura-partner", { kind: "silent", reason: body._s !== 1 ? "untrusted-submit" : "old-browser" }, ip)!;
  }
  // Bağlantı yığını (spam'in tipik hâli): mesajda 2'den fazla adres
  if ((f.message.match(/https?:\/\/|www\./gi) || []).length > 2) return botResponse("dodura-partner", { kind: "silent", reason: "links" }, ip)!;

  // Aynı e-postadan 24 saatte ikinci başvuru → aynı başarı cevabı, kayıt yok
  const last = recent.get(f.email);
  if (last && Date.now() - last < 86400000) return NextResponse.json({ ok: true });
  const sb = createAdminClient() as any;
  const since = new Date(Date.now() - 86400000).toISOString();
  const { count } = await sb.from("feedback").select("id", { count: "exact", head: true }).eq("email", f.email).like("source", "dodura-partner%").gte("created_at", since);
  if ((count ?? 0) > 0) return NextResponse.json({ ok: true });

  const rows: [string, string][] = [
    ["Ad soyad", f.name], ["Firma / mağaza", f.company], ["E-posta", f.email], ["Telefon", f.phone], ["Şehir / ülke", f.city],
    ["Satış kanalı", f.channel], ["Web / Instagram", f.web], ["Dil", lang === "en" ? "İngilizce" : "Türkçe"], ["Mesaj", f.message],
  ];
  const message = `Satış ortaklığı başvurusu (dodura.com)\n${rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n")}`;
  const { error } = await sb.from("feedback").insert({ email: f.email, message, source: lang === "en" ? "dodura-partner-en" : "dodura-partner" });
  if (error) {
    console.error("[dodura-partner]", error.message);
    return NextResponse.json({ error: tx.partner.err }, { status: 500 });
  }
  recent.set(f.email, Date.now());
  await notifyPartnerRequest(sb, rows).catch(() => false);
  return NextResponse.json({ ok: true });
}
