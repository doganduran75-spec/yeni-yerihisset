// ATTIPAS VİTRİN SİTESİ — sayfa HTML'i (React yok, istemci kodu neredeyse yok: hızlı, çerezsiz, yerihisset düzeninden bağımsız).
// Rota: src/app/attipas-site/[[...path]]/route.ts · Alan adı yönlendirmesi: src/proxy.ts · Veri: ./data.ts · Metinler: ./content.ts
// Satın al düğmeleri yerihisset.com'a (utm_source=attipas.com.tr) gider; sepet / ödeme / üyelik burada yok.
import { safeHtml, isPlainText, plainToHtml } from "../safe-html";
import { rowMatches, cm, sortedRows, type SizeChart } from "../size-chart";
import type { AttipasData, AttipasFamily, AttipasProduct } from "./data";
import { ARTICLES, BUY_FAQ, CARE_HTML, MEASURE_STEPS, SEVEN_POINTS, type Article } from "./content";

export const ATTIPAS_URL = (process.env.ATTIPAS_SITE_URL || "https://attipas.com.tr").replace(/\/$/, "");
export const SHOP_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com").replace(/\/$/, "");
const NOINDEX = process.env.NEXT_PUBLIC_NOINDEX === "true";

export type Company = { title: string; address: string; email: string; whatsapp: string | null; whatsappHours: string | null };

export const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** yerihisset.com bağlantısı — kaynak etiketiyle (analizde "attipas.com.tr'den gelen" ayrı görünür) */
export function shopLink(path: string, content: string): string {
  const u = new URL(path, SHOP_URL);
  u.searchParams.set("utm_source", "attipas.com.tr");
  u.searchParams.set("utm_medium", "referral");
  u.searchParams.set("utm_campaign", "vitrin");
  u.searchParams.set("utm_content", content);
  return u.toString();
}
const productBuy = (p: AttipasProduct) => shopLink(`/products/${p.slug}`, p.slug);
const storeBuy = (content: string) => shopLink("/magaza/attipas", content);

const tl = (n: number) => `${n.toLocaleString("tr-TR", { maximumFractionDigits: 0 })} ₺`;

// Görseller Next'in görsel küçültücüsünden (/_next/image → WebP, telefonda küçük dosya)
const WIDTHS = [256, 384, 640, 828, 1080];
const opt = (src: string, w: number) => `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75`;
function img(src: string | null | undefined, alt: string, sizes: string, opts: { eager?: boolean; max?: number; cls?: string } = {}): string {
  if (!src) return `<div class="noimg ${opts.cls || ""}"></div>`;
  const ws = WIDTHS.filter((w) => w <= (opts.max || 1080));
  const srcset = ws.map((w) => `${opt(src, w)} ${w}w`).join(", ");
  return `<img src="${esc(opt(src, ws[ws.length - 1]))}" srcset="${esc(srcset)}" sizes="${esc(sizes)}" alt="${esc(alt)}"${opts.cls ? ` class="${opts.cls}"` : ""} ${opts.eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}

// ── İkonlar (çizgi) ──
const ICONS: Record<string, string> = {
  shield: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/>',
  toes: '<circle cx="6" cy="8" r="2"/><circle cx="10.5" cy="5.5" r="1.8"/><circle cx="14.8" cy="5.5" r="1.6"/><circle cx="18.5" cy="7.5" r="1.4"/><path d="M6 13c0 5 3 8 7 8s6-3 6-7-3-4-7-4-6 1-6 3z"/>',
  air: '<path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12h16a3 3 0 1 1-3 3"/><path d="M3 16h7"/>',
  feather: '<path d="M20 4c-6 0-12 4-13 12l-3 4"/><path d="M20 4c0 8-5 13-13 12"/><path d="M8 15l6-6"/>',
  grip: '<path d="M3 17c3-3 6 3 9 0s6 3 9 0"/><path d="M3 12c3-3 6 3 9 0s6 3 9 0"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  wash: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/><path d="M9 14a3 3 0 0 0 3 3"/>',
  arrow: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  bag: '<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  chat: '<path d="M4 5h16v11H9l-5 4V5z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
};
const icon = (name: string, cls = "ic") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;

// ── Ortak kabuk ──
type Shell = { path: string; title: string; description: string; body: string; canonical?: string; image?: string | null; jsonld?: object[]; noindex?: boolean; active?: string };

const NAV: [string, string][] = [
  ["/modeller", "Modeller"],
  ["/barefoot", "Barefoot nedir?"],
  ["/olcu-rehberi", "Ölçü rehberi"],
  ["/attipas-hakkinda", "Attipas hakkında"],
  ["/sss", "SSS"],
];

const LOGO = `<a href="/" class="logo" aria-label="Attipas ana sayfa"><span class="logo-word">attipas</span><span class="logo-dots" aria-hidden="true"><i></i><i></i><i></i></span></a>`;

export function shell(s: Shell, company: Company): string {
  const canonical = s.canonical || `${ATTIPAS_URL}${s.path === "/" ? "/" : s.path}`;
  const fullTitle = s.path === "/" ? s.title : `${s.title} | Attipas Türkiye`;
  const ogImage = s.image ? `${ATTIPAS_URL}${opt(s.image, 1080)}` : null;
  const nav = NAV.map(([href, label]) => `<a href="${href}"${s.active === href ? ' aria-current="page"' : ""}>${esc(label)}</a>`).join("");
  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(s.description)}">
<link rel="canonical" href="${esc(canonical)}">
${NOINDEX || s.noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
<meta name="theme-color" content="#fff8f1">
<meta property="og:type" content="website">
<meta property="og:locale" content="tr_TR">
<meta property="og:site_name" content="Attipas Türkiye">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(s.description)}">
<meta property="og:url" content="${esc(canonical)}">
${ogImage ? `<meta property="og:image" content="${esc(ogImage)}">\n<meta name="twitter:card" content="summary_large_image">` : ""}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/outfit-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style>
${(s.jsonld || []).map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("\n")}
</head>
<body>
<a class="skip" href="#icerik">İçeriğe geç</a>
<header class="top">
  <div class="wrap top-in">
    ${LOGO}
    <nav class="nav-d" aria-label="Ana menü">${nav}</nav>
    <a class="btn btn-sm btn-buy top-buy" href="${esc(storeBuy("ust-menu"))}">${icon("bag")}<span>Satın al</span></a>
    <details class="menu">
      <summary aria-label="Menü"><span></span><span></span><span></span></summary>
      <nav class="nav-m" aria-label="Menü">${nav}<a href="/bakim">Bakım</a><a href="/iletisim">İletişim</a><a class="btn btn-buy" href="${esc(storeBuy("mobil-menu"))}">${icon("bag")} yerihisset.com'da satın al</a></nav>
    </details>
  </div>
</header>
<main id="icerik">
${s.body}
</main>
<footer class="foot">
  <div class="wrap foot-in">
    <div class="foot-brand">
      ${LOGO}
      <p>Bebeklerin ilk adımları için çorap kadar hafif barefoot ayakkabı. Türkiye'de satış ve destek: <a href="${esc(shopLink("/", "alt-bilgi"))}">YeriHisset</a>.</p>
    </div>
    <div>
      <p class="foot-h">Attipas</p>
      <a href="/modeller">Modeller</a><a href="/attipas-hakkinda">Attipas hakkında</a><a href="/olcu-rehberi">Ölçü rehberi</a><a href="/bakim">Bakım</a>
    </div>
    <div>
      <p class="foot-h">Rehber</p>
      ${ARTICLES.map((a) => `<a href="/${a.slug}">${esc(a.title)}</a>`).join("")}<a href="/sss">Sıkça sorulan sorular</a>
    </div>
    <div>
      <p class="foot-h">Satış ve destek</p>
      <a href="${esc(storeBuy("alt-bilgi"))}">Satın al (yerihisset.com)</a>
      <a href="/iletisim">İletişim</a>
      <a href="${esc(shopLink("/iade-degisim", "alt-bilgi"))}">İade ve değişim</a>
      <a href="${esc(shopLink("/gizlilik", "alt-bilgi"))}">Gizlilik</a>
    </div>
  </div>
  <div class="wrap foot-legal">© ${new Date().getFullYear()} ${esc(company.title)} · Bu sitede çerez kullanılmaz; satın alma işlemleri yerihisset.com'da yapılır.</div>
</footer>
</body>
</html>`;
}

