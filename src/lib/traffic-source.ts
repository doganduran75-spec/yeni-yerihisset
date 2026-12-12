// ZİYARET KAYNAĞI ETİKETİ + HIZLI TARAYICI (kullanıcı 2026-11-30, istatistik): "geldiği site" artık doluyor ama "Kaynak"
// yalnız utm_source'a bakıyordu — Google reklamı (gad_source), Google ürün listesi (srsltid), Google araması ve
// Instagram'dan gelenler de "doğrudan" görünüyordu. Kaynak artık utm → reklam parametresi → geldiği site sırasıyla
// bulunur; sitenin kendi adresi "doğrudan" sayılır. Saf fonksiyonlar (import yok; regresyon Node'da doğrudan yükler).

type SessionLike = { utm_source?: string | null; utm_medium?: string | null; referrer?: string | null; landing_path?: string | null };
type EventLike = { event_type?: string | null; created_at?: string | null };

// "google-ads": Google Ads kampanyalarının URL son eki (kullanıcı 2026-12-03: eski Maks. Performans ile yeni bot Arama
// kampanyasını panelde ayrı görmek için) → kaynak yine "Google reklam", kampanya adı utm_campaign'den ("… · arama-bot")
const UTM_NAMES: Record<string, string> = { "google-ads": "Google reklam", google_ads: "Google reklam", eposta: "E-posta", ig: "Instagram", instagram: "Instagram", fb: "Facebook", facebook: "Facebook", google: "Google", "chatgpt.com": "ChatGPT", "perplexity.ai": "Perplexity" };

