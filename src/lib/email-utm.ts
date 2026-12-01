// E-POSTA BAĞLANTI İŞARETİ (kullanıcı 2026-11-30: "gönderdiğimiz e-postalardan sonra gelen oluyor mu, siteye tekrar giriş
// oluyor mu anlamak istiyorum … ileride daha çok analiz yapabileceğim veri olduğunda detaylar kritik olacak").
// Siteden giden HER e-postadaki site bağlantılarına gönderim anında utm_source=eposta&utm_medium=email&utm_campaign=<tür>
// eklenir → istatistikte kaynak "E-posta", kampanya hangi e-posta olduğu (teslim-edildi, sepet-hatirlatma…).
// Dokunulmayanlar: zaten utm_source'u olan (CRM kampanyası kendi işaretini koyar), /api/ adresleri (imzalı uçlar), site dışı
// adresler (Supabase şifre bağlantısı, Instagram…), mailto. Tek yer: src/lib/mail-guard.ts › createMailTransport.sendMail.

const SITE_HOSTS = ["yerihisset.com", "www.yerihisset.com", "dev.yerihisset.com"];

/** E-posta türü (mailKind) → okunur kampanya adı */
const CAMPAIGNS: Record<string, string> = {
  order_placed: "siparis-alindi",
  order_paid: "odeme-alindi",
  order_shipped: "kargoya-verildi",
  order_delivered: "teslim-edildi",
  order_cancelled: "siparis-iptal",
  admin_reply: "mesaj-cevabi",
  message_reply: "mesaj-cevabi",
  trial_reminder: "oldu-mu-hatirlatma",
  review_request: "yorum-istegi",
  cart_abandonment: "sepet-hatirlatma",
  order_recovery: "odeme-tamamlanmadi",
  winback: "geri-kazanma",
  back_in_stock: "stoga-geldi",
  stock_notify_signup: "stok-talebi-alindi",
  coupon_assigned: "kupon-tanimlandi",
  email_verification: "eposta-dogrulama",
  guest_activation: "hesap-acma",
  password_recovery: "sifre-sifirlama",
  newsletter_confirm: "bulten-onay",
  newsletter_welcome: "bulten-hosgeldin",
  lead_magnet_welcome: "bulten-hosgeldin",
  welcome_legacy: "hosgeldin-eski-site",
};

const TR: Record<string, string> = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", Ö: "o", Ş: "s", Ü: "u" };
function slug(s: string, max = 50): string {
  return s.replace(/[çğıİöşüÇĞÖŞÜ]/g, (c) => TR[c] || c).toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "") || "diger";
}

/** mailKind() sonucundan kampanya adı: bilinen tür → okunur ad; şablonsuz e-posta ("konu:…") → konunun kısa hâli */
export function emailCampaign(kind: string): string {
  if (CAMPAIGNS[kind]) return CAMPAIGNS[kind];
  if (kind.startsWith("konu:")) return slug(kind.slice(5).replace(/#?yh#+/gi, " ").replace(/#/g, " "));
  return slug(kind);
}

function siteHosts(): string[] {
  const out = [...SITE_HOSTS];
  try { const h = new URL(String(process.env.NEXT_PUBLIC_SITE_URL || "")).hostname; if (h && !out.includes(h)) out.push(h); } catch { /* yok */ }
  return out;
}

/** Tek bağlantı: site adresiyse ve işaretsizse utm ekle (bağlantının # kısmı korunur). Saf — regresyon. */
export function tagUrl(href: string, campaign: string, hosts: string[] = siteHosts()): string {
  const raw = href.replace(/&amp;/g, "&");
  let u: URL;
  try { u = new URL(raw); } catch { return href; }
  if (!/^https?:$/.test(u.protocol) || !hosts.includes(u.hostname)) return href;
  if (u.pathname.startsWith("/api/") || u.searchParams.has("utm_source")) return href;
  const add = `utm_source=eposta&utm_medium=email&utm_campaign=${encodeURIComponent(campaign)}`;
  const [base, hash] = raw.split("#", 2);
  const tagged = `${base}${base.includes("?") ? "&" : "?"}${add}${hash !== undefined ? `#${hash}` : ""}`;
  return tagged.replace(/&/g, "&amp;");
}

/** E-posta HTML'indeki tüm href="…" site bağlantılarını işaretle */
export function tagEmailLinks(html: string, kind: string): string {
  if (!html || !html.includes("href")) return html;
  const campaign = emailCampaign(kind);
  const hosts = siteHosts();
  return html.replace(/href=(["'])(https?:\/\/[^"']+)\1/gi, (_m, q: string, url: string) => `href=${q}${tagUrl(url, campaign, hosts)}${q}`);
}