// ── Parçalar ──
function familyCard(f: AttipasFamily, sizesFor?: (f: AttipasFamily) => string[]): string {
  const first = f.products[0];
  const colors = f.products.length;
  const sizes = sizesFor ? sizesFor(f) : [];
  return `<a class="card" href="/model/${esc(first.slug)}"${sizes.length ? ` data-sizes="${esc(sizes.join(" "))}"` : ' data-sizes=""'}>
  <div class="card-img">${img(f.cover, `Attipas ${f.name}`, "(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw", { max: 640 })}${f.inStock ? "" : '<span class="tag tag-out">Tükendi</span>'}</div>
  <div class="card-body">
    <p class="card-name">${esc(f.name)}</p>
    <p class="card-meta">${colors > 1 ? `${colors} renk` : esc(first.color || "Tek renk")}${first.price > 0 ? ` · <b>${tl(first.price)}</b>` : ""}</p>
  </div>
</a>`;
}

const inStockSizes = (f: AttipasFamily) =>
  [...new Set(f.products.flatMap((p) => p.variants.filter((v) => v.stock > 0 && v.price > 0).map((v) => v.size.replace(",", "."))))];

function pointsGrid(compact = false): string {
  return `<ul class="points${compact ? " points-c" : ""}">${SEVEN_POINTS.map((p) => `<li>${icon(p.icon, "ic ic-pt")}<div><b>${esc(p.title)}</b><span>${esc(p.text)}</span></div></li>`).join("")}</ul>`;
}

function sizeTable(chart: SizeChart | null, highlight?: Set<string>): string {
  if (!chart) return "";
  const rows = sortedRows(chart);
  return `<div class="table-wrap"><table class="sizes">
<thead><tr><th>Numara</th><th>Beden</th><th>Ayak uzunluğu</th><th>Yaklaşık yaş</th></tr></thead>
<tbody>${rows.map((r) => `<tr${highlight && [...highlight].some((h) => rowMatches(r, h)) ? ' class="on"' : ""}><td><b>${esc(r.label)}</b></td><td>${esc(r.alt || "")}</td><td>${cm(r.min_mm)} – ${cm(r.max_mm)} cm</td><td>${esc(r.note || "")}</td></tr>`).join("")}</tbody>
</table></div>${chart.note ? `<p class="note">${esc(chart.note)}</p>` : ""}`;
}

function faqList(items: { q: string; a: string }[]): string {
  return `<div class="faq">${items.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("")}</div>`;
}

const buyBand = (content: string) => `<section class="band">
  <div class="wrap band-in">
    <div><h2>Attipas'ı yerihisset.com'dan alın</h2><p>Güvenli ödeme, hızlı kargo, 14 gün içinde ücretsiz değişim ve iade.</p></div>
    <a class="btn btn-buy btn-lg" href="${esc(storeBuy(content))}">${icon("bag")} Tüm modeller yerihisset.com'da</a>
  </div>
</section>`;

const crumbs = (items: [string, string | null][]) =>
  `<nav class="crumbs" aria-label="Konum">${items.map(([label, href], i) => (href ? `<a href="${href}">${esc(label)}</a>` : `<span aria-current="page">${esc(label)}</span>`) + (i < items.length - 1 ? "<i>›</i>" : "")).join("")}</nav>`;

const orgJson = (company: Company) => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Attipas Türkiye",
  url: ATTIPAS_URL,
  brand: { "@type": "Brand", name: "Attipas" },
  parentOrganization: { "@type": "Organization", name: "YeriHisset", url: SHOP_URL, legalName: company.title },
});

