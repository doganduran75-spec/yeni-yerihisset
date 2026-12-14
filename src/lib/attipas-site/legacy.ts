// ATTIPAS VİTRİN SİTESİ — eski attipas.com.tr (WordPress / WooCommerce, site haritası 2026-12-14) adresleri → yeni sayfalar.
// Google'daki ve Instagram / mesaj geçmişindeki eski bağlantılar boşa düşmesin. Satın alma sayfaları (sepet, hesap, ödeme,
// sözleşmeler) yerihisset.com'daki karşılığına gider. Not: next.config.ts redirects() proxy'den ÖNCE çalışır →
// /neden-barefoot ve /barefoot-ayakkabi-nedir attipas.com.tr/barefoot-nedir'e, /cart → /sepet, /products → /magaza düşer;
// onlar da burada karşılanır.
import { LEGACY_PAGES, legacyProductCandidates } from "../legacy-redirect";
import type { AttipasData } from "./data";
import { shopLink } from "./render";

/** Eski sayfa / yazı (ilk parça) → bu sitedeki yol */
export const ATTIPAS_LEGACY_LOCAL: Record<string, string> = {
  "attipas-bilimsel-7-nokta": "/attipas-hakkinda#7-ozellik",
  "attipas-markasi-hakkinda": "/attipas-hakkinda",
  "attipas-hakkinda-bilgi": "/attipas-hakkinda",
  "hakkimizda": "/attipas-hakkinda",
  "attipas-instagram": "/attipas-hakkinda",
  "barefoot-ilkadim-ayakkabisi-nedir": "/barefoot",
  "neden-barefoot": "/barefoot",
  "barefoot-nedir": "/barefoot",
  "barefoot-ayakkabi-nedir": "/barefoot",
  "ilkadim-ayakkabilari-ortopedik-olmali-midir": "/ortopedik-mi",
  "attipas-olcu-rehberi": "/olcu-rehberi",
  "attipas-olcu-rehberi-2": "/olcu-rehberi",
  "attipas-bakim-rehberi": "/bakim",
  "sikca-sorulan-sorular": "/sss",
  "attipas-sikca-sorulan-sorular": "/sss",
  "isbirligi-yapmak-ister-misiniz": "/iletisim",
  "lets-keep-in-touch": "/iletisim",
  "magaza": "/modeller",
  "shop": "/modeller",
  "collection": "/modeller",
  "urun-kategori": "/modeller",
  "urun-etiketi": "/modeller",
  "category": "/",
  "tag": "/",
  "barefoot-toplulugu": "/",
  "feed": "/",
};

/** yerihisset.com'da karşılığı olan eski sayfalar (LEGACY_PAGES'te olmayanlar) */
const SHOP_EXTRA: Record<string, string> = {
  "sepet": "/sepet",
  "terms-conditions": "/mesafeli-satis",
  "affiliate-home-2": "/affiliate",
  "communication-preferences": "/account",
};

/** Hedef yol ya da tam adres; bulunamazsa null (404) */
export function resolveAttipasLegacy(parts: string[], d: AttipasData, search?: URLSearchParams): string | null {
  const first = (parts[0] || "").toLowerCase();
  if (!first) return null;

  // Ürün: /urun/<eski-ad>/ → aynı ürünün model sayfası (ad değiştiyse eşleme + model kodu atılmış ad)
  if (first === "urun" || first === "product") {
    const slug = (parts[1] || "").toLowerCase();
    for (const cand of slug ? legacyProductCandidates(slug) : []) {
      if (d.products.some((p) => p.slug === cand)) return `/model/${cand}`;
    }
    // Attipas dışı eski ürün (ör. YeriHisset Denge Barı) → yerihisset.com kendi eski adres kuralıyla bulur
    if (slug && !slug.startsWith("attipas")) return shopLink(`/urun/${slug}`, "eski-urun");
    return "/modeller";
  }
  // WooCommerce ?p= / ?product= gibi kısa bağlantılar ana sayfaya
  if (first === "index.php" || (search && (search.has("p") || search.has("product")))) return "/";

  if (ATTIPAS_LEGACY_LOCAL[first]) return ATTIPAS_LEGACY_LOCAL[first];
  const shopPath = SHOP_EXTRA[first] || (Object.prototype.hasOwnProperty.call(LEGACY_PAGES, first) ? LEGACY_PAGES[first] : null);
  if (shopPath) return shopLink(shopPath, `eski-${first}`);
  return null;
}
