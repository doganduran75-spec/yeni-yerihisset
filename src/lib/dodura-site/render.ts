// DODURA VİTRİN SİTESİ — sayfa HTML'i (React yok, istemci kodu çok az: hızlı, çerezsiz, yerihisset düzeninden bağımsız).
// Rota: src/app/dodura-site/[[...path]]/route.ts · Alan adı yönlendirmesi: src/proxy.ts · Veri: ./data.ts · Metinler: ./i18n.ts
// Türkçe kökte, İngilizce /en altında. Satın al düğmeleri yerihisset.com ürün sayfasına (utm_source=dodura.com) gider;
// numara seçilirse o numara seçili açılır (?variant=). Sepet / ödeme / üyelik burada yok.
import { safeHtml, isPlainText, plainToHtml } from "../safe-html";
import { rowMatches, sortedRows, type SizeChart } from "../size-chart";
import type { DoduraColor, DoduraData, DoduraModel, DoduraReview, ModelKey } from "./data";
import { reviewOriginBadge } from "../../config/review-origins";
import { MODEL_SLUG, MODEL_TEXT, PATHS, POINTS, SPECS, T, TRENDYOL_URL, type Lang, type Texts } from "./i18n";

// Fiyat yalnız Türkçede (kullanıcı 2026-12-20: İngilizcede ne fiyat yazılacağı belli değil → fiyat yok)
const showPrice = (lang: Lang) => lang === "tr";

export const DODURA_URL = (process.env.DODURA_SITE_URL || "https://dodura.com").replace(/\/$/, "");
export const SHOP_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com").replace(/\/$/, "");
const NOINDEX = process.env.NEXT_PUBLIC_NOINDEX === "true";

export type Company = { title: string; address: string; email: string; whatsapp: string | null; whatsappHours: string | null };

export const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** yerihisset.com bağlantısı — kaynak etiketiyle (analizde "dodura.com'dan gelen" ayrı görünür) */
export function shopLink(path: string, content: string, lang: Lang = "tr"): string {
  const u = new URL(path, SHOP_URL);
  u.searchParams.set("utm_source", "dodura.com");
  u.searchParams.set("utm_medium", "referral");
  u.searchParams.set("utm_campaign", lang === "en" ? "vitrin-en" : "vitrin");
  u.searchParams.set("utm_content", content);
  return u.toString();
}
const storeBuy = (content: string, lang: Lang) => shopLink("/magaza/dodura", content, lang);

const money = (n: number, lang: Lang) => lang === "en"
  ? `₺${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`
  : `${n.toLocaleString("tr-TR", { maximumFractionDigits: 0 })} ₺`;
const cmL = (mm: number, lang: Lang) => (mm / 10).toLocaleString(lang === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 1 });
const sizeLabel = (s: string, lang: Lang) => (lang === "en" ? s.replace(",", ".") : s.replace(".", ","));

// Görseller Next'in görsel küçültücüsünden (/_next/image → WebP, telefonda küçük dosya)
const WIDTHS = [256, 384, 640, 828, 1080, 1200];
const opt = (src: string, w: number) => `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75`;
function img(src: string | null | undefined, alt: string, sizes: string, opts: { eager?: boolean; max?: number; cls?: string } = {}): string {
  if (!src) return `<div class="noimg ${opts.cls || ""}"></div>`;
  const ws = WIDTHS.filter((w) => w <= (opts.max || 1080));
  const srcset = ws.map((w) => `${opt(src, w)} ${w}w`).join(", ");
  return `<img src="${esc(opt(src, ws[ws.length - 1]))}" srcset="${esc(srcset)}" sizes="${esc(sizes)}" alt="${esc(alt)}"${opts.cls ? ` class="${opts.cls}"` : ""} ${opts.eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}

// ── İkonlar (çizgi) ──
const ICONS: Record<string, string> = {
  level: '<path d="M3 17h18"/><path d="M5 17c0-4 3-7 7-7s7 3 7 7"/><path d="M12 6v4"/>',
  toes: '<circle cx="6" cy="8" r="2"/><circle cx="10.5" cy="5.5" r="1.8"/><circle cx="14.8" cy="5.5" r="1.6"/><circle cx="18.5" cy="7.5" r="1.4"/><path d="M6 13c0 5 3 8 7 8s6-3 6-7-3-4-7-4-6 1-6 3z"/>',
  flex: '<path d="M3 15c4 0 6-6 9-6s5 6 9 6"/><path d="M3 19h18"/>',
  leaf: '<path d="M5 19c0-8 6-14 15-14 0 9-6 15-14 15"/><path d="M5 19l7-7"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10V4.5a1.5 1.5 0 0 1 3 0V11"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7"/><path d="M8 13l-1.6-1.6a1.6 1.6 0 0 0-2.3 2.3L8 18c1.4 1.6 3 2.5 5 2.5h1a5 5 0 0 0 5-5V9.5a1.5 1.5 0 0 0-3 0"/>',
  feather: '<path d="M20 4c-6 0-12 4-13 12l-3 4"/><path d="M20 4c0 8-5 13-13 12"/><path d="M8 15l6-6"/>',
  arrow: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  bag: '<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4V5z"/>',
  store: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9h16v2a3 3 0 0 1-5.3 2 3 3 0 0 1-5.4 0A3 3 0 0 1 4 11V9z"/><path d="M5 13v7h14v-7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z"/>',
  photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
};
const icon = (name: string, cls = "ic") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;

// ── Ortak kabuk ──
type Shell = {
  lang: Lang; path: string; alt: string; title: string; description: string; body: string;
  image?: string | null; jsonld?: object[]; noindex?: boolean; active?: string; models: DoduraModel[];
};

const LOGO = (lang: Lang) => `<a href="${PATHS.home[lang]}" class="logo" aria-label="Dodura">DODURA</a>`;

function shell(s: Shell, company: Company): string {
  const t = T[s.lang];
  const canonical = `${DODURA_URL}${s.path}`;
  const altUrl = `${DODURA_URL}${s.alt}`;
  const trUrl = s.lang === "tr" ? canonical : altUrl, enUrl = s.lang === "en" ? canonical : altUrl;
  const fullTitle = s.path === PATHS.home[s.lang] ? s.title : `${s.title} | Dodura`;
  const ogImage = s.image ? `${DODURA_URL}${opt(s.image, 1200)}` : null;
  const navItems: [string, string][] = [
    ...s.models.map((m) => [PATHS.model(s.lang, m.key), MODEL_TEXT[s.lang][m.key].short] as [string, string]),
    [PATHS.partner[s.lang], t.nav.partner],
  ];
  const nav = navItems.map(([href, label]) => `<a href="${href}"${s.active === href ? ' aria-current="page"' : ""}>${esc(label)}</a>`).join("");
  const langLink = `<a class="lang" href="${esc(s.alt)}" hreflang="${s.lang === "tr" ? "en" : "tr"}" lang="${s.lang === "tr" ? "en" : "tr"}" aria-label="${esc(t.otherLabel)}">${t.other}</a>`;
  const wa = company.whatsapp ? `https://wa.me/${company.whatsapp}?text=${encodeURIComponent(s.lang === "en" ? "Hello, I have a question about Dodura." : "Merhaba, Dodura hakkında bir sorum var.")}` : null;
  return `<!DOCTYPE html>
<html lang="${t.htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(s.description)}">
<link rel="canonical" href="${esc(canonical)}">
${s.noindex ? "" : `<link rel="alternate" hreflang="tr" href="${esc(trUrl)}">\n<link rel="alternate" hreflang="en" href="${esc(enUrl)}">\n<link rel="alternate" hreflang="x-default" href="${esc(trUrl)}">`}
${NOINDEX || s.noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
<meta name="theme-color" content="#f5f0e8">
<meta property="og:type" content="website">
<meta property="og:locale" content="${t.ogLocale}">
<meta property="og:site_name" content="Dodura">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(s.description)}">
<meta property="og:url" content="${esc(canonical)}">
${ogImage ? `<meta property="og:image" content="${esc(ogImage)}">\n<meta name="twitter:card" content="summary_large_image">` : ""}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/epilogue-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style>
${(s.jsonld || []).map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("\n")}
</head>
<body>
<a class="skip" href="#icerik">${esc(t.skip)}</a>
<header class="top">
  <div class="wrap top-in">
    ${LOGO(s.lang)}
    <nav class="nav-d" aria-label="${esc(t.nav.menu)}">${nav}</nav>
    ${langLink}
    <a class="btn btn-sm btn-buy top-buy" href="${esc(storeBuy("ust-menu", s.lang))}">${icon("bag")}<span>${esc(t.nav.buy)}</span></a>
    <details class="menu">
      <summary aria-label="${esc(t.nav.menu)}"><span></span><span></span><span></span></summary>
      <nav class="nav-m" aria-label="${esc(t.nav.menu)}">${nav}<a href="${esc(s.alt)}" lang="${s.lang === "tr" ? "en" : "tr"}">${esc(t.otherLabel)}</a><a class="btn btn-buy" href="${esc(storeBuy("mobil-menu", s.lang))}">${icon("bag")} ${esc(t.buyBtn)}</a></nav>
    </details>
  </div>
</header>
<main id="icerik">
${s.body}
</main>
<footer class="foot">
  <div class="wrap foot-in">
    <div class="foot-brand">
      ${LOGO(s.lang)}
      <p>${esc(t.footBlurb)}</p>
    </div>
    <div>
      <p class="foot-h">${esc(t.footModels)}</p>
      ${s.models.map((m) => `<a href="${PATHS.model(s.lang, m.key)}">${esc(MODEL_TEXT[s.lang][m.key].name)}</a>`).join("")}
      <a href="${PATHS.partner[s.lang]}">${esc(t.nav.partner)}</a>
    </div>
    <div>
      <p class="foot-h">${esc(t.footShop)}</p>
      ${t.footShopLinks.map(([label, p]) => `<a href="${esc(shopLink(p, "alt-bilgi", s.lang))}">${esc(label)}</a>`).join("")}
    </div>
    <div>
      <p class="foot-h">${esc(t.footContact)}</p>
      <a href="mailto:${esc(company.email)}">${esc(company.email)}</a>
      ${wa ? `<a href="${esc(wa)}" rel="noopener">WhatsApp</a>` : ""}
      <a href="${esc(s.alt)}" lang="${s.lang === "tr" ? "en" : "tr"}">${esc(t.otherLabel)}</a>
    </div>
  </div>
  <div class="wrap foot-legal">© ${new Date().getFullYear()} ${esc(company.title)} · ${esc(t.footLegal)}</div>
</footer>
</body>
</html>`;
}