// ── Sayfalar ──
export function homePage(d: AttipasData, company: Company): string {
  const featured = d.families.filter((f) => f.inStock).slice(0, 8);
  const heroImgs = d.families.filter((f) => f.cover).slice(0, 3);
  const chartRows = d.sizeChart ? sortedRows(d.sizeChart) : [];
  const body = `
<section class="hero">
  <div class="wrap hero-in">
    <div class="hero-txt">
      <p class="eyebrow">Barefoot ilk adım ayakkabısı</p>
      <h1>İlk adımlar için <em>çorap kadar hafif</em> ayakkabı</h1>
      <p class="lead">Güney Kore'de yedi yıllık araştırmayla geliştirildi. Geniş burunlu, kaymaz ve esnek tabanlı; çorap gibi giyilir, makinede yıkanır.</p>
      <div class="actions">
        <a class="btn btn-main btn-lg" href="/modeller">Modelleri gör ${icon("arrow")}</a>
        <a class="btn btn-ghost btn-lg" href="${esc(storeBuy("ana-sayfa-ust"))}">${icon("bag")} Satın al</a>
      </div>
    </div>
    <div class="hero-pics">${heroImgs.map((f, i) => `<a href="/model/${esc(f.products[0].slug)}" class="hp hp${i}">${img(f.cover, `Attipas ${f.name}`, i === 0 ? "(max-width: 768px) 60vw, 30vw" : "(max-width: 768px) 40vw, 20vw", { eager: true, max: 828 })}</a>`).join("")}</div>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <h2 class="h2">Attipas'ı farklı kılan 7 özellik</h2>
    <p class="sub">Seul'de yürümeyi öğrenen bebekler üzerinde yapılan yedi yıllık çalışmanın ürünü.</p>
    ${pointsGrid()}
  </div>
</section>

<section class="sec sec-alt">
  <div class="wrap">
    <div class="sec-head"><h2 class="h2">Modeller</h2><a class="more" href="/modeller">Tümünü gör ${icon("arrow")}</a></div>
    <div class="grid">${featured.map((f) => familyCard(f)).join("")}</div>
  </div>
</section>

<section class="sec">
  <div class="wrap two">
    <div>
      <h2 class="h2">Barefoot ne demek?</h2>
      <p>Barefoot, “yalınayak” demek. Barefoot ayakkabı ayağı korur ama ayağın işini onun yerine yapmaya çalışmaz: <b>ince ve esnek taban</b>, <b>geniş burun</b>, <b>düz taban</b> ve <b>hafiflik</b>.</p>
      <div class="links">${ARTICLES.map((a) => `<a class="link-card" href="/${a.slug}"><b>${esc(a.title)}</b><span>${esc(a.lead.slice(0, 110))}…</span>${icon("arrow")}</a>`).join("")}</div>
    </div>
    <div class="size-teaser">
      <h2 class="h2">${icon("ruler", "ic ic-h")} Doğru numara</h2>
      <p>Numara yaşa göre değil, ayak uzunluğuna göre seçilir.</p>
      ${chartRows.length ? `<ul class="mini-sizes">${chartRows.map((r) => `<li><b>${esc(r.label)}</b><span>${cm(r.min_mm)}–${cm(r.max_mm)} cm</span><small>${esc(r.note || "")}</small></li>`).join("")}</ul>` : ""}
      <a class="btn btn-main" href="/olcu-rehberi">Numaramı bul ${icon("arrow")}</a>
    </div>
  </div>
</section>

${d.brand.faq.length ? `<section class="sec sec-alt"><div class="wrap narrow"><h2 class="h2">Sık sorulanlar</h2>${faqList([...d.brand.faq.slice(0, 3), BUY_FAQ[0]])}<p class="center"><a class="more" href="/sss">Tüm sorular ${icon("arrow")}</a></p></div></section>` : ""}

${buyBand("ana-sayfa-alt")}`;
  return shell({
    path: "/",
    title: "Attipas Türkiye — Barefoot İlk Adım Ayakkabısı",
    description: "Attipas barefoot ilk adım ayakkabıları: çorap kadar hafif, geniş burunlu, kaymaz ve esnek tabanlı. Modeller, ölçü rehberi ve barefoot rehberi.",
    image: heroImgs[0]?.cover,
    body,
    jsonld: [orgJson(company), { "@context": "https://schema.org", "@type": "WebSite", name: "Attipas Türkiye", url: ATTIPAS_URL, inLanguage: "tr-TR" }],
  }, company);
}

export function collectionPage(d: AttipasData, company: Company): string {
  const chartRows = d.sizeChart ? sortedRows(d.sizeChart) : [];
  const sizeLabels = chartRows.length ? chartRows.map((r) => r.label.replace(",", ".")) : [...new Set(d.families.flatMap(inStockSizes))].sort((a, b) => parseFloat(a) - parseFloat(b));
  const chips = sizeLabels.map((s) => {
    const row = chartRows.find((r) => r.label.replace(",", ".") === s);
    return `<button type="button" class="chip" data-size="${esc(s)}">${esc(s.replace(".", ","))}${row?.note ? `<small>${esc(row.note)}</small>` : ""}</button>`;
  }).join("");
  const body = `
<section class="page-head"><div class="wrap">
  ${crumbs([["Ana sayfa", "/"], ["Modeller", null]])}
  <h1>Attipas modelleri</h1>
  <p class="lead">${d.families.length} model, ${d.products.length} renk. Numaranızı seçin, stokta olanları görün; satın almak için modele dokunun.</p>
</div></section>
<section class="sec sec-tight"><div class="wrap">
  <div class="chips" role="group" aria-label="Numaraya göre süz"><button type="button" class="chip on" data-size="">Tümü</button>${chips}</div>
  <p class="filter-note" hidden>Bu numarada stokta model yok. <a href="/olcu-rehberi">Ölçü rehberine</a> bakın ya da <a href="${esc(storeBuy("koleksiyon-bos"))}">yerihisset.com</a>'da stok gelince haber alın.</p>
  <div class="grid" id="models">${d.families.map((f) => familyCard(f, inStockSizes)).join("")}</div>
</div></section>
${buyBand("koleksiyon")}
<script>(function(){var c=document.querySelectorAll('.chip'),g=document.querySelectorAll('#models .card'),n=document.querySelector('.filter-note');c.forEach(function(b){b.addEventListener('click',function(){var s=b.getAttribute('data-size'),k=0;c.forEach(function(x){x.classList.toggle('on',x===b)});g.forEach(function(a){var ok=!s||(' '+a.getAttribute('data-sizes')+' ').indexOf(' '+s+' ')>-1;a.hidden=!ok;if(ok)k++});n.hidden=k>0})})})()</script>`;
  return shell({
    path: "/modeller",
    title: "Attipas Modelleri",
    description: `Attipas barefoot ilk adım ayakkabısı modelleri: ${d.families.slice(0, 6).map((f) => f.name).join(", ")} ve daha fazlası. Numaraya göre stoktakileri görün.`,
    image: d.families[0]?.cover,
    body,
    active: "/modeller",
  }, company);
}

