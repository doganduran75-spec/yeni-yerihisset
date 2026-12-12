/* eslint-disable @typescript-eslint/no-explicit-any */
// HOŞ GELDİN — ESKİ SİTE MÜŞTERİLERİ (kullanıcı 2026-12-01). MIG 20261217 (kitle), CRM › Kampanyalar › Hoş geldin kartı.
//  - E-posta: "sitemiz yenilendi, hesabın hazır". Kampanya izni olmayana İNDİRİM GEÇMEZ (bilgilendirme); izinliye kupon kutusu.
//  - Kupon: %10, yalnız Dodura, kişiye atandığı andan 30 gün; herkesin hesabına tanımlanır (sepette görür).
//  - Bağlantı KALICI (/hesap-ac?t=…, 45 gün): tıklanınca yeni şifre belirleme bağlantısı üretilir — e-posta günler sonra
//    açılsa da çalışır. "Şifremi unuttum" eskisi gibi 1 saatlik bağlantı. Şifresi olana "Giriş yap".
//  - Attipas'ın eski müşterileri için içerik ayrı (kullanıcı: "tamamen farklı bir içerik gitmeli").
import { createHmac, timingSafeEqual } from "node:crypto";
// Saf modül (regresyon Node'da doğrudan yükler) — notifications'a bağlanmaz
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

export type WelcomeSource = "woo_yerihisset" | "woo_attipas";
export const WELCOME_SOURCES: WelcomeSource[] = ["woo_yerihisset", "woo_attipas"];
export const WELCOME_KIND = "welcome_legacy";
export const WELCOME_LINK_DAYS = 45;
export const WELCOME_COUPON = { percent: 10, days: 30, brandSlug: "dodura" } as const;
export const welcomeSlug = (s: WelcomeSource) => (s === "woo_attipas" ? "hosgeldin-attipas" : "hosgeldin-yerihisset");