// ── Parçalar ──
const crumbs = (items: [string, string | null][]) =>
  `<nav class="crumbs" aria-label="breadcrumb">${items.map(([label, href], i) => (href ? `<a href="${href}">${esc(label)}</a>` : `<span aria-current="page">${esc(label)}</span>`) + (i < items.length - 1 ? "<i>/</i>" : "")).join("")}</nav>`;

function modelCard(m: DoduraModel, lang: Lang, eager = false): string {
  const t = T[lang], mt = MODEL_TEXT[lang][m.key];
  const dots = m.colors.slice(0, 6).map((c) => `<i>${img(c.images[0], "", "40px", { max: 256 })}</i>`).join("");
  return `<a class="mcard" href="${PATHS.model(lang, m.key)}">
  <div class="mcard-img">${img(m.cover, `Dodura ${mt.name}`, "(max-width: 720px) 100vw, 33vw", { max: 828, eager })}</div>
  <div class="mcard-body">
    <p class="mcard-name">${esc(mt.name)}</p>
    ${reviewSummary(m, lang, false)}
    <p class="mcard-meta">${esc(t.colors(m.colors.length))}${showPrice(lang) && m.msrp > 0 ? ` · ${esc(t.from(money(m.msrp, lang)))}` : ""}</p>
    <div class="mcard-dots" aria-hidden="true">${dots}${m.colors.length > 6 ? `<span>+${m.colors.length - 6}</span>` : ""}</div>
    <span class="mcard-go">${icon("arrow")}</span>
  </div>
</a>`;
}

const pointsGrid = (lang: Lang) =>
  `<ul class="points">${POINTS[lang].map((p) => `<li>${icon(p.icon, "ic ic-pt")}<div><b>${esc(p.title)}</b><span>${esc(p.text)}</span></div></li>`).join("")}</ul>`;

const partnerBand = (lang: Lang) => {
  const t = T[lang];
  return `<section class="band">
  <div class="wrap band-in">
    <div><p class="eyebrow eyebrow-l">${icon("store", "ic")} ${esc(t.nav.partner)}</p><h2>${esc(t.partnerBandTitle)}</h2><p>${esc(t.partnerBandText)}</p></div>
    <a class="btn btn-light btn-lg" href="${PATHS.partner[lang]}">${esc(t.partnerBandBtn)} ${icon("arrow")}</a>
  </div>
</section>`;
};

const orgJson = (company: Company) => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Dodura",
  url: DODURA_URL,
  brand: { "@type": "Brand", name: "Dodura" },
  parentOrganization: { "@type": "Organization", name: "YeriHisset", url: SHOP_URL, legalName: company.title },
});

// ── Yorumlar ──
const STAR = '<path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z"/>';
const stars = (r: number, cls = "stars") =>
  `<span class="${cls}" aria-hidden="true">${[1, 2, 3, 4, 5].map((i) => `<svg viewBox="0 0 24 24" class="${i <= Math.round(r) ? "on" : ""}">${STAR}</svg>`).join("")}</span>`;