export function modelPage(d: AttipasData, p: AttipasProduct, company: Company): string {
  const fam = d.families.find((f) => f.slug === p.familySlug);
  const siblings = fam?.products || [p];
  const rows = d.sizeChart ? sortedRows(d.sizeChart) : [];
  const desc = p.description ? (isPlainText(p.description) ? plainToHtml(p.description) : safeHtml(p.description)) : "";
  const others = d.families.filter((f) => f.slug !== p.familySlug && f.inStock).slice(0, 4);
  const sizeChips = p.variants.map((v) => {
    const row = rows.find((r) => rowMatches(r, v.size));
    const ok = v.stock > 0 && v.price > 0;
    return `<li class="${ok ? "ok" : "no"}"><b>${esc(v.size.replace(".", ","))}</b>${row ? `<small>${cm(row.min_mm)}–${cm(row.max_mm)} cm</small>` : ""}${ok ? "" : "<em>tükendi</em>"}</li>`;
  }).join("");
  const buyText = p.inStock ? "yerihisset.com'da satın al" : "yerihisset.com'da gör";
  const name = `Attipas ${p.family}`;
  const body = `
<section class="sec sec-top"><div class="wrap">
  ${crumbs([["Ana sayfa", "/"], ["Modeller", "/modeller"], [p.family, null]])}
  <div class="pd">
    <div class="pd-gal">
      <div class="gal" id="gal" tabindex="0" aria-label="Ürün görselleri">${p.images.map((src, i) => `<figure id="g${i}">${img(src, `${name} ${p.color} — görsel ${i + 1}`, "(max-width: 900px) 100vw, 55vw", { eager: i === 0 })}</figure>`).join("")}</div>
      ${p.images.length > 1 ? `<div class="thumbs">${p.images.map((src, i) => `<button type="button" data-i="${i}" aria-label="Görsel ${i + 1}"${i === 0 ? ' class="on"' : ""}>${img(src, "", "72px", { max: 256 })}</button>`).join("")}</div>` : ""}
    </div>
    <div class="pd-info">
      <p class="eyebrow">Attipas · barefoot ilk adım ayakkabısı</p>
      <h1>${esc(p.family)}${p.color ? ` <span class="pd-color">${esc(p.color)}</span>` : ""}</h1>
      ${p.price > 0 ? `<p class="price">${p.compareAt ? `<s>${tl(p.compareAt)}</s>` : ""}<b>${tl(p.price)}</b><small>yerihisset.com fiyatı</small></p>` : ""}
      ${siblings.length > 1 ? `<div class="pd-block"><p class="lbl">Renkler</p><div class="swatches">${siblings.map((s) => `<a href="/model/${esc(s.slug)}"${s.slug === p.slug ? ' aria-current="true"' : ""} title="${esc(s.color || s.family)}">${img(s.images[0], `${s.family} ${s.color}`, "64px", { max: 256 })}<span>${esc(s.color || "—")}</span></a>`).join("")}</div></div>` : ""}
      ${p.variants.length ? `<div class="pd-block"><p class="lbl">Numaralar <a href="/olcu-rehberi">Numaramı bul</a></p><ul class="pd-sizes">${sizeChips}</ul></div>` : ""}
      <a class="btn btn-buy btn-lg btn-full" href="${esc(productBuy(p))}">${icon("bag")} ${buyText}</a>
      <p class="buy-note">Sipariş, ödeme, kargo ve 14 gün ücretsiz değişim / iade yerihisset.com üzerinden.</p>
      ${p.shortDescription ? `<p class="pd-short">${esc(p.shortDescription)}</p>` : ""}
      ${pointsGrid(true)}
    </div>
  </div>
</div></section>
${desc ? `<section class="sec sec-alt"><div class="wrap narrow"><h2 class="h2">Ürün hakkında</h2><div class="rich">${desc}</div></div></section>` : ""}
${rows.length ? `<section class="sec"><div class="wrap narrow"><h2 class="h2">Ölçü tablosu</h2>${sizeTable(d.sizeChart, new Set(p.variants.filter((v) => v.stock > 0).map((v) => v.size)))}<p><a class="more" href="/olcu-rehberi">Ayak nasıl ölçülür? ${icon("arrow")}</a></p></div></section>` : ""}
${others.length ? `<section class="sec sec-alt"><div class="wrap"><div class="sec-head"><h2 class="h2">Diğer modeller</h2><a class="more" href="/modeller">Tümü ${icon("arrow")}</a></div><div class="grid">${others.map((f) => familyCard(f)).join("")}</div></div></section>` : ""}
<div class="sticky-buy"><div><b>${esc(p.family)}</b>${p.price > 0 ? `<span>${tl(p.price)}</span>` : ""}</div><a class="btn btn-buy" href="${esc(productBuy(p))}">${icon("bag")} Satın al</a></div>
<script>(function(){var g=document.getElementById('gal'),t=document.querySelectorAll('.thumbs button');if(!g||!t.length)return;t.forEach(function(b){b.addEventListener('click',function(){var f=g.children[+b.getAttribute('data-i')];g.scrollTo({left:f.offsetLeft-g.offsetLeft,behavior:'smooth'})})});var r;g.addEventListener('scroll',function(){clearTimeout(r);r=setTimeout(function(){var i=Math.round(g.scrollLeft/g.clientWidth);t.forEach(function(b,j){b.classList.toggle('on',j===i)})},60)},{passive:true})})()</script>`;
  return shell({
    path: `/model/${p.slug}`,
    // Satış sayfası yerihisset.com'da; Google aynı ürünü iki sitede yarıştırmasın → asıl adres yerihisset ürün sayfası
    canonical: `${SHOP_URL}/products/${p.slug}`,
    title: `${name}${p.color ? ` ${p.color}` : ""} — Barefoot İlk Adım Ayakkabısı`,
    description: (p.shortDescription || `${name} barefoot ilk adım ayakkabısı: çorap kadar hafif, geniş burunlu, kaymaz esnek taban.`).slice(0, 155),
    image: p.images[0],
    body,
    active: "/modeller",
  }, company);
}

function articleShell(path: string, title: string, description: string, lead: string, html: string, company: Company, extra = "", jsonld: object[] = []): string {
  const body = `
<section class="page-head"><div class="wrap narrow">
  ${crumbs([["Ana sayfa", "/"], [title, null]])}
  <h1>${esc(title)}</h1>
  ${lead ? `<p class="lead">${esc(lead)}</p>` : ""}
</div></section>
<section class="sec sec-tight"><div class="wrap narrow"><div class="rich">${html}</div>${extra}</div></section>
${buyBand(path.replace(/^\//, "") || "sayfa")}`;
  return shell({ path, title, description, body, active: path, jsonld }, company);
}

export function articlePage(a: Article, company: Company): string {
  const others = ARTICLES.filter((x) => x.slug !== a.slug);
  const extra = `<div class="links links-after">${others.map((o) => `<a class="link-card" href="/${o.slug}"><b>${esc(o.title)}</b><span>${esc(o.lead.slice(0, 110))}…</span>${icon("arrow")}</a>`).join("")}<a class="link-card" href="/modeller"><b>Attipas modelleri</b><span>Barefoot ilk adım ayakkabılarını renk ve numaraya göre inceleyin.</span>${icon("arrow")}</a></div>`;
  return articleShell(`/${a.slug}`, a.title, a.description, a.lead, a.body, company, extra, [{
    "@context": "https://schema.org", "@type": "Article", headline: a.title, description: a.description, inLanguage: "tr-TR",
    dateModified: a.updated, mainEntityOfPage: `${ATTIPAS_URL}/${a.slug}`, publisher: { "@type": "Organization", name: "Attipas Türkiye", url: ATTIPAS_URL },
  }]);
}

