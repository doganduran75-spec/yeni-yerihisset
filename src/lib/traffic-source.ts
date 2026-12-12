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

/** Saniyede bir sayfadan hızlı gezen (8+ sayfa) oturum: insan değil, tarayıcı/robot (Tor çıkışlı tarayıcılar UA'sını gizliyor). */
export function isCrawlerSession(evs: EventLike[]): boolean {
  const t = evs.filter((e) => e.event_type === "page_view" && e.created_at).map((e) => Date.parse(String(e.created_at))).filter(Number.isFinite).sort((a, b) => a - b);
  if (t.length < 8) return false;
  return (t[t.length - 1] - t[0]) / (t.length - 1) < 1200;
}
