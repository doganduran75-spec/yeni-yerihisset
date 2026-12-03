/* eslint-disable @typescript-eslint/no-explicit-any */
// ESKİ WORDPRESS ADRESLERİ → YENİ SİTE (kullanıcı 2026-11-15, canlıya geçiş).
// Google'da ve Instagram / mesaj geçmişindeki eski bağlantılar "sayfa bulunamadı"ya düşmesin, Google sıralaması taşınsın.
// Eski site haritası (2026-11-15): 47 ürün /urun/<ad>-<modelkodu>/, 5 kategori /urun-kategori/, 78 ürün etiketi
// /urun-etiketi/, 11 yazı (kökte /<slug>/), 28 sayfa, /category/ + /tag/ (blog). /marka/<x> ve /magaza aynı adreste.
// Akış: next.config.ts rewrites eski kalıbı içeriden /eski-adres/... ucuna verir → bu dosya hedefi bulur → 301.
// Ürün: önce aynı ad (slug), sonra adresin sonundaki model kodu (products.model_code); bulunamazsa marka / mağaza.
// Yazı: aynı adlı Bilgi Bankası makalesi, yoksa Bilgi Bankası. Hedef her zaman site içi bir yol ("/…").

/** Eski WordPress sayfaları (page-sitemap) → yeni karşılığı. Anahtar = adresin ilk parçası. */
export const LEGACY_PAGES: Record<string, string> = {
  "collection": "/magaza",
  "hesabim": "/account",
  "siparis-takibi": "/account",
  "odeme-sayfasi": "/sepet",
  "alisveris-sepeti": "/sepet",
  "wishlist": "/favoriler",
  "affiliate-home": "/affiliate",
  "privacy-policy": "/gizlilik",
  "gizlilik-politikasi": "/gizlilik",
  "mesafeli-satis-sozlesmesi": "/mesafeli-satis",
  "terms-and-conditions": "/mesafeli-satis",
  "teslimat-ve-iade-sartlari": "/iade-degisim",
  "isbirligi-yapmak-ister-misiniz": "/iletisim",
  "lets-keep-in-touch": "/iletisim",
  "barefoot-toplulugu": "/",
  "sikca-sorulan-sorular": "/bilgi-bankasi",
  "attipas-instagram": "/marka/attipas",
  "attipas-bakim-rehberi": "/marka/attipas",
  "attipas-markasi-hakkinda": "/marka/attipas",
  "attipas-olcu-rehberi-2": "/marka/attipas",
  "attipas-sikca-sorulan-sorular": "/marka/attipas",
  "category": "/bilgi-bankasi",
  "tag": "/bilgi-bankasi",
};

/** Eski blog yazıları (post-sitemap; kökte). barefoot-ayakkabi-nedir next.config redirects'te → /barefoot-nedir. */
export const LEGACY_POSTS = [
  "neden-barefoot-ayakkabi-giymeliyiz", "barefoot-ayakkabi-ozellikleri-zero-drop", "cocuklarimizin-ayaklari-nasil-gelisiyor",
  "dogru-is-icin-dogru-arac", "postur-bozukluklari-ve-cozumleri", "attipas-hakkinda-bilgi", "barefoot-bir-ciplak-ayaklinin-ozgecmisi",
  "blog-2-ciplak-ayakli-yurume-sebepleri", "barefoot-ayakkabi-tabanlari-neden-ince", "barefoot-ayakkabi-rehberi",
];

/** Eski ürün adresi → yeni ürün (kullanıcı 2026-11-29, Search Console): eski adların çoğu sonda model kodu taşıyor
 * (…-ddrst01), Attipas'ta "cocuk-ayakkabisi" → "ilk-adim-ayakkabisi" olmuş, bazı renk adları değişmiş; bu yüzden
 * Google'daki ürün bağlantıları ürün yerine marka sayfasına düşüyordu. Yeni ürün pasifse genel kurala düşer. */
export const LEGACY_PRODUCT_MAP: Record<string, string> = {
  "attipas-arglye-barefoot-cocuk-ayakkabisi-kirmizi-pa01": "attipas-arglye-ayakkabi-kirmizi",
  "attipas-arglye-barefoot-cocuk-ayakkabisi-mavi-pa03": "attipas-arglye-ayakkabi-koyu-mavi",
  "attipas-booty-barefoot-cocuk-ayakkabisi-mavi-sbo01": "attipas-booty-barefoot-ilk-adim-ayakkabisi-koyu-mavi",
  "attipas-fruit-strawberry-barefoot-cocuk-ayakkabisi-mavi-a21fr": "attipas-fruit-blueberry-barefoot-ilk-adim-ayakkabisi-mavi",
  "dodura-barefoot-ayakkabi-premium-deri-kahverengi-naturel-ddrkn01": "dodura-barefoot-ayakkabi-premium-deri-koyu-kahve-naturel-ddrkk01",
  "dodura-barefoot-ayakkabi-premium-deri-mavi-naturel-ddrmn01": "dodura-barefoot-ayakkabi-premium-deri-mavi-naturel-ddrmk01",
  "dodura-barefoot-bot-premium-deri-koyu-yesil-krep-ddrbkyn01": "dodura-barefoot-bot-premium-deri-koyu-yesil-naturel",
  "yerihisset-denge-bari-90cm": "yerihisset-denge-bari",
  "yerihisset-denge-bari-120cm": "yerihisset-denge-bari",
};