export function aboutPage(d: AttipasData, company: Company): string {
  const about = d.brand.about ? safeHtml(d.brand.about) : `<p>${esc(d.brand.intro)}</p>`;
  return articleShell("/attipas-hakkinda", "Attipas hakkında", "Attipas: Seul'de yedi yıllık araştırmanın ardından 2011'de çıkan, patentli barefoot ilk adım ayakkabısı. Bilimsel 7 nokta.",
    "Güney Kore'den, bebeklerin ilk adımları için.", about + `<h2 id="7-ozellik">Bilimsel 7 nokta</h2>`, company, pointsGrid(), [orgJson(company)]);
}

export function sizePage(d: AttipasData, company: Company): string {
  const rows = d.sizeChart ? sortedRows(d.sizeChart) : [];
  const calc = rows.length ? `
<div class="calc" id="calc">
  <label for="mm"><b>Ayak uzunluğu</b> — mm ya da cm</label>
  <div class="calc-row"><input id="mm" type="text" inputmode="decimal" autocomplete="off" placeholder="ör. 118 ya da 11,8"></div>
  <p class="calc-out" aria-live="polite">Ölçüyü girin, numarayı söyleyelim.</p>
</div>
<script>(function(){var R=${JSON.stringify(rows.map((r) => ({ l: esc(r.label), a: esc(r.alt || ""), n: esc(r.note || ""), min: r.min_mm, max: r.max_mm }))).replace(/</g, "\\u003c")},up=${Number(d.sizeChart?.grow_up_mm) || 0},i=document.getElementById('mm'),o=document.querySelector('.calc-out');i.addEventListener('input',function(){var v=parseFloat(String(i.value).replace(',','.'));if(v>0&&v<30)v=v*10;if(!(v>=60&&v<=250)){o.textContent='Ölçüyü girin, numarayı söyleyelim.';return}var k=-1;for(var j=0;j<R.length;j++){if(v>=R[j].min-0.5&&v<=R[j].max+0.5){k=j;break}}if(k<0){o.textContent=v<R[0].min?'Bu ölçü en küçük numaradan da küçük: '+R[0].l+' numara büyük gelebilir.':'Bu ölçü tablodaki en büyük numarayı ('+R[R.length-1].l+') aşıyor.';return}var r=R[k],edge=v>=r.max-up&&R[k+1];o.innerHTML=edge?'Ölçünüz <b>'+r.l+'</b> numaranın üst sınırında; büyüme payı için <b>'+R[k+1].l+' numara</b> öneriyoruz.':'Önerilen numara: <b>'+r.l+'</b>'+(r.a?' ('+r.a+')':'')+(r.n?' · '+r.n:'')})})()</script>` : "";
  const html = `<h2>Ayak nasıl ölçülür?</h2><ol class="steps">${MEASURE_STEPS.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>${calc}<h2>Attipas ölçü tablosu</h2>${sizeTable(d.sizeChart)}<p>Çocuk ayağı hızlı büyür; numarayı 2–3 ayda bir kontrol edin. Numara olmazsa yerihisset.com'dan aldığınız üründe 14 gün içinde ücretsiz değişim hakkınız var.</p>`;
  return articleShell("/olcu-rehberi", "Ölçü rehberi", "Attipas ölçü tablosu ve bebeğin ayağını ölçme adımları. Ayak uzunluğunu girin, doğru numarayı öğrenin.",
    "Doğru numara yaşa göre değil, ayak uzunluğuna göre seçilir.", html, company);
}

export function carePage(company: Company): string {
  return articleShell("/bakim", "Bakım rehberi", "Attipas nasıl yıkanır ve kurutulur? Makinede yıkama, kurutma ve günlük kullanım önerileri.",
    "Attipas çabuk kirlenir ama kolay temizlenir.", CARE_HTML, company);
}