const avgOf = (rs: DoduraReview[]) => (rs.length ? rs.reduce((a, r) => a + r.rating, 0) / rs.length : 0);
const fmt1 = (n: number, lang: Lang) => n.toLocaleString(lang === "en" ? "en-US" : "tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ORIGIN_EN: Record<string, string> = { trendyol: "Trendyol customer", hepsiburada: "Hepsiburada customer", amazon: "Amazon customer", instagram: "via Instagram", whatsapp: "via WhatsApp", eski_site: "yerihisset.com" };
// Kaynak etiketi: elle eklenende origin (Trendyol müşterisi…; "diger" etiketsiz), siparişten gelende yerihisset.com müşterisi
function originBadge(r: DoduraReview, lang: Lang): string {
  if (!r.origin) return T[lang].reviewSiteBadge;
  return lang === "en" ? ORIGIN_EN[r.origin] || "" : reviewOriginBadge(r.origin);
}
function reviewSummary(m: DoduraModel, lang: Lang, link = true): string {
  if (!m.reviews.length) return "";
  const t = T[lang], a = avgOf(m.reviews);
  const inner = `${stars(a)}<b>${fmt1(a, lang)}</b><span>${esc(t.ratings(m.reviews.length))}</span>`;
  return link ? `<a class="rsum" href="#yorumlar">${inner}</a>` : `<span class="rsum">${inner}</span>`;
}
function reviewsSection(m: DoduraModel, lang: Lang): string {
  if (!m.reviews.length) return "";
  const t = T[lang], a = avgOf(m.reviews);
  const withText = m.reviews.filter((r) => r.comment || r.images.length);
  const date = (d: string) => { const x = new Date(d); return isNaN(+x) ? "" : x.toLocaleDateString(lang === "en" ? "en-GB" : "tr-TR", { day: "numeric", month: "long", year: "numeric" }); };
  const card = (r: DoduraReview) => {
    const badge = originBadge(r, lang);
    return `<article class="rcard">
    ${stars(r.rating)}
    <p class="rmeta"><b>${esc(r.name || t.reviewAnon)}</b>${date(r.date) ? ` · ${esc(date(r.date))}` : ""}</p>
    <p class="rcolor">${esc(t.color)}: ${esc(lang === "en" ? r.colorEn : r.colorTr)}</p>
    ${r.comment ? `<p class="rtext">${esc(r.comment)}</p>` : ""}
    ${r.images.length ? `<div class="rimgs">${r.images.slice(0, 4).map((src) => `<a href="${esc(src)}" target="_blank" rel="noopener">${img(src, "", "88px", { max: 256 })}</a>`).join("")}</div>` : ""}
    ${r.reply ? `<div class="rreply"><b>${esc(t.replyTitle)}</b><p>${esc(r.reply)}</p></div>` : ""}
    ${badge ? `<p class="rbadge">${icon("check")} ${esc(badge)}</p>` : ""}
  </article>`;
  };
  return `<section class="sec" id="yorumlar"><div class="wrap">
  <div class="rhead">
    <h2 class="h2">${esc(t.reviewsTitle)}</h2>
    <p class="rbig">${stars(a, "stars stars-lg")}<b>${fmt1(a, lang)}</b><span>${esc(t.ratings(m.reviews.length))}${withText.length ? ` · ${esc(t.comments(withText.length))}` : ""}</span></p>
    ${t.reviewsNote ? `<p class="note">${esc(t.reviewsNote)}</p>` : ""}
  </div>
  ${withText.length ? `<div class="rgrid">${withText.map(card).join("")}</div>` : ""}
</div></section>`;
}

// "Nereden alınır?" — yerihisset (resmî satış noktası, numara seçili açılır) + Trendyol (marka sayfası / arama) + rozet
const tyLogo = icon("store"); // Trendyol logosu kullanılmaz (marka taklidi olmasın) — nötr mağaza simgesi
const trendyolBtn = (lang: Lang) => {
  const t = T[lang];
  return `<a class="btn btn-ghost btn-full ty" href="${esc(TRENDYOL_URL)}" target="_blank" rel="noopener">${tyLogo} ${esc(t.tyBtn)}</a>
    <p class="where-sub">${esc(t.tySub)}</p>`;
};
function whereSection(lang: Lang): string {
  const t = T[lang];
  return `<section class="sec sec-where"><div class="wrap">
  <h2 class="h2">${esc(t.whereTitle)}</h2>
  <p class="sub">${esc(t.whereHomeSub)}</p>
  <div class="where-grid">
    <a class="wcard wcard-main" href="${esc(storeBuy("nereden-alinir", lang))}">
      <span class="badge">${icon("check")} ${esc(t.badgeYh)}</span>
      <b>yerihisset.com</b><span>${esc(t.yhCard)}</span><i>${icon("arrow")}</i>
    </a>
    <a class="wcard" href="${esc(TRENDYOL_URL)}" target="_blank" rel="noopener">
      <span class="badge badge-ty">${tyLogo} ${esc(t.badgeTy)}</span>
      <b>Trendyol</b><span>${esc(t.tyCard)}</span><i>${icon("arrow")}</i>
    </a>
  </div>
</div></section>`;
}

// ── Sayfalar ──
export function homePage(d: DoduraData, company: Company, lang: Lang): string {
  const t = T[lang];
  const heroImgs = d.models.map((m) => ({ m, src: m.cover })).filter((x) => x.src).slice(0, 3);
  const about = lang === "tr" && d.intro ? (isPlainText(d.intro) ? plainToHtml(d.intro) : safeHtml(d.intro)) : `<p>${esc(t.aboutFallback)}</p>`;
  const body = `
<section class="hero">
  <div class="wrap hero-in">
    <div class="hero-txt">
      <p class="eyebrow">${esc(t.heroEyebrow)}</p>
      <h1>${t.heroTitle}</h1>
      <p class="lead">${esc(t.heroLead)}</p>
      <div class="actions">
        <a class="btn btn-main btn-lg" href="#modeller">${esc(t.seeModels)} ${icon("arrow")}</a>
        <a class="btn btn-ghost btn-lg" href="${esc(storeBuy("ana-sayfa-ust", lang))}">${icon("bag")} ${esc(t.buyAt)}</a>
      </div>
    </div>
    <div class="hero-pics">${heroImgs.map((x, i) => `<a href="${PATHS.model(lang, x.m.key)}" class="hp hp${i}" aria-label="${esc(MODEL_TEXT[lang][x.m.key].name)}">${img(x.src, `Dodura ${MODEL_TEXT[lang][x.m.key].name}`, i === 0 ? "(max-width: 900px) 60vw, 30vw" : "(max-width: 900px) 40vw, 20vw", { eager: true, max: 828 })}<span>${esc(MODEL_TEXT[lang][x.m.key].short)}</span></a>`).join("")}</div>
  </div>
</section>

<section class="nums"><div class="wrap nums-in">${t.numbers.map(([n, l]) => `<div><b>${esc(n)}</b><span>${esc(l)}</span></div>`).join("")}</div></section>

<section class="sec" id="modeller">
  <div class="wrap">
    <h2 class="h2">${esc(t.modelsTitle)}</h2>
    <p class="sub">${esc(t.modelsSub)}</p>
    <div class="mgrid">${d.models.map((m) => modelCard(m, lang)).join("")}</div>
  </div>
</section>

${whereSection(lang)}

<section class="sec sec-alt">
  <div class="wrap">
    <h2 class="h2">${esc(t.whyTitle)}</h2>
    <p class="sub">${esc(t.whySub)}</p>
    ${pointsGrid(lang)}
  </div>
</section>

<section class="sec">
  <div class="wrap narrow">
    <h2 class="h2">${esc(t.aboutTitle)}</h2>
    <div class="rich">${about}</div>
  </div>
</section>

${partnerBand(lang)}`;
  return shell({
    lang, path: PATHS.home[lang], alt: PATHS.home[lang === "tr" ? "en" : "tr"],
    title: t.siteTitle, description: t.siteDesc, image: heroImgs[0]?.src, body, models: d.models,
    jsonld: [orgJson(company), { "@context": "https://schema.org", "@type": "WebSite", name: "Dodura", url: DODURA_URL, inLanguage: lang === "en" ? "en" : "tr-TR" }],
  }, company);
}

function colorGallery(c: DoduraColor, name: string, lang: Lang, selected: boolean): string {
  const t = T[lang];
  const label = lang === "en" ? c.colorEn : c.colorTr;
  return `<div class="gal-wrap" data-c="${esc(c.slug)}"${selected ? "" : " hidden"}>
  <div class="gal" tabindex="0" aria-label="${esc(t.gallery)}">${c.images.map((src, i) => `<figure>${img(src, `${name} ${label} — ${t.image} ${i + 1}`, "(max-width: 900px) 100vw, 55vw", { eager: selected && i === 0, max: 1200 })}</figure>`).join("")}</div>
  ${c.images.length > 1 ? `<div class="thumbs">${c.images.map((src, i) => `<button type="button" data-i="${i}" aria-label="${esc(t.image)} ${i + 1}"${i === 0 ? ' class="on"' : ""}>${img(src, "", "64px", { max: 256 })}</button>`).join("")}</div>` : ""}
</div>`;
}

function colorDetail(c: DoduraColor, chart: SizeChart | null, lang: Lang, selected: boolean): string {
  const t = T[lang];
  const rows = chart ? sortedRows(chart) : [];
  const label = lang === "en" ? c.colorEn : c.colorTr;
  const base = shopLink(`/products/${c.slug}`, c.slug, lang);
  const chips = c.variants.map((v) => {
    const ok = v.stock > 0 && v.price > 0;
    const row = rows.find((r) => rowMatches(r, v.size));
    const n = sizeLabel(v.size, lang);
    return `<button type="button" data-v="${esc(v.id)}" data-n="${esc(n)}" aria-pressed="false"${ok ? "" : ` disabled aria-label="${esc(`${n} — ${t.soldOut}`)}"`}><b>${esc(n)}</b>${row ? `<small>${cmL(row.min_mm, lang)}–${cmL(row.max_mm, lang)}</small>` : ""}${ok ? "" : `<em>${esc(t.soldOut)}</em>`}</button>`;
  }).join("");
  return `<div class="pd-detail" data-c="${esc(c.slug)}"${selected ? "" : " hidden"}>
  <p class="lbl">${esc(t.color)}: <b>${esc(label)}</b>${c.inStock ? "" : ` <em class="out">${esc(t.allSoldOut)}</em>`}</p>
  ${showPrice(lang) && c.msrp > 0 ? `<p class="price"><b>${money(c.msrp, lang)}</b><small>${esc(t.priceNote)}</small></p>` : ""}
  <ul class="badges"><li>${icon("check")} ${esc(t.badgeYh)}</li><li>${tyLogo} ${esc(t.badgeTy)}</li></ul>
  ${c.variants.length ? `<p class="lbl lbl-s">${esc(t.sizes)}${chart ? ` <small>${esc(t.footCm)}</small>` : ""}</p><div class="pd-sizes" role="group" aria-label="${esc(t.pickSize)}">${chips}</div>` : ""}
  <p class="lbl">${esc(t.whereTitle)}</p>
  <div class="where">
    <a class="btn btn-buy btn-lg btn-full buy" href="${esc(base)}" data-t0="${esc(c.inStock ? t.buyBtn : t.seeBtn)}" data-t1="${esc(t.buyBtnSize)}">${icon("bag")} <span>${esc(c.inStock ? t.buyBtn : t.seeBtn)}</span></a>
    <p class="where-sub">${esc(t.yhSub)}</p>
    ${trendyolBtn(lang)}
  </div>
</div>`;
}

export function modelPage(d: DoduraData, m: DoduraModel, company: Company, lang: Lang, colorSlug: string | null): string {
  const t = T[lang], mt = MODEL_TEXT[lang][m.key];
  const sel = m.colors.find((c) => c.slug === colorSlug) || m.colors.find((c) => c.inStock) || m.colors[0];
  const name = `Dodura ${mt.name}`;
  const param = lang === "en" ? "color" : "renk";
  const self = PATHS.model(lang, m.key);
  const rows = d.sizeChart ? sortedRows(d.sizeChart) : [];
  const usedRows = rows.filter((r) => m.sizes.some((s) => rowMatches(r, s)));
  const others = d.models.filter((x) => x.key !== m.key);
  const swatches = m.colors.map((c) => {
    const label = lang === "en" ? c.colorEn : c.colorTr;
    return `<a href="${self}?${param}=${esc(c.slug)}" data-s="${esc(c.slug)}"${c.slug === sel.slug ? ' aria-current="true"' : ""} title="${esc(label)}"${c.inStock ? "" : ' class="sw-out"'}>${img(c.images[0], `${mt.name} ${label}`, "84px", { max: 256 })}<span>${esc(label)}</span></a>`;
  }).join("");
  const specs: [string, string][] = [...SPECS[lang], [t.weight, mt.weight]];
  const body = `
<section class="sec sec-top"><div class="wrap">
  ${crumbs([[t.home, PATHS.home[lang]], [mt.name, null]])}
  <div class="pd">
    <div class="pd-gal">${m.colors.map((c) => colorGallery(c, name, lang, c.slug === sel.slug)).join("")}</div>
    <div class="pd-info">
      <p class="eyebrow">Dodura · ${esc(t.colors(m.colors.length))}</p>
      <h1>${esc(mt.name)}</h1>
      ${reviewSummary(m, lang)}
      <p class="pd-lead">${esc(mt.lead)}</p>
      <p class="lbl">${esc(t.color)}</p>
      <div class="sw" role="list">${swatches}</div>
      ${m.colors.map((c) => colorDetail(c, d.sizeChart, lang, c.slug === sel.slug)).join("")}
      ${mt.note ? `<p class="pd-note">${esc(mt.note)}</p>` : ""}
      <p class="buy-note">${esc(t.buyNote)}</p>
    </div>
  </div>
</div></section>
${reviewsSection(m, lang)}
<section class="sec sec-alt"><div class="wrap two">
  <div>
    <h2 class="h2">${esc(t.specsTitle)}</h2>
    <dl class="specs">${specs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
  </div>
  ${usedRows.length ? `<div>
    <h2 class="h2">${esc(t.sizeTitle)}</h2>
    <p class="note">${esc(t.sizeHint)}</p>
    <div class="table-wrap"><table class="stable"><thead><tr><th>${esc(t.sizeHead[0])}</th><th>${esc(t.sizeHead[1])}</th></tr></thead>
    <tbody>${usedRows.map((r) => `<tr><td><b>${esc(sizeLabel(r.label, lang))}</b></td><td>${cmL(r.min_mm, lang)} – ${cmL(r.max_mm, lang)} cm</td></tr>`).join("")}</tbody></table></div>
  </div>` : ""}
</div></section>
<section class="sec"><div class="wrap">
  <h2 class="h2">${esc(t.otherModels)}</h2>
  <div class="mgrid mgrid-2">${others.map((x) => modelCard(x, lang)).join("")}</div>
</div></section>
${partnerBand(lang)}
<script>(function(){
var sw=document.querySelectorAll('.sw a'),P=document.querySelectorAll('[data-c]');
sw.forEach(function(a){a.addEventListener('click',function(e){if(e.metaKey||e.ctrlKey)return;e.preventDefault();var s=a.getAttribute('data-s');P.forEach(function(x){x.hidden=x.getAttribute('data-c')!==s});sw.forEach(function(b){if(b===a)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')});history.replaceState(null,'',a.getAttribute('href'))})});
document.querySelectorAll('.pd-detail').forEach(function(box){var buy=box.querySelector('.buy'),base=buy.getAttribute('href'),lab=buy.querySelector('span'),bs=box.querySelectorAll('.pd-sizes button');bs.forEach(function(b){b.addEventListener('click',function(){var on=b.getAttribute('aria-pressed')==='true';bs.forEach(function(x){x.setAttribute('aria-pressed','false')});if(on){buy.href=base;lab.textContent=buy.getAttribute('data-t0');return}b.setAttribute('aria-pressed','true');var u=new URL(base);u.searchParams.set('variant',b.getAttribute('data-v'));buy.href=u.toString();lab.textContent=buy.getAttribute('data-t1').replace('{n}',b.getAttribute('data-n'))})})});
document.querySelectorAll('.gal-wrap').forEach(function(w){var g=w.querySelector('.gal'),t=w.querySelectorAll('.thumbs button');if(!t.length)return;t.forEach(function(b){b.addEventListener('click',function(){var f=g.children[+b.getAttribute('data-i')];g.scrollTo({left:f.offsetLeft-g.offsetLeft,behavior:'smooth'})})});var r;g.addEventListener('scroll',function(){clearTimeout(r);r=setTimeout(function(){var i=Math.round(g.scrollLeft/g.clientWidth);t.forEach(function(b,j){b.classList.toggle('on',j===i)})},60)},{passive:true})});
})()</script>`;
  return shell({
    lang, path: self, alt: PATHS.model(lang === "tr" ? "en" : "tr", m.key),
    title: `${name} — ${lang === "en" ? "handmade leather barefoot" : "el yapımı deri barefoot"}`,
    description: `${name}: ${mt.lead}`.slice(0, 158),
    image: m.cover, body, active: self, models: d.models,
    jsonld: [{
      "@context": "https://schema.org", "@type": "ProductGroup", name, brand: { "@type": "Brand", name: "Dodura" },
      url: `${DODURA_URL}${self}`, image: m.cover ? [m.cover] : undefined,
      // Yorum puanı (kullanıcı 2026-12-20: Trendyol kaynaklı yorumlar da puana dahil; Google pürüz çıkarırsa bakılır)
      aggregateRating: m.reviews.length ? { "@type": "AggregateRating", ratingValue: Number(avgOf(m.reviews).toFixed(1)), reviewCount: m.reviews.length, bestRating: 5, worstRating: 1 } : undefined, variesBy: ["https://schema.org/color", "https://schema.org/size"],
      hasVariant: m.colors.map((c) => ({ "@type": "Product", name: `${name} ${lang === "en" ? c.colorEn : c.colorTr}`, color: lang === "en" ? c.colorEn : c.colorTr, image: c.images[0], url: `${SHOP_URL}/products/${c.slug}` })),
    }],
  }, company);
}

export function partnerPage(d: DoduraData, company: Company, lang: Lang): string {
  const t = T[lang], p = t.partner;
  const colorCount = d.models.reduce((n, m) => n + m.colors.length, 0);
  const pts = p.points.map(([h, x], i) => `<li>${icon(["hand", "photo", "check", "globe"][i] || "check", "ic ic-pt")}<div><b>${esc(h)}</b><span>${esc(x.replace("{models}", String(d.models.length)).replace("{colors}", String(colorCount)))}</span></div></li>`).join("");
  const field = (name: string, label: string, opts: { type?: string; req?: boolean; ac?: string; full?: boolean; max?: number } = {}) =>
    `<label class="fld${opts.full ? " fld-full" : ""}"><span>${esc(label)}${opts.req ? " *" : ` <small>(${esc(p.f.optional)})</small>`}</span><input name="${name}" type="${opts.type || "text"}"${opts.req ? " required" : ""}${opts.ac ? ` autocomplete="${opts.ac}"` : ""} maxlength="${opts.max || 120}"></label>`;
  const body = `
<section class="page-head"><div class="wrap narrow">
  ${crumbs([[t.home, PATHS.home[lang]], [t.nav.partner, null]])}
  <h1>${esc(p.title)}</h1>
  <p class="lead">${esc(p.lead)}</p>
</div></section>
<section class="sec sec-tight"><div class="wrap partner">
  <ul class="points points-1">${pts}</ul>
  <form class="pform" id="pform" novalidate>
    <h2 class="h3">${esc(p.formTitle)}</h2>
    <div class="fgrid">
      ${field("name", p.f.name, { req: true, ac: "name" })}
      ${field("company", p.f.company, { req: true, ac: "organization" })}
      ${field("email", p.f.email, { req: true, type: "email", ac: "email" })}
      ${field("phone", p.f.phone, { type: "tel", ac: "tel", max: 30 })}
      ${field("city", p.f.city, { req: true, ac: "address-level2" })}
      <label class="fld"><span>${esc(p.f.channel)} *</span><select name="channel" required><option value=""></option>${p.channels.map((c) => `<option>${esc(c)}</option>`).join("")}</select></label>
      ${field("web", p.f.web, { full: true, max: 200 })}
      <label class="fld fld-full"><span>${esc(p.f.message)} <small>(${esc(p.f.optional)})</small></span><textarea name="message" rows="4" maxlength="2000"></textarea></label>
    </div>
    <div class="hpf" aria-hidden="true"><label>Website<input type="text" name="website_url" tabindex="-1" autocomplete="off"></label></div>
    <p class="ferr" role="alert" hidden></p>
    <button class="btn btn-main btn-lg btn-full" type="submit">${esc(p.send)}</button>
    <p class="note">${esc(p.privacy)} ${esc(p.orMail)} <a href="mailto:${esc(company.email)}">${esc(company.email)}</a></p>
  </form>
  <div class="pform pdone" id="pdone" hidden role="status">${icon("check", "ic ic-ok")}<p>${esc(p.ok)}</p></div>
</div></section>
<script>(function(){
var f=document.getElementById('pform'),done=document.getElementById('pdone'),err=f.querySelector('.ferr'),btn=f.querySelector('button[type=submit]'),t0=Date.now(),busy=false;
var L=${JSON.stringify({ send: p.send, sending: p.sending, err: p.err, lang })};
function lz(b){var n=0;for(var i=0;i<b.length;i++){if(b[i]===0){n+=8;continue}return n+Math.clz32(b[i])-24}return n}
async function pow(email){try{var ch=await fetch('/pow',{cache:'no-store'}).then(function(r){return r.json()});if(!ch||!ch.salt||!crypto.subtle)return null;var enc=new TextEncoder(),e=email.trim().toLowerCase();for(var i=0;i<2000000;i++){var h=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(ch.salt+'|'+e+'|'+i)));if(lz(h)>=ch.bits){ch.nonce=String(i);return ch}}}catch(x){}return null}
f.addEventListener('submit',async function(ev){ev.preventDefault();if(busy)return;err.hidden=true;
if(!f.checkValidity()){f.reportValidity();return}
busy=true;btn.disabled=true;btn.textContent=L.sending;
var d={};new FormData(f).forEach(function(v,k){d[k]=String(v)});
d._hp=d.website_url||'';delete d.website_url;d._t=Date.now()-t0;d._s=ev.isTrusted?1:0;d.lang=L.lang;d.pow=await pow(d.email||'');
try{var r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)}),j=await r.json().catch(function(){return{}});
if(r.ok&&j.ok){f.hidden=true;done.hidden=false;done.scrollIntoView({block:'center'});return}
err.textContent=j.error||L.err;err.hidden=false}catch(x){err.textContent=L.err;err.hidden=false}
busy=false;btn.disabled=false;btn.textContent=L.send});
})()</script>`;
  return shell({
    lang, path: PATHS.partner[lang], alt: PATHS.partner[lang === "tr" ? "en" : "tr"],
    title: p.title, description: p.metaDesc, body, active: PATHS.partner[lang], models: d.models,
  }, company);
}

export function notFoundPage(company: Company, lang: Lang, models: DoduraModel[] = [], maintenance = false): string {
  const t = T[lang];
  const body = `<section class="sec sec-top"><div class="wrap narrow center"><h1>${esc(maintenance ? t.maintenance : t.notFound)}</h1><p class="lead lead-c">${esc(t.notFoundLead)}</p><div class="actions actions-c"><a class="btn btn-main" href="${PATHS.home[lang]}">${esc(t.home)}</a><a class="btn btn-ghost" href="${esc(storeBuy("404", lang))}">${icon("bag")} ${esc(t.buyAt)}</a></div></div></section>`;
  return shell({ lang, path: "/404", alt: PATHS.home[lang === "tr" ? "en" : "tr"], title: t.notFound, description: t.notFoundLead, body, noindex: true, models }, company);
}

export function sitemapXml(d: DoduraData): string {
  const pairs: [string, string][] = [
    [PATHS.home.tr, PATHS.home.en],
    ...d.models.map((m) => [PATHS.model("tr", m.key), PATHS.model("en", m.key)] as [string, string]),
    [PATHS.partner.tr, PATHS.partner.en],
  ];
  const url = (loc: string, tr: string, en: string) =>
    `<url><loc>${DODURA_URL}${loc}</loc><xhtml:link rel="alternate" hreflang="tr" href="${DODURA_URL}${tr}"/><xhtml:link rel="alternate" hreflang="en" href="${DODURA_URL}${en}"/></url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${pairs.flatMap(([tr, en]) => [url(tr, tr, en), url(en, tr, en)]).join("\n")}\n</urlset>\n`;
}

export function robotsTxt(): string {
  return NOINDEX ? "User-agent: *\nDisallow: /\n" : `User-agent: *\nAllow: /\n\nSitemap: ${DODURA_URL}/sitemap.xml\n`;
}

/** Yol → model (TR ya da EN adı) */
export function modelFromSlug(lang: Lang, slug: string): ModelKey | null {
  const hit = (Object.entries(MODEL_SLUG[lang]) as [ModelKey, string][]).find(([, s]) => s === slug);
  return hit ? hit[0] : null;
}

export const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1f1a16"/><text x="32" y="44" font-family="Georgia, serif" font-size="38" font-weight="700" fill="#e9d9c2" text-anchor="middle">D</text></svg>`;

export type { Texts };

// ── Görünüm ── (mobil önce; keten zemin, koyu kahve yazı, deri taba vurgu)
const CSS = `
@font-face{font-family:Epilogue;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/epilogue-latin-wght-normal.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+20BA,U+2122,U+2212}
@font-face{font-family:Epilogue;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/epilogue-latin-ext-wght-normal.woff2) format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0}
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/inter-latin-wght-normal.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+20BA,U+2122,U+2212}
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/inter-latin-ext-wght-normal.woff2) format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0}
:root{--bg:#f5f0e8;--alt:#ece4d7;--card:#fffdf9;--ink:#1f1a16;--mut:#6b6157;--line:#e2d8c9;--tan:#9c5f2e;--tan-d:#7d4a21;--olive:#55613b;--r:16px;--shadow:0 8px 28px rgba(31,26,22,.09)}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
h1,h2,h3,.h3,.logo,.btn,.mcard-name,.eyebrow,.foot-h,.price b,.nums b{font-family:Epilogue,Inter,system-ui,sans-serif}
a{color:inherit}img{max-width:100%;display:block}
.wrap{width:100%;max-width:1180px;margin:0 auto;padding:0 18px}.narrow{max-width:780px}.center{text-align:center}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;z-index:99;background:#fff;padding:8px 12px;border-radius:8px}
.ic{width:20px;height:20px;flex:none}
/* Üst menü */
.top{position:sticky;top:0;z-index:40;background:rgba(245,240,232,.92);backdrop-filter:saturate(1.3) blur(10px);-webkit-backdrop-filter:saturate(1.3) blur(10px);border-bottom:1px solid var(--line)}
.top-in{display:flex;align-items:center;gap:12px;height:64px}
.logo{font-weight:800;font-size:22px;letter-spacing:.2em;text-decoration:none;color:var(--ink);line-height:1;padding-left:.05em}
.nav-d{display:none;gap:2px;margin-left:auto}.nav-d a{text-decoration:none;font-weight:600;font-size:15px;padding:8px 13px;border-radius:999px;color:var(--mut)}.nav-d a:hover,.nav-d a[aria-current]{color:var(--ink);background:var(--alt)}
.lang{margin-left:auto;text-decoration:none;font:700 13px Inter,sans-serif;letter-spacing:.06em;border:1.5px solid var(--line);border-radius:999px;padding:6px 10px;color:var(--mut)}.lang:hover{border-color:var(--ink);color:var(--ink)}
.menu{position:relative}.menu summary{list-style:none;cursor:pointer;width:44px;height:44px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:5px;border-radius:12px}.menu summary::-webkit-details-marker{display:none}
.menu summary span{width:22px;height:2px;background:var(--ink);border-radius:2px;transition:.2s}
.menu[open] summary span:nth-child(1){transform:translateY(7px) rotate(45deg)}.menu[open] summary span:nth-child(2){opacity:0}.menu[open] summary span:nth-child(3){transform:translateY(-7px) rotate(-45deg)}
.nav-m{position:fixed;left:0;right:0;top:64px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--shadow);padding:10px 18px 20px;display:flex;flex-direction:column}
.nav-m a{text-decoration:none;font-weight:600;font-size:17px;padding:13px 4px;border-bottom:1px solid var(--line)}.nav-m a[aria-current]{color:var(--tan)}.nav-m .btn{margin-top:16px;border:0;justify-content:center}
@media(min-width:960px){.nav-d{display:flex}.menu{display:none}.lang{margin-left:6px}}
/* Düğmeler */
.btn{display:inline-flex;align-items:center;gap:8px;text-decoration:none;font-weight:700;font-size:16px;padding:12px 20px;border-radius:999px;border:2px solid transparent;cursor:pointer;transition:transform .15s,background .15s,color .15s;line-height:1.2;white-space:nowrap}
.btn:active{transform:scale(.97)}.btn-lg{padding:15px 24px;font-size:17px}.btn-sm{padding:8px 14px;font-size:14px}.btn-full{width:100%;justify-content:center}
.btn-main{background:var(--ink);color:#fff}.btn-main:hover{background:#3a3029}.btn-main:disabled{opacity:.6;cursor:wait}
.btn-buy{background:var(--tan);color:#fff}.btn-buy:hover{background:var(--tan-d)}
.btn-ghost{border-color:var(--ink);color:var(--ink);background:transparent}.btn-ghost:hover{background:var(--ink);color:#fff}
.btn-light{background:var(--bg);color:var(--ink)}.btn-light:hover{background:#fff}
/* Bölümler */
.sec{padding:52px 0}.sec-alt{background:var(--alt)}.sec-tight{padding:18px 0 56px}.sec-top{padding:16px 0 44px}
.h2{font-size:clamp(26px,4.6vw,38px);line-height:1.1;letter-spacing:-.025em;margin:0 0 10px}.h3{font-size:22px;margin:0 0 16px;letter-spacing:-.01em}
.sub{color:var(--mut);margin:0 0 28px;max-width:60ch}
.eyebrow{text-transform:uppercase;letter-spacing:.16em;font-size:12px;font-weight:700;color:var(--tan);margin:0 0 12px;display:flex;align-items:center;gap:8px}
.lead{font-size:18px;color:var(--mut);margin:0 0 24px;max-width:58ch}.lead-c{margin-left:auto;margin-right:auto}
.actions{display:flex;flex-wrap:wrap;gap:10px}.actions-c{justify-content:center}
/* Hero */
.hero{padding:26px 0 40px;overflow:hidden}
.hero-in{display:grid;gap:28px;align-items:center}
.hero h1{font-size:clamp(36px,8.4vw,66px);line-height:1.02;letter-spacing:-.04em;margin:0 0 18px;font-weight:800}
.hero h1 em{font-style:normal;color:var(--tan)}
.hero-pics{display:grid;grid-template-columns:1.3fr 1fr;grid-template-rows:1fr 1fr;gap:12px;height:clamp(320px,84vw,560px)}
.hp{position:relative;border-radius:var(--r);overflow:hidden;background:var(--card);display:block;text-decoration:none}.hp img{width:100%;height:100%;object-fit:cover;transition:transform .6s}.hp:hover img{transform:scale(1.04)}
.hp span{position:absolute;left:10px;bottom:10px;background:rgba(255,253,249,.92);font:700 13px Inter,sans-serif;padding:5px 11px;border-radius:999px}
.hp0{grid-row:1/3}
@media(min-width:900px){.hero{padding:52px 0 64px}.hero-in{grid-template-columns:1fr 1.05fr;gap:52px}}
/* Rakamlar */
.nums{border-top:1px solid var(--line);border-bottom:1px solid var(--line);background:var(--card)}
.nums-in{display:grid;grid-template-columns:1fr 1fr;gap:0}.nums-in div{padding:18px 8px;text-align:center;border-right:1px solid var(--line)}.nums-in div:nth-child(2n){border-right:0}
.nums-in div:nth-child(-n+2){border-bottom:1px solid var(--line)}
.nums b{display:block;font-size:clamp(24px,5vw,34px);letter-spacing:-.03em;line-height:1.1}.nums span{color:var(--mut);font-size:14px}
@media(min-width:760px){.nums-in{grid-template-columns:repeat(4,1fr)}.nums-in div{border-bottom:0!important;border-right:1px solid var(--line)!important}.nums-in div:last-child{border-right:0!important}}
/* Model kartları */
.mgrid{display:grid;gap:18px}@media(min-width:720px){.mgrid{grid-template-columns:repeat(3,1fr);gap:22px}.mgrid-2{grid-template-columns:repeat(2,1fr)}}
.mcard{text-decoration:none;background:var(--card);border:1px solid var(--line);border-radius:20px;overflow:hidden;display:flex;flex-direction:column;transition:transform .2s,box-shadow .2s}
.mcard:hover{transform:translateY(-3px);box-shadow:var(--shadow)}
.mcard-img{aspect-ratio:4/3.4;background:#efe7db}.mcard-img img{width:100%;height:100%;object-fit:cover}
.mcard-body{position:relative;padding:16px 18px 18px}.mcard-name{margin:0;font-weight:800;font-size:21px;letter-spacing:-.02em;line-height:1.2}
.mcard-meta{margin:4px 0 12px;color:var(--mut);font-size:14.5px}
.mcard-dots{display:flex;align-items:center;gap:6px}.mcard-dots i{width:34px;height:34px;border-radius:50%;overflow:hidden;border:2px solid var(--card);box-shadow:0 0 0 1px var(--line);background:#efe7db}.mcard-dots img{width:100%;height:100%;object-fit:cover}.mcard-dots span{font-size:13px;color:var(--mut);margin-left:2px}
.mcard-go{position:absolute;right:16px;top:18px;width:38px;height:38px;border-radius:50%;background:var(--bg);display:flex;align-items:center;justify-content:center;color:var(--tan);transition:background .2s,color .2s}.mcard:hover .mcard-go{background:var(--tan);color:#fff}
/* Özellikler */
.points{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.points li{display:flex;gap:14px;align-items:flex-start;background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:16px}
.points b{display:block;font-size:16px;line-height:1.25;margin-bottom:3px}.points span{display:block;color:var(--mut);font-size:14.5px;line-height:1.5}
.ic-pt{width:42px;height:42px;padding:9px;border-radius:12px;background:var(--alt);color:var(--tan)}
.sec-alt .ic-pt{background:var(--bg)}.points li:nth-child(even) .ic-pt{color:var(--olive)}
@media(min-width:640px){.points{grid-template-columns:1fr 1fr}}@media(min-width:1000px){.points{grid-template-columns:repeat(3,1fr)}}
.points-1{grid-template-columns:1fr!important;align-content:start}
/* Bant */
.band{background:var(--ink);color:#f3ebe0;padding:46px 0}.band-in{display:flex;flex-direction:column;gap:20px}.band h2{margin:0 0 8px;font-size:clamp(24px,4.4vw,34px);letter-spacing:-.02em;line-height:1.15}.band p{margin:0;opacity:.82;max-width:56ch}
.eyebrow-l{color:#d9b48c}
@media(min-width:840px){.band-in{flex-direction:row;align-items:center;justify-content:space-between;gap:40px}}
/* Sayfa başı + konum */
.page-head{padding:20px 0 6px}.page-head h1{font-size:clamp(32px,6vw,50px);line-height:1.06;letter-spacing:-.035em;margin:10px 0 14px}
.crumbs{display:flex;flex-wrap:wrap;gap:6px;font-size:14px;color:var(--mut)}.crumbs a{text-decoration:none}.crumbs a:hover{color:var(--tan)}.crumbs i{font-style:normal;opacity:.45}
/* Model sayfası */
.pd{display:grid;gap:26px;margin-top:14px}@media(min-width:900px){.pd{grid-template-columns:1.15fr 1fr;gap:52px;align-items:start}.pd-gal{position:sticky;top:84px}}
[hidden]{display:none!important} /* gizli öğe her zaman gizli: .pform{display:…} "Teşekkürler" kutusunu form gönderilmeden gösteriyordu (kullanıcı 2026-12-20) */
.gal{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;background:#efe7db;scrollbar-width:none;margin:0 -18px}.gal::-webkit-scrollbar{display:none}
@media(min-width:640px){.gal{margin:0;border-radius:22px}}
.gal figure{flex:0 0 100%;margin:0;scroll-snap-align:center;aspect-ratio:1}.gal img{width:100%;height:100%;object-fit:cover}
.thumbs{display:flex;gap:8px;margin-top:10px;overflow-x:auto;scrollbar-width:none}.thumbs button{flex:none;width:62px;height:62px;padding:0;border:2px solid transparent;border-radius:12px;overflow:hidden;cursor:pointer;background:#efe7db}.thumbs button.on{border-color:var(--tan)}.thumbs img{width:100%;height:100%;object-fit:cover}
.pd-info h1{font-size:clamp(34px,6vw,50px);line-height:1.03;letter-spacing:-.035em;margin:0 0 12px;font-weight:800}
.pd-lead{color:var(--mut);font-size:17px;margin:0 0 22px}
.lbl{font-weight:700;margin:0 0 10px;font-size:15px}.lbl b{font-weight:600}.lbl-s{margin-top:4px}.lbl small{font-weight:400;color:var(--mut);font-size:13px}.out{font-style:normal;font-weight:600;color:var(--tan-d);font-size:13px;margin-left:6px}
.sw{display:grid;grid-template-columns:repeat(auto-fill,minmax(76px,1fr));gap:10px;margin:0 0 22px}
.sw a{text-decoration:none;text-align:center;font-size:12px;line-height:1.3;color:var(--mut)}
.sw img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:14px;border:2px solid var(--line);margin-bottom:5px;background:#efe7db;transition:border-color .15s}
.sw a:hover img{border-color:var(--mut)}.sw a[aria-current] img{border-color:var(--ink)}.sw a[aria-current]{color:var(--ink);font-weight:700}.sw-out img{opacity:.55}
.price{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;margin:0 0 18px}.price b{font-size:28px;letter-spacing:-.02em}.price s{color:var(--mut)}.price small{width:100%;color:var(--mut);font-size:13px}
.pd-sizes{display:grid;grid-template-columns:repeat(auto-fill,minmax(70px,1fr));gap:8px;margin:0 0 18px}
.pd-sizes button{font:inherit;color:var(--ink);border:1.5px solid var(--line);background:var(--card);border-radius:12px;padding:8px 4px;text-align:center;line-height:1.2;cursor:pointer;transition:border-color .15s,background .15s}
.pd-sizes button:hover:not(:disabled){border-color:var(--ink)}
.pd-sizes button[aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:#fff}.pd-sizes button[aria-pressed=true] small{color:#d8cfc4}
.pd-sizes b{display:block;font-family:Epilogue,sans-serif;font-size:18px}.pd-sizes small{display:block;color:var(--mut);font-size:11px}
.pd-sizes em{display:block;font-style:normal;font-size:11px;color:var(--tan-d)}
.pd-sizes button:disabled{cursor:not-allowed;opacity:.5;background:transparent}.pd-sizes button:disabled b{text-decoration:line-through}
.pd-note{background:var(--card);border:1px solid var(--line);border-left:3px solid var(--olive);border-radius:10px;padding:10px 14px;font-size:14.5px;margin:16px 0 0}
.buy-note{font-size:13.5px;color:var(--mut);margin:12px 0 0;text-align:center}
/* Teknik + ölçü */
.two{display:grid;gap:40px}@media(min-width:900px){.two{grid-template-columns:1.25fr 1fr;gap:60px}}
.specs{margin:0;background:var(--card);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
.specs div{display:grid;grid-template-columns:minmax(120px,38%) 1fr;gap:12px;padding:12px 16px;border-bottom:1px solid var(--line)}.specs div:last-child{border-bottom:0}
.specs dt{color:var(--mut);font-size:14.5px}.specs dd{margin:0;font-weight:600;font-size:15px}
.table-wrap{overflow-x:auto;margin:10px 0}.stable{width:100%;border-collapse:collapse;background:var(--card);border-radius:14px;overflow:hidden;font-size:15px}
.stable th,.stable td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--line)}.stable th{background:var(--bg);font-size:12.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut)}
.note{font-size:14px;color:var(--mut)}
/* Satış ortaklığı */
.partner{display:grid;gap:28px}@media(min-width:960px){.partner{grid-template-columns:1fr 1.2fr;gap:48px;align-items:start}}
.pform{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:22px;position:relative}
@media(min-width:640px){.pform{padding:30px}}
.fgrid{display:grid;gap:14px;margin-bottom:16px}@media(min-width:640px){.fgrid{grid-template-columns:1fr 1fr}.fld-full{grid-column:1/-1}}
.fld{display:flex;flex-direction:column;gap:6px;font-weight:600;font-size:14.5px}.fld small{font-weight:400;color:var(--mut)}
.fld input,.fld select,.fld textarea{font:16px Inter,sans-serif;color:var(--ink);background:var(--bg);border:1.5px solid var(--line);border-radius:12px;padding:12px 14px;width:100%}
.fld textarea{resize:vertical;min-height:110px}.fld input:focus,.fld select:focus,.fld textarea:focus{outline:none;border-color:var(--tan);background:#fff}
.hpf{position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden}
.ferr{background:#fbeae4;color:#8a2f15;border-radius:10px;padding:10px 14px;font-size:14.5px;margin:0 0 14px}
.pdone{display:flex;gap:14px;align-items:flex-start}.pdone p{margin:0;font-size:17px}.ic-ok{width:36px;height:36px;padding:7px;border-radius:50%;background:var(--olive);color:#fff}
/* Zengin metin */
.rich{font-size:17px}.rich p{margin:0 0 14px}.rich h2{font-size:24px;margin:28px 0 10px}.rich ul,.rich ol{padding-left:22px}.rich a{color:var(--tan-d);font-weight:600}
.noimg{background:#efe7db;width:100%;height:100%}
/* Yorumlar */
.stars{display:inline-flex;gap:2px;vertical-align:middle}.stars svg{width:16px;height:16px;fill:#e2d8c9}.stars svg.on{fill:#d99a2b}.stars-lg svg{width:24px;height:24px}
.rsum{display:inline-flex;align-items:center;gap:8px;text-decoration:none;margin:0 0 14px;font-size:14.5px}.rsum b{font-weight:700}.rsum span{color:var(--mut)}a.rsum:hover span{text-decoration:underline}
.mcard .rsum{margin:6px 0 0;font-size:13.5px}.mcard .rsum .stars svg{width:14px;height:14px}
.rhead{margin-bottom:22px}.rbig{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:6px 0 4px}.rbig b{font-family:Epilogue,sans-serif;font-size:30px;letter-spacing:-.02em}.rbig span{color:var(--mut)}
.rgrid{display:grid;gap:14px}@media(min-width:760px){.rgrid{grid-template-columns:1fr 1fr;gap:18px}}@media(min-width:1100px){.rgrid{grid-template-columns:repeat(3,1fr)}}
.rcard{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:18px;display:flex;flex-direction:column;gap:6px}
.rmeta{margin:4px 0 0;font-size:14px;color:var(--mut)}.rmeta b{color:var(--ink)}.rcolor{margin:0;font-size:13px;color:var(--mut)}
.rtext{margin:6px 0 0;font-size:15.5px;line-height:1.55;white-space:pre-line}
.rimgs{display:flex;gap:8px;margin-top:6px}.rimgs img{width:72px;height:72px;object-fit:cover;border-radius:10px;background:#efe7db}
.rbadge{margin:auto 0 0;padding-top:10px;display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--olive)}.rbadge .ic{width:16px;height:16px}
.rreply{margin-top:8px;padding:10px 12px;border-left:3px solid var(--olive);background:rgba(90,99,60,.07);border-radius:0 10px 10px 0}.rreply b{display:block;font-size:12.5px;color:var(--olive);margin-bottom:3px}.rreply p{margin:0;font-size:14.5px;line-height:1.5;white-space:pre-line}
/* Nereden alınır */
.where{display:flex;flex-direction:column;gap:6px;margin-bottom:4px}.where .ty{margin-top:8px}
.where-sub{margin:0;text-align:center;font-size:13px;color:var(--mut)}
.badges{list-style:none;margin:0 0 18px;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.badges li{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;background:var(--card);border:1px solid var(--line);border-radius:999px;padding:5px 11px 5px 7px}.badges .ic{width:18px;height:18px;color:var(--olive)}
.where-grid{display:grid;gap:16px}@media(min-width:720px){.where-grid{grid-template-columns:1fr 1fr;gap:20px}}
.wcard{position:relative;display:flex;flex-direction:column;gap:6px;text-decoration:none;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:22px 64px 22px 22px;transition:border-color .2s,box-shadow .2s}
.wcard:hover{border-color:var(--ink);box-shadow:var(--shadow)}.wcard b{font-family:Epilogue,sans-serif;font-size:24px;letter-spacing:-.02em}.wcard>span:not(.badge){color:var(--mut);font-size:15px}
.wcard i{position:absolute;right:20px;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:50%;background:var(--bg);display:flex;align-items:center;justify-content:center;color:var(--tan)}
.wcard-main{border-color:var(--tan)}.wcard-main i{background:var(--tan);color:#fff}
.badge{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:var(--olive);background:var(--bg);border-radius:999px;padding:4px 10px 4px 6px}.badge .ic{width:16px;height:16px}.badge-ty{color:var(--tan-d)}
/* Alt bilgi */
.foot{background:#17130f;color:#d9cfc3;padding:46px 0 24px}
.foot .logo{color:#f3ebe0}
.foot-in{display:grid;gap:28px;grid-template-columns:1fr 1fr}.foot-brand{grid-column:1/-1}.foot-brand p{max-width:42ch;font-size:15px;opacity:.8;margin:14px 0 0}
.foot-h{font-weight:700;color:#fff;margin:0 0 10px}.foot-in>div>a{display:block;text-decoration:none;padding:5px 0;font-size:15px;opacity:.8;overflow-wrap:anywhere}.foot-in>div>a:hover{opacity:1;color:#fff}
.foot-legal{border-top:1px solid rgba(255,255,255,.12);margin-top:30px;padding-top:18px;font-size:13px;opacity:.65}
@media(min-width:900px){.foot-in{grid-template-columns:1.4fr 1fr 1fr 1fr}.foot-brand{grid-column:auto}}
:focus-visible{outline:3px solid #d9a86c;outline-offset:2px}
@media(prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
`;