function refLabel(raw: string): string {
  let host = "";
  try { host = new URL(raw).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
  if (!host) return "";
  if (/(^|\.)yerihisset\.com$/.test(host)) return ""; // site içi (yeni oturum gezinme ortasında açıldı)
  if (/(^|\.)google\.[a-z.]+$/.test(host) || host.includes("googlequicksearchbox")) return "Google arama";
  if (/(^|\.)instagram\.com$/.test(host)) return "Instagram";
  if (/(^|\.)facebook\.com$/.test(host) || host === "fb.me") return "Facebook";
  if (/(^|\.)bing\.com$/.test(host)) return "Bing";
  if (/(^|\.)yandex\./.test(host)) return "Yandex";
  if (host === "chatgpt.com" || host.endsWith("openai.com")) return "ChatGPT";
  if (host.endsWith("perplexity.ai")) return "Perplexity";
  if (host === "t.co" || host === "x.com") return "X";
  return host;
}

/** Oturumun kaynağı: "Google reklam", "Google arama", "Instagram", "ChatGPT", … ya da "doğrudan". */
export function sessionSource(s: SessionLike): string {
  const utm = String(s.utm_source || "").trim();
  // Ücretli Google (utm_source=google + utm_medium=cpc) da "Google reklam" (kullanıcı 2026-12-12, ziyaretçi analizi madde 2:
  // arama-bot reklamının adresinde de etiket vardı → aynı reklam "Google · arama-bot" ve "Google reklam · arama-bot" diye bölünüyordu)
  if (utm.toLowerCase() === "google" && /^(cpc|ppc|paid|paidsearch|paid_search)$/i.test(String(s.utm_medium || "").trim())) return "Google reklam";
  if (utm) return UTM_NAMES[utm.toLowerCase()] || utm;
  const lp = String(s.landing_path || "");
  const q = lp.includes("?") ? lp.slice(lp.indexOf("?")) : "";
  if (/[?&](gclid|gad_source|gbraid|wbraid)=/.test(q)) return "Google reklam";
  if (/[?&]fbclid=/.test(q)) return "Facebook / Instagram";
  const ref = s.referrer ? refLabel(String(s.referrer)) : "";
  if (ref) return ref;
  if (/[?&]srsltid=/.test(q)) return "Google arama";
  return "doğrudan";
}

/** Hızlı gezen oturum: insan değil, tarayıcı/robot (Tor çıkışlı tarayıcılar UA'sını gizliyor).
 *  8+ sayfa ve sayfa başı 1,2 sn'den kısa YA DA 1 dakikadan kısa sürede 12+ sayfa (2026-12-12: 18–20 sayfa "0 dk"). */
// Hız kuralı yalnız insan dışı hız: 8+ sayfa, sayfa başı ortalama 1,2 sn'den kısa. "1 dk'da 12 sayfa" kuralı KALDIRILDI
// (kullanıcı 2026-12-12: "artık çok hızlı sörf yapılıyor, bu rakam anormal gelmedi" — sayfa başı 5 sn insan için olağan;
// o ziyaretlerdeki botlar zaten adresinden, isBotIp ile yakalanıyor). Sepete ekleyen / ödemeye geçen ziyaret asla hızdan bot sayılmaz.
const HUMAN_INTENT = new Set(["add_to_cart", "quick_buy", "begin_checkout", "checkout_step", "purchase"]);
export function isCrawlerSession(evs: EventLike[]): boolean {
  if (evs.some((e) => HUMAN_INTENT.has(String(e.event_type)))) return false;
  const t = evs.filter((e) => e.event_type === "page_view" && e.created_at).map((e) => Date.parse(String(e.created_at))).filter(Number.isFinite).sort((a, b) => a - b);
  if (t.length < 8) return false;
  const span = t[t.length - 1] - t[0];
  return span / (t.length - 1) < 1200;
}

// BOT ADRESLERİ (kullanıcı 2026-12-12, iş listesi c-analiz-bot-ayikla): teslim e-postasındaki bağlantıyı Gmail'in güvenlik
// denetimi / görsel vekili Google adreslerinden açıyor (66.102.x, 172.253.x, 173.194.x …) ve ziyaret insan sayılıyordu;
// yalnız Tor çıkışı olarak işletilen bloklardan gelen masaüstü tarayıcılar 18–20 sayfa / 0 dk gezip /account + hukuki
// sayfaları tarıyordu. Kabaca: Google'ın e-posta / tarama blokları + bilinen Tor çıkış blokları.
const BOT_NETS: [string, number][] = [
  // Google (Gmail bağlantı denetimi, görsel vekili, Googlebot)
  ["66.102.0.0", 20], ["66.249.64.0", 19], ["64.233.160.0", 19], ["72.14.192.0", 18], ["74.125.0.0", 16],
  ["108.177.0.0", 17], ["172.253.0.0", 16], ["173.194.0.0", 16], ["209.85.128.0", 17], ["192.178.0.0", 15],
  // Meta bağlantı önizlemesi / tarayıcısı (facebookexternalhit, meta-externalagent) — gerçek Instagram ziyaretçisi kendi
  // adresinden gelir; 2026-12-12 analiz paketinde 31.13.127.x "Facebook / Instagram" insan sayılmıştı
  ["31.13.24.0", 21], ["31.13.64.0", 18], ["57.141.0.0", 16], ["66.220.144.0", 20], ["69.63.176.0", 20], ["69.171.224.0", 19], ["173.252.64.0", 18],
  // Tor çıkışlarına ayrılmış bloklar (Zwiebelfreunde, Applied Privacy, Emerald Onion …)
  ["185.220.100.0", 22], ["109.70.100.0", 24], ["23.129.64.0", 24], ["204.8.96.0", 24],
];
function ip4(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim().replace(/^::ffff:/i, ""));
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}
const BOT_RANGES = BOT_NETS.map(([net, bits]) => ({ base: ip4(net)!, mask: bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0 }));
/** IP, Google'ın e-posta / tarama bloklarında ya da bilinen bir Tor çıkış bloğunda mı? */
export function isBotIp(ip: string | null | undefined): boolean {
  const n = ip ? ip4(String(ip)) : null;
  if (n == null) return false;
  return BOT_RANGES.some((r) => ((n & r.mask) >>> 0) === r.base);
}

/** Oturum bot mu? Tarayıcı kimliği (sunucu is_bot) + bot adresi + hızlı gezinti — istatistik, analiz paketi aynı kural. */
export function isBotSession(s: { is_bot?: boolean | null; ip?: string | null }, evs: EventLike[]): boolean {
  return !!s.is_bot || isBotIp(s.ip) || isCrawlerSession(evs);
}