/** Eski yazı → yeni yeri (Bilgi Bankası'nda adı değişenler; eşleşmeyen yazı aynı adlı makaleye, yoksa Bilgi Bankası'na) */
export const LEGACY_POST_MAP: Record<string, string> = {
  "barefoot-bir-ciplak-ayaklinin-ozgecmisi": "/bilgi-bankasi/bir-ciplak-ayaklinin-ozgecmisi",
  "blog-2-ciplak-ayakli-yurume-sebepleri": "/bilgi-bankasi/ciplak-ayakli-yurume-sebepleri",
  "barefoot-ayakkabi-tabanlari-neden-ince": "/bilgi-bankasi/neden-tabanlarimiz-ince",
  "barefoot-ayakkabi-rehberi": "/bilgi-bankasi/barefoot-yalinayak-ayakkabi-rehberi-biyomekanik-temeller-ve-saglikli-adimlar",
  "attipas-hakkinda-bilgi": "/marka/attipas",
};

/** Eski ürün adından aday yeni adlar (sırayla): sondaki model kodu atılmış, Attipas'ta "ilk-adim" adı */
export function legacyProductCandidates(slug: string): string[] {
  const out: string[] = [];
  const add = (x: string) => { if (x && !out.includes(x)) out.push(x); };
  const mapped = LEGACY_PRODUCT_MAP[slug];
  if (mapped) add(mapped);
  add(slug);
  const parts = slug.split("-");
  const noCode = /^[a-z]{1,8}\d+[a-z]*$/.test(parts[parts.length - 1] || "") ? parts.slice(0, -1).join("-") : slug;
  add(noCode);
  add(noCode.replace("-barefoot-cocuk-ayakkabisi-", "-barefoot-ilk-adim-ayakkabisi-"));
  return out;
}

const CHILD = new Set(["cocuk", "ilkadim", "ilk-adim", "ilkadim-ayakkabisi", "cocuk-barefoot-ayakkabi"]);
const BRANDS = new Set(["attipas", "dodura", "yerihisset"]);
const clean = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 200);

/** Markaya / segmente göre kaba hedef (ürün bulunamazsa) */
function roughTarget(slug: string): string {
  const first = slug.split("-")[0];
  if (/(^|-)ilk-?adim(-|$)/.test(slug)) return "/magaza/ilkadim";
  if (first === "attipas") return "/marka/attipas";
  if (BRANDS.has(first)) return `/marka/${first}`;
  return "/magaza";
}

/** Adresteki ad parçası. Eski sitede ürün adresi kategoriyle de geliyordu (/urun/cocuk/<ad>/, /urun/gunluk-kullanim/<ad>/ —
 * Search Console 2026-12-03): ürün / kategoride SON parça alınır (sondaki /feed/, /amp/ gibi ekler atlanır); yoksa
 * "cocuk" ürün adı sanılıp mağazaya düşüyordu. */
export function legacySlug(parts: string[]): string {
  const kind = clean(parts[0]);
  const rest = parts.slice(1).map(clean).filter((p) => p && !["feed", "amp", "embed", "page"].includes(p) && !/^\d+$/.test(p));
  if (kind === "urun" || kind === "urun-kategori") return rest[rest.length - 1] || "";
  return rest[0] || "";
}

/** Eski adres parçalarından yeni hedefi bul. kind: "urun" | "urun-kategori" | "urun-etiketi" | "yazi" | sayfa adı */
export async function resolveLegacy(sb: any, parts: string[]): Promise<string> {
  const kind = clean(parts[0]);
  const slug = legacySlug(parts);

  if (kind === "urun") {
    if (!slug) return "/magaza";
    const cands = legacyProductCandidates(slug);
    const { data: found } = await sb.from("products").select("slug").in("slug", cands).eq("is_active", true);
    const hit = cands.find((c) => ((found as any[]) || []).some((p) => p.slug === c));
    if (hit) return `/products/${hit}`;
    const code = slug.split("-").pop() || "";
    if (/^[a-z]{2,}[a-z0-9]*\d$/.test(code)) {
      const byCode = (await sb.from("products").select("slug").ilike("model_code", code).eq("is_active", true).limit(1).maybeSingle()).data;
      if (byCode?.slug) return `/products/${byCode.slug}`;
    }
    return roughTarget(slug);
  }
  if (kind === "urun-kategori") {
    if (!slug) return "/magaza";
    if (CHILD.has(slug)) return "/magaza/ilkadim";
    const cat = (await sb.from("categories").select("slug").eq("slug", slug).limit(1).maybeSingle()).data;
    return cat?.slug ? `/kategori/${cat.slug}` : "/magaza";
  }
  if (kind === "urun-etiketi") {
    if (!slug) return "/magaza";
    if (CHILD.has(slug)) return "/magaza/ilkadim";
    if (BRANDS.has(slug)) return `/marka/${slug}`;
    return `/ara?q=${encodeURIComponent(slug.replace(/-/g, " "))}`;
  }
  if (kind === "yazi") {
    if (!slug) return "/bilgi-bankasi";
    if (LEGACY_POST_MAP[slug]) return LEGACY_POST_MAP[slug];
    const kb = (await sb.from("kb_articles").select("slug").eq("slug", slug).limit(1).maybeSingle()).data;
    return kb?.slug ? `/bilgi-bankasi/${kb.slug}` : "/bilgi-bankasi";
  }
  return LEGACY_PAGES[kind] ?? "/";
}