const site = () => (process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com").replace(/\/$/, "");
const key = () => `welcome-legacy:${process.env.SUPABASE_SERVICE_ROLE_KEY || ""}`;
const sig = (uid: string, ts: string) => createHmac("sha256", key()).update(`${uid}.${ts}`).digest("base64url").slice(0, 32);

/** Kalıcı bağlantı belirteci: kullanıcı + oluşturma zamanı (gün, 36'lık) + imza */
export function welcomeToken(uid: string, now = Date.now()): string {
  const ts = Math.floor(now / 86400000).toString(36);
  return `${uid}.${ts}.${sig(uid, ts)}`;
}
export function verifyWelcomeToken(t: string, now = Date.now()): string | null {
  const m = /^([0-9a-f-]{36})\.([0-9a-z]{1,8})\.([A-Za-z0-9_-]{32})$/i.exec(String(t || ""));
  if (!m) return null;
  const want = Buffer.from(sig(m[1], m[2])), got = Buffer.from(m[3]);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const ageDays = Math.floor(now / 86400000) - parseInt(m[2], 36);
  return ageDays >= 0 && ageDays <= WELCOME_LINK_DAYS ? m[1] : null;
}
export function welcomeUrl(uid: string, source: WelcomeSource): string {
  return `${site()}/hesap-ac?t=${welcomeToken(uid)}&utm_source=eposta&utm_medium=email&utm_campaign=${welcomeSlug(source)}`;
}

const day = (d: Date | string) => new Date(d).toLocaleDateString("tr-TR", { day: "numeric", month: "long" });
const btn = (href: string, label: string) =>
  `<div style="text-align:center;margin:24px 0"><a href="${href}" style="display:inline-block;background:#4d7c0f;color:#fff;text-decoration:none;padding:14px 34px;border-radius:14px;font-weight:800;font-size:15px">${label}</a></div>`;
const p = (t: string) => `<p style="font-size:15px;color:#374151;line-height:1.65;margin:0 0 12px">${t}</p>`;
const li = (t: string) => `<li style="margin:0 0 6px">${t}</li>`;

export type WelcomeMailInput = { source: WelcomeSource; firstName?: string | null; consent: boolean; hasPassword: boolean; link: string; couponExpires?: Date | string | null;
  /** İzni olmayana davet bağlantısı (/kampanya-izni?…&k=welcome_email) — indirim yazmadan, düğmeyle izin (2026-12-12) */
  consentLink?: string | null };

/** Konu: izinliye kupon geçer, izinsize geçmez */
export function welcomeSubject(i: Pick<WelcomeMailInput, "source" | "consent">): string {
  if (i.source === "woo_attipas") return "Attipas artık YeriHisset'te — hesabın hazır";
  return i.consent ? "YeriHisset yenilendi — %10 hoş geldin kuponun hesabında" : "YeriHisset yenilendi — hesabın hazır";
}

// İZİN DAVETİ (kullanıcı 2026-12-12: "kişiler eski siteden geldikleri için izin vermemiş … daha çok onay almak istiyorum"):
// izinsiz alıcıya indirim / tutar YAZILMAZ; yalnız ne tür e-posta geleceği + açılan sayfadaki düğmeyle izin.
const consentInvite = (href: string) => `<div style="margin:22px 0 6px;border:1px solid #d9f99d;border-radius:16px;padding:16px 18px;background:#f7fee7">
  <div style="font-size:14px;font-weight:800;color:#1a2e05;margin:0 0 6px">Fırsatları ilk sen duy</div>
  <div style="font-size:13px;color:#3f6212;line-height:1.6;margin:0 0 12px">Kuponların bitmeden hatırlatalım; yeni model, sezon ve tükenen numaraların stok haberleri gelsin. Az ve öz — istediğin an tek tıkla çıkarsın.</div>
  <a href="${href}" style="display:inline-block;background:#4d7c0f;color:#fff;font-weight:800;font-size:13px;text-decoration:none;padding:10px 16px;border-radius:10px">Evet, haber almak istiyorum</a>
</div>`;

/** E-posta gövdesi (belge kabuğu buildEmailDocument ile çağıran tarafta) */
export function welcomeBodyHtml(i: WelcomeMailInput): string {
  const name = escapeHtml(String(i.firstName || "").trim());
  const hi = name ? `Merhaba ${name},` : "Merhaba,";
  const action = i.hasPassword ? "Giriş yap" : "Şifremi belirle";
  const howTo = i.hasPassword
    ? "Hesabına eski e-posta adresin ve şifrenle girebilirsin."
    : "Yeni sitede hesabın hazır; yalnızca bir şifre belirlemen yeterli. Siparişlerin ve adreslerin hesabında seni bekliyor.";
  const couponBox = i.consent && i.source === "woo_yerihisset" && i.couponExpires
    ? `<div style="margin:22px 0;border:2px dashed #65a30d;border-radius:16px;padding:18px;text-align:center;background:#f7fee7">
  <div style="font-size:12px;font-weight:800;letter-spacing:.12em;color:#4d7c0f">HOŞ GELDİN HEDİYEN</div>
  <div style="font-size:26px;font-weight:900;color:#1a2e05;margin:6px 0">%${WELCOME_COUPON.percent} indirim</div>
  <div style="font-size:13px;color:#3f6212;line-height:1.6">Dodura ürünlerinde · <b>${day(i.couponExpires)}</b> tarihine kadar · kod yazmana gerek yok, sepetinde hazır</div>
</div>` : "";

  if (i.source === "woo_attipas") {
    return `
    <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 14px">Attipas artık YeriHisset'te</h1>
    ${p(hi)}
    ${p("Daha önce Attipas'tan alışveriş yapmıştın. Attipas ilk adım ayakkabılarını artık <b>yerihisset.com</b> üzerinden sunuyoruz; Attipas hesabın da buraya taşındı.")}
    ${p(howTo)}
    ${btn(i.link, action)}
    <ul style="margin:0 0 16px;padding:0 0 0 18px;font-size:14px;color:#475569;line-height:1.5">
      ${li("Çocuğun büyüdüyse: ayağını ölç, ölçü tablosundan yeni numarasını gör")}
      ${li("Eski siparişlerini hesabında görebilirsin")}
      ${li("Ebeveynler için de barefoot ayakkabılarımız var")}
    </ul>
    ${!i.consent && i.consentLink ? consentInvite(i.consentLink) : ""}
    ${p("Sorun olursa bu e-postaya cevap yazman yeterli.")}`;
  }
  return `
    <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 14px">YeriHisset yenilendi</h1>
    ${p(hi)}
    ${p("Daha önce bizden alışveriş yapmıştın — teşekkür ederiz. Sitemizi baştan yeniledik: numaranı seçip stoktaki ürünleri hemen görebilir, siparişini adım adım takip edebilirsin.")}
    ${p(howTo)}
    ${couponBox}
    ${btn(i.link, action)}
    <ul style="margin:0 0 16px;padding:0 0 0 18px;font-size:14px;color:#475569;line-height:1.5">
      ${li("Eski siparişlerin ve adreslerin hesabında")}
      ${li("İade / değişim talebini hesabından açabilirsin")}
      ${li("Tükenen numara için “stok gelince haber ver” diyebilirsin")}
    </ul>
    ${!i.consent && i.consentLink ? consentInvite(i.consentLink) : ""}
    ${p("Sorun olursa bu e-postaya cevap yazman yeterli.")}`;
}