export function faqPage(d: AttipasData, company: Company): string {
  const items = [...d.brand.faq, ...BUY_FAQ];
  return articleShell("/sss", "Sıkça sorulan sorular", "Attipas hakkında sık sorulan sorular: barefoot mu, hangi yaş için, numara seçimi, yıkama, satın alma ve iade.",
    "", faqList(items), company, "", [{
      "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: items.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    }]);
}

export function contactPage(company: Company): string {
  const wa = company.whatsapp ? `https://wa.me/${company.whatsapp}?text=${encodeURIComponent("Merhaba, Attipas hakkında bir sorum var.")}` : null;
  const html = `
<div class="contact">
  ${wa ? `<a class="contact-card" href="${esc(wa)}" rel="noopener">${icon("chat", "ic ic-h")}<b>WhatsApp</b><span>${esc(company.whatsappHours || "Mesajlarınızı en kısa sürede yanıtlıyoruz.")}</span></a>` : ""}
  <a class="contact-card" href="mailto:${esc(company.email)}">${icon("mail", "ic ic-h")}<b>E-posta</b><span>${esc(company.email)}</span></a>
</div>
<h2>Sipariş ve iade</h2>
<p>Attipas siparişleri yerihisset.com üzerinden alınır; siparişinizle ilgili her konuda <a href="${esc(shopLink("/iletisim", "iletisim"))}">YeriHisset iletişim sayfasından</a> ya da yukarıdaki kanallardan bize ulaşabilirsiniz.</p>
<h2>İş birliği ve toptan satış</h2>
<p>Mağazanızda Attipas satmak ya da iş birliği yapmak isterseniz e-postayla yazın.</p>
<h2>Satıcı bilgileri</h2>
<p>${esc(company.title)}<br>${esc(company.address)}</p>`;
  return articleShell("/iletisim", "İletişim", "Attipas Türkiye iletişim: WhatsApp, e-posta, sipariş ve iş birliği.", "Sorularınız, siparişleriniz ve iş birlikleri için.", html, company);
}

export function notFoundPage(company: Company): string {
  const body = `<section class="sec sec-top"><div class="wrap narrow center"><h1>Sayfa bulunamadı</h1><p class="lead">Aradığınız sayfa taşınmış ya da kaldırılmış olabilir.</p><div class="actions actions-c"><a class="btn btn-main" href="/modeller">Modellere bak</a><a class="btn btn-ghost" href="/">Ana sayfa</a></div></div></section>`;
  return shell({ path: "/404", title: "Sayfa bulunamadı", description: "Aradığınız sayfa bulunamadı.", body, noindex: true }, company);
}

export function sitemapXml(d: AttipasData): string {
  // Model sayfaları yerihisset ürün sayfasını asıl adres gösterdiği için haritada yok
  const paths = ["/", "/modeller", ...ARTICLES.map((a) => `/${a.slug}`), "/attipas-hakkinda", "/olcu-rehberi", "/bakim", "/sss", "/iletisim"];
  void d;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `<url><loc>${ATTIPAS_URL}${p}</loc></url>`).join("\n")}\n</urlset>\n`;
}

export function robotsTxt(): string {
  return NOINDEX ? "User-agent: *\nDisallow: /\n" : `User-agent: *\nAllow: /\n\nSitemap: ${ATTIPAS_URL}/sitemap.xml\n`;
}

export const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#f0644b"/><text x="32" y="44" font-family="Arial, sans-serif" font-size="36" font-weight="800" fill="#fff" text-anchor="middle">a</text></svg>`;

// ── Görünüm ── (mobil önce; renkler: krem zemin, lacivert yazı, mercan vurgu)
const CSS = `
@font-face{font-family:Outfit;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/outfit-latin-wght-normal.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+20BA,U+2122,U+2212}
@font-face{font-family:Outfit;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/outfit-latin-ext-wght-normal.woff2) format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0}
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/inter-latin-wght-normal.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+20BA,U+2122,U+2212}
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/inter-latin-ext-wght-normal.woff2) format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1E9F,U+20A0-20AB,U+20AD-20C0}
:root{--bg:#fff8f1;--alt:#fdeee2;--card:#fff;--ink:#1f2b45;--mut:#5d6679;--line:#efe1d4;--coral:#f0644b;--coral-d:#d94e36;--teal:#2f8f8a;--sun:#ffd36b;--r:18px;--shadow:0 6px 24px rgba(31,43,69,.08)}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
h1,h2,h3,.logo-word,.btn,.card-name,.eyebrow,.foot-h,.price b{font-family:Outfit,Inter,system-ui,sans-serif}
a{color:inherit}img{max-width:100%;display:block}
.wrap{width:100%;max-width:1160px;margin:0 auto;padding:0 18px}.narrow{max-width:780px}.center{text-align:center}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;z-index:99;background:#fff;padding:8px 12px;border-radius:8px}
.ic{width:20px;height:20px;flex:none}.ic-h{width:26px;height:26px;color:var(--coral)}
/* Üst menü */
.top{position:sticky;top:0;z-index:40;background:rgba(255,248,241,.92);backdrop-filter:saturate(1.4) blur(10px);-webkit-backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid var(--line)}
.top-in{display:flex;align-items:center;gap:14px;height:62px}
.logo{display:inline-flex;align-items:flex-end;gap:4px;text-decoration:none}
.logo-word{font-weight:800;font-size:27px;letter-spacing:-.03em;color:var(--coral);line-height:1}
.logo-dots{display:inline-flex;gap:3px;margin-bottom:5px}.logo-dots i{width:6px;height:6px;border-radius:50%;background:var(--teal)}.logo-dots i:nth-child(2){background:var(--sun)}.logo-dots i:nth-child(3){background:var(--ink)}
.nav-d{display:none;gap:4px;margin-left:auto}.nav-d a{text-decoration:none;font-weight:600;font-size:15px;padding:8px 12px;border-radius:999px;color:var(--mut)}.nav-d a:hover,.nav-d a[aria-current]{color:var(--ink);background:var(--alt)}
.top-buy{margin-left:auto}
.menu{position:relative}.menu summary{list-style:none;cursor:pointer;width:44px;height:44px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:5px;border-radius:12px}.menu summary::-webkit-details-marker{display:none}
.menu summary span{width:22px;height:2px;background:var(--ink);border-radius:2px;transition:.2s}
.menu[open] summary span:nth-child(1){transform:translateY(7px) rotate(45deg)}.menu[open] summary span:nth-child(2){opacity:0}.menu[open] summary span:nth-child(3){transform:translateY(-7px) rotate(-45deg)}
.nav-m{position:fixed;left:0;right:0;top:62px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--shadow);padding:10px 18px 20px;display:flex;flex-direction:column}
.nav-m a{text-decoration:none;font-weight:600;font-size:17px;padding:13px 4px;border-bottom:1px solid var(--line)}.nav-m a[aria-current]{color:var(--coral)}.nav-m .btn{margin-top:16px;border:0;justify-content:center}
@media(min-width:960px){.nav-d{display:flex}.menu{display:none}.top-buy{margin-left:8px}}
/* Düğmeler */
.btn{display:inline-flex;align-items:center;gap:8px;text-decoration:none;font-weight:700;font-size:16px;padding:12px 20px;border-radius:999px;border:2px solid transparent;cursor:pointer;transition:transform .15s,background .15s;line-height:1.2}
.btn:active{transform:scale(.97)}.btn-lg{padding:15px 24px;font-size:17px}.btn-sm{padding:8px 14px;font-size:14px}.btn-full{width:100%;justify-content:center}
.btn-main{background:var(--ink);color:#fff}.btn-main:hover{background:#2c3a5c}
.btn-buy{background:var(--coral);color:#fff}.btn-buy:hover{background:var(--coral-d)}
.btn-ghost{border-color:var(--ink);color:var(--ink);background:transparent}.btn-ghost:hover{background:var(--ink);color:#fff}
.more{display:inline-flex;align-items:center;gap:6px;font-weight:700;color:var(--coral-d);text-decoration:none}.more .ic{width:18px;height:18px}
/* Bölümler */
.sec{padding:48px 0}.sec-alt{background:var(--alt)}.sec-tight{padding:24px 0 48px}.sec-top{padding:18px 0 40px}
.h2{font-size:clamp(24px,4.5vw,34px);line-height:1.15;letter-spacing:-.02em;margin:0 0 10px;display:flex;align-items:center;gap:10px}
.sub{color:var(--mut);margin:0 0 26px}
.sec-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-bottom:20px}.sec-head .h2{margin:0}
.eyebrow{text-transform:uppercase;letter-spacing:.12em;font-size:12.5px;font-weight:700;color:var(--teal);margin:0 0 10px}
.lead{font-size:18px;color:var(--mut);margin:0 0 22px;max-width:60ch}
.actions{display:flex;flex-wrap:wrap;gap:10px}.actions-c{justify-content:center}
/* Hero */
.hero{padding:28px 0 44px;overflow:hidden}
.hero-in{display:grid;gap:28px;align-items:center}
.hero h1{font-size:clamp(34px,8vw,60px);line-height:1.04;letter-spacing:-.035em;margin:0 0 16px}
.hero h1 em{font-style:normal;color:var(--coral);background:linear-gradient(transparent 62%,rgba(255,211,107,.6) 62%)}
.hero-pics{display:grid;grid-template-columns:1.35fr 1fr;grid-template-rows:1fr 1fr;gap:12px;height:clamp(300px,80vw,520px)}
.hp{border-radius:var(--r);overflow:hidden;background:var(--card);box-shadow:var(--shadow);display:block}.hp img{width:100%;height:100%;object-fit:cover;transition:transform .5s}.hp:hover img{transform:scale(1.04)}
.hp0{grid-row:1/3}
@media(min-width:900px){.hero{padding:48px 0 64px}.hero-in{grid-template-columns:1.05fr 1fr;gap:48px}}
/* 7 özellik */
.points{list-style:none;margin:0;padding:0;display:grid;gap:10px;grid-template-columns:1fr 1fr}
.points li{display:flex;flex-direction:column;gap:10px;align-items:flex-start;background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:14px}
.points li:last-child:nth-child(odd){grid-column:1/-1}
.points b{display:block;font-size:15.5px;line-height:1.25;margin-bottom:3px}.points span{display:block;color:var(--mut);font-size:13.5px;line-height:1.45}
.ic-pt{width:40px;height:40px;padding:9px;border-radius:12px;background:var(--alt);color:var(--coral)}
.points li:nth-child(3n+2) .ic-pt{color:var(--teal)}.points li:nth-child(3n) .ic-pt{color:#c28a00;background:#fff4d6}
@media(min-width:640px){.points{gap:12px}.points li{padding:16px}.points span{font-size:14.5px}}@media(min-width:1000px){.points{grid-template-columns:repeat(4,1fr)}.points li:last-child:nth-child(odd){grid-column:auto}}
.points-c{grid-template-columns:1fr!important;gap:0;margin-top:22px;border-top:1px solid var(--line)}.points-c li{flex-direction:row!important;grid-column:auto!important;background:none;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:12px 0}.points-c .ic-pt{width:34px;height:34px;padding:7px}
/* Kartlar */
.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}@media(min-width:720px){.grid{grid-template-columns:repeat(3,1fr);gap:20px}}@media(min-width:1040px){.grid{grid-template-columns:repeat(4,1fr)}}
.card{text-decoration:none;background:var(--card);border-radius:var(--r);overflow:hidden;box-shadow:0 1px 0 var(--line);border:1px solid var(--line);transition:transform .2s,box-shadow .2s;display:flex;flex-direction:column}
.card:hover{transform:translateY(-3px);box-shadow:var(--shadow)}.card[hidden]{display:none}
.card-img{position:relative;aspect-ratio:1;background:#f6efe8}.card-img img{width:100%;height:100%;object-fit:cover}
.card-body{padding:12px 14px 14px}.card-name{margin:0;font-weight:700;font-size:17px;line-height:1.2}.card-meta{margin:4px 0 0;color:var(--mut);font-size:14px}.card-meta b{color:var(--ink)}
.tag{position:absolute;left:10px;top:10px;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;background:#fff}.tag-out{color:var(--mut)}
.noimg{background:#f1e7dd;width:100%;height:100%}
/* İki sütun + bağlantı kartları */
.two{display:grid;gap:36px}@media(min-width:900px){.two{grid-template-columns:1.2fr 1fr;gap:56px}}
.links{display:grid;gap:12px;margin-top:20px}.links-after{margin-top:36px}
.link-card{display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:center;text-decoration:none;background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:16px 18px;transition:border-color .2s}
.link-card:hover{border-color:var(--coral)}.link-card b{font-size:16.5px}.link-card span{grid-column:1;color:var(--mut);font-size:14px}.link-card .ic{grid-column:2;grid-row:1/3;color:var(--coral)}
.size-teaser{background:var(--card);border:1px solid var(--line);border-radius:24px;padding:24px}
.mini-sizes{list-style:none;padding:0;margin:16px 0 20px;display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.mini-sizes li{background:var(--bg);border-radius:12px;padding:10px;text-align:center}.mini-sizes b{display:block;font-family:Outfit,sans-serif;font-size:20px}.mini-sizes span{display:block;font-size:13px}.mini-sizes small{color:var(--mut);font-size:12px}
/* SSS */
.faq details{background:var(--card);border:1px solid var(--line);border-radius:14px;margin-bottom:10px}
.faq summary{cursor:pointer;list-style:none;padding:16px 46px 16px 18px;font-weight:700;position:relative}.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";position:absolute;right:18px;top:50%;transform:translateY(-50%);font-size:24px;font-weight:400;color:var(--coral)}.faq details[open] summary::after{content:"–"}
.faq p{margin:0;padding:0 18px 18px;color:var(--mut)}
/* Satın al bandı */
.band{background:var(--ink);color:#fff;padding:40px 0}.band-in{display:flex;flex-direction:column;gap:18px}.band h2{margin:0 0 6px;font-size:clamp(22px,4vw,30px)}.band p{margin:0;opacity:.8}
@media(min-width:800px){.band-in{flex-direction:row;align-items:center;justify-content:space-between}}
/* Sayfa başı + konum */
.page-head{padding:22px 0 8px}.page-head h1{font-size:clamp(30px,6vw,46px);line-height:1.1;letter-spacing:-.03em;margin:8px 0 12px}
.crumbs{display:flex;flex-wrap:wrap;gap:6px;font-size:14px;color:var(--mut)}.crumbs a{text-decoration:none}.crumbs a:hover{color:var(--coral)}.crumbs i{font-style:normal;opacity:.5}
/* Süzgeç */
.chips{display:flex;gap:8px;overflow-x:auto;padding:4px 2px 14px;margin:0 -18px 8px;padding-left:18px;padding-right:18px;scrollbar-width:none}.chips::-webkit-scrollbar{display:none}
.chip{flex:none;font:600 15px Inter,sans-serif;color:var(--ink);background:var(--card);border:1.5px solid var(--line);border-radius:14px;padding:8px 14px;cursor:pointer;display:flex;flex-direction:column;align-items:center;line-height:1.2}
.chip small{font-size:11px;color:var(--mut);font-weight:500}.chip.on{background:var(--ink);border-color:var(--ink);color:#fff}.chip.on small{color:#cfd5e2}
.filter-note{background:var(--card);border:1px dashed var(--line);border-radius:14px;padding:16px;margin:0 0 16px}
/* Ürün sayfası */
.pd{display:grid;gap:26px;margin-top:14px}@media(min-width:900px){.pd{grid-template-columns:1.15fr 1fr;gap:48px;align-items:start}.pd-gal{position:sticky;top:80px}}
.gal{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;border-radius:24px;background:#f6efe8;scrollbar-width:none;margin:0 -18px;border-radius:0}.gal::-webkit-scrollbar{display:none}
@media(min-width:640px){.gal{margin:0;border-radius:24px}}
.gal figure{flex:0 0 100%;margin:0;scroll-snap-align:center;aspect-ratio:1}.gal img{width:100%;height:100%;object-fit:cover}
.thumbs{display:flex;gap:8px;margin-top:10px;overflow-x:auto;scrollbar-width:none}.thumbs button{flex:none;width:64px;height:64px;padding:0;border:2px solid transparent;border-radius:12px;overflow:hidden;cursor:pointer;background:#f6efe8}.thumbs button.on{border-color:var(--coral)}.thumbs img{width:100%;height:100%;object-fit:cover}
.pd-info h1{font-size:clamp(32px,6vw,46px);line-height:1.05;letter-spacing:-.03em;margin:0 0 10px}.pd-color{display:block;font-size:.5em;color:var(--mut);font-weight:600;letter-spacing:0;margin-top:6px}
.price{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;margin:0 0 20px}.price b{font-size:28px}.price s{color:var(--mut)}.price small{width:100%;color:var(--mut);font-size:13px}
.pd-block{margin:0 0 20px}.lbl{display:flex;justify-content:space-between;font-weight:700;margin:0 0 8px}.lbl a{font-weight:600;font-size:14px;color:var(--coral-d)}
.swatches{display:flex;flex-wrap:wrap;gap:10px}.swatches a{text-decoration:none;width:74px;text-align:center;font-size:12.5px;color:var(--mut)}
.swatches img{width:74px;height:74px;object-fit:cover;border-radius:14px;border:2px solid var(--line);margin-bottom:4px;background:#f6efe8}.swatches a[aria-current] img{border-color:var(--coral)}.swatches a[aria-current]{color:var(--ink);font-weight:700}
.pd-sizes{list-style:none;padding:0;margin:0;display:flex;flex-wrap:wrap;gap:8px}
.pd-sizes li{min-width:76px;border:1.5px solid var(--line);background:var(--card);border-radius:12px;padding:8px 10px;text-align:center;line-height:1.25}
.pd-sizes b{display:block;font-family:Outfit,sans-serif;font-size:18px}.pd-sizes small{display:block;color:var(--mut);font-size:12px}.pd-sizes em{display:block;font-style:normal;font-size:11.5px;color:var(--coral-d)}
.pd-sizes li.ok{border-color:var(--teal)}.pd-sizes li.no{opacity:.55}.pd-sizes li.no b{text-decoration:line-through}
.buy-note{font-size:13.5px;color:var(--mut);margin:10px 0 0;text-align:center}
.pd-short{margin:22px 0 0}
.sticky-buy{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;align-items:center;justify-content:space-between;gap:12px;background:rgba(255,255,255,.96);backdrop-filter:blur(8px);border-top:1px solid var(--line);padding:10px 16px calc(10px + env(safe-area-inset-bottom))}
.sticky-buy div{display:flex;flex-direction:column;line-height:1.2}.sticky-buy span{color:var(--mut);font-size:14px}
body:has(.sticky-buy){padding-bottom:76px}@media(min-width:900px){.sticky-buy{display:none}body:has(.sticky-buy){padding-bottom:0}}
/* Zengin metin */
.rich{font-size:17px}.rich h2{font-size:24px;letter-spacing:-.02em;margin:34px 0 10px;line-height:1.2}.rich h3{font-size:20px;margin:26px 0 8px}.rich p{margin:0 0 14px}.rich ul,.rich ol{padding-left:22px;margin:0 0 14px}.rich li{margin-bottom:6px}.rich li p{margin:0}
.rich a{color:var(--coral-d);font-weight:600}.rich details{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin-bottom:8px}.rich summary{font-weight:700;cursor:pointer}
.steps li{margin-bottom:10px}
.table-wrap{overflow-x:auto;margin:10px 0}.sizes{width:100%;border-collapse:collapse;background:var(--card);border-radius:14px;overflow:hidden;font-size:15px}
.sizes th,.sizes td{padding:11px 12px;text-align:left;border-bottom:1px solid var(--line);white-space:nowrap}.sizes th{background:var(--alt);font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut)}.sizes tr.on td{background:#eaf6f5}
.note{font-size:14px;color:var(--mut)}
.calc{background:var(--card);border:2px solid var(--coral);border-radius:20px;padding:20px;margin:24px 0}
.calc-row{display:flex;align-items:center;gap:10px;margin:8px 0 12px}.calc input{font:600 22px Outfit,sans-serif;width:140px;padding:10px 14px;border:1.5px solid var(--line);border-radius:12px;background:var(--bg);color:var(--ink)}
.calc-out{margin:0;font-size:17px}.calc-out b{color:var(--coral-d)}
.contact{display:grid;gap:12px;margin:8px 0 10px}@media(min-width:640px){.contact{grid-template-columns:1fr 1fr}}
.contact-card{display:flex;flex-direction:column;gap:4px;text-decoration:none;background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:20px}.contact-card:hover{border-color:var(--coral)}.contact-card span{color:var(--mut);font-size:15px}
/* Alt bilgi */
.foot{background:#1b2640;color:#d8deea;padding:44px 0 24px;margin-top:0}
.foot-in{display:grid;gap:28px;grid-template-columns:1fr 1fr}.foot-brand{grid-column:1/-1}.foot-brand p{max-width:44ch;font-size:15px;opacity:.85}.foot-brand a{color:#fff}
.foot-h{font-weight:700;color:#fff;margin:0 0 10px}.foot-in>div>a{display:block;text-decoration:none;padding:5px 0;font-size:15px;opacity:.85}.foot-in>div>a:hover{opacity:1;color:#fff}
.foot-legal{border-top:1px solid rgba(255,255,255,.12);margin-top:30px;padding-top:18px;font-size:13px;opacity:.7}
@media(min-width:900px){.foot-in{grid-template-columns:1.4fr 1fr 1fr 1fr}.foot-brand{grid-column:auto}}
:focus-visible{outline:3px solid var(--sun);outline-offset:2px}
@media(prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
`;
