// DODURA VİTRİN SİTESİ — veri (kullanıcı 2026-12-20: "dodura.com için Türkçe / İngilizce portfolyo sayfası; ürünler ayakkabı,
// bot, babet; tıklayınca renkler, renklerin altında numaralar; Satın al yerihisset'te ilgili ürün sayfasına; ürünlerimizi satmak
// ister misiniz menüsü"). Ürün, görsel, numara, stok ve fiyat yerihisset.com veritabanından okunur; panelde yapılan değişiklik
// dodura.com'a kendiliğinden yansır. Barkod / SKU okunmaz (sayfada görünmesin).
import { anonServerClient } from "../supabase-server";
import type { SizeChart } from "../size-chart";

export type ModelKey = "ayakkabi" | "bot" | "babet";
export type DoduraVariant = { id: string; size: string; stock: number; price: number; compareAt: number | null };
export type DoduraColor = {
  id: string;          // yerihisset ürün id'si (yorumlar için)
  slug: string;        // yerihisset ürün slug'ı
  colorTr: string;     // "Beyaz-Turuncu" (+ " · Mat" mat deride)
  colorEn: string;
  images: string[];
  variants: DoduraVariant[];
  price: number;
  compareAt: number | null;
  msrp: number;        // tavsiye edilen satış fiyatı = yerihisset "Site PSF" (üstü çizili fiyat); yoksa satış fiyatı
  inStock: boolean;
};
// Fiyat kuralı (kullanıcı 2026-12-20): dodura.com marka sayfası; yerihisset'in indirimli fiyatını değil tavsiye edilen satış
// fiyatını gösterir (Trendyol ile aynı, bayiyi korur). İngilizce sayfada fiyat YOK (yurt dışı fiyatı henüz belli değil).
export type DoduraReview = { name: string; origin: string | null; rating: number; comment: string; reply: string; date: string; images: string[]; colorTr: string; colorEn: string };
export type DoduraModel = { key: ModelKey; colors: DoduraColor[]; cover: string | null; msrp: number; inStock: boolean; sizes: string[]; reviews: DoduraReview[] };
export type DoduraData = { intro: string; models: DoduraModel[]; sizeChart: SizeChart | null };

export const MODEL_ORDER: ModelKey[] = ["ayakkabi", "bot", "babet"];

/** Başlıktan model: "Dodura Barefoot Bot - Premium Deri (…)" → bot */
export function modelOf(title: string): ModelKey {
  const t = title.toLocaleLowerCase("tr-TR");
  if (/\bbot\b/.test(t)) return "bot";
  if (/babet/.test(t)) return "babet";
  return "ayakkabi";
}

// Renk adları (ilk kelime üst / deri rengi, ikincisi taban). Bilinmeyen kelime olduğu gibi kalır.
const COLOR_EN: Record<string, string> = {
  "beyaz": "White", "siyah": "Black", "gri": "Grey", "turuncu": "Orange", "mavi": "Blue", "lacivert": "Navy", "mercan": "Coral",
  "kırmızı": "Red", "koyu kırmızı": "Dark Red", "yeşil": "Green", "koyu yeşil": "Dark Green", "kahve": "Brown", "koyu kahve": "Dark Brown",
  "taba": "Tan", "natürel": "Natural", "krep": "Crepe", "çelik": "Steel", "bej": "Beige", "kum": "Sand", "bordo": "Burgundy", "pembe": "Pink",
};
export function colorToEn(tr: string): string {
  return tr.split(/\s*-\s*/).map((part) => COLOR_EN[part.toLocaleLowerCase("tr-TR").trim()] || part).join("–");
}

/** "Dodura Barefoot Ayakkabı - Premium Mat Deri (Koyu Yeşil-Siyah)" → { tr: "Koyu Yeşil-Siyah · Mat deri", en: "Dark Green–Black · Matte leather" } */
export function colorOf(title: string): { tr: string; en: string } {
  const m = String(title || "").match(/\(([^)]+)\)\s*$/);
  const base = m ? m[1].trim() : "";
  const matte = /\bmat\b/i.test(title.replace(/\([^)]*\)\s*$/, ""));
  return {
    tr: `${base.replace(/\s*-\s*/g, "-") || "—"}${matte ? " · Mat deri" : ""}`,
    en: `${base ? colorToEn(base) : "—"}${matte ? " · Matte leather" : ""}`,
  };
}

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
const sizeKey = (s: string) => parseFloat(String(s).replace(",", ".")) || 0;

function toColor(p: any): DoduraColor {
  const { tr, en } = colorOf(p.title);
  const variants: DoduraVariant[] = ((p.product_variants as any[]) || [])
    .filter((v) => v.is_active !== false)
    .map((v) => ({
      id: String(v.id),
      size: String(v.variant_options?.value ?? "").trim(),
      stock: Math.max(0, num(v.stock)),
      price: num(v.price) || num(p.price),
      compareAt: num(v.compare_at_price) || null,
    }))
    .filter((v) => v.size)
    .sort((a, b) => sizeKey(a.size) - sizeKey(b.size));
  const priced = variants.filter((v) => v.price > 0);
  const cheapest = priced.length ? priced.reduce((a, b) => (b.price < a.price ? b : a)) : null;
  const price = cheapest?.price ?? num(p.price);
  const compareAt = cheapest?.compareAt && cheapest.compareAt > price ? cheapest.compareAt : null;
  const images = (Array.isArray(p.images) && p.images.length ? p.images : p.image_url ? [p.image_url] : []).filter(Boolean);
  const inStock = variants.length ? variants.some((v) => v.stock > 0 && v.price > 0) : num(p.stock) > 0;
  const msrp = Math.max(0, ...variants.map((v) => Math.max(v.compareAt || 0, v.price)), priced.length ? 0 : price);
  return { id: String(p.id), slug: p.slug, colorTr: tr, colorEn: en, images, variants, price, compareAt, msrp, inStock };
}

// YORUMLAR (kullanıcı 2026-12-20: "ürün yorumları benim için çok kritik"). Onaylı order_reviews: sitede satın alanların
// yorumları + panelden elle eklenenler (Trendyol müşterisi vb., origin etiketiyle). Model sayfasında o modelin bütün renklerinin
// yorumları birlikte (yerihisset'te de bot yorumu bütün botlarda görünür). Ad: elle eklenende author_name, üyede "Ad S." (RPC).
async function attachReviews(sb: any, models: DoduraModel[]) {
  const ids = models.flatMap((m) => m.colors.map((c) => c.id));
  if (!ids.length) return;
  const { data, error } = await sb.from("order_reviews")
    .select("product_id, user_id, author_name, origin, comment, store_reply, rating_overall, rating_shipping, rating_quality, rating_communication, images, created_at")
    .eq("is_approved", true).in("product_id", ids).order("created_at", { ascending: false });
  if (error || !data?.length) return;
  const userIds = [...new Set((data as any[]).map((r) => r.user_id).filter(Boolean))];
  const nameById = new Map<string, string>();
  if (userIds.length) {
    const { data: names } = await sb.rpc("review_author_names", { p_user_ids: userIds });
    for (const n of (names as any[]) ?? []) if (n.display_name) nameById.set(n.user_id, String(n.display_name));
  }
  for (const m of models) {
    const byId = new Map(m.colors.map((c) => [c.id, c]));
    m.reviews = (data as any[]).filter((r) => byId.has(String(r.product_id))).map((r) => {
      const nums = [r.rating_shipping, r.rating_quality, r.rating_communication].filter((x) => typeof x === "number") as number[];
      const rating = typeof r.rating_overall === "number" ? r.rating_overall : nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : 5;
      return {
        name: String(r.author_name || nameById.get(r.user_id) || "").trim(),
        origin: r.origin ? String(r.origin) : null,
        rating: Math.max(1, Math.min(5, rating)),
        comment: String(r.comment || "").trim(),
        reply: String(r.store_reply || "").trim(), // mağaza yanıtı (MIG 20261231)
        date: String(r.created_at || ""),
        images: Array.isArray(r.images) ? r.images.filter(Boolean) : [],
        colorTr: byId.get(String(r.product_id))!.colorTr,
        colorEn: byId.get(String(r.product_id))!.colorEn,
      };
    }); // yalnız puan verilen (yorumsuz) değerlendirme de ortalamaya girer; kart olarak gösterilmez
  }
}

let cache: { at: number; data: DoduraData } | null = null;
const TTL = 5 * 60 * 1000; // değişiklik en geç 5 dk'da yansır

/** Dodura markasının aktif ürünleri model model (ayakkabı / bot / babet) + ölçü tablosu. Sunucu belleğinde 5 dk. */
export async function getDoduraData(): Promise<DoduraData> {
  if (cache && Date.now() - cache.at < TTL) return cache.data;
  const sb = anonServerClient() as any;
  const { data: brand, error: be } = await sb.from("brands").select("id, intro").eq("slug", "dodura").maybeSingle();
  if (be || !brand) {
    if (cache) return cache.data; // veritabanı anlık yanıt vermezse eski veriyle devam
    throw new Error("Dodura markası okunamadı");
  }
  const [{ data: rows }, { data: chart }] = await Promise.all([
    sb.from("products")
      .select("id, title, slug, price, stock, images, image_url, created_at, product_variants(id, is_active, stock, price, compare_at_price, variant_options(value))")
      .eq("brand_id", brand.id)
      .eq("is_active", true)
      .order("created_at", { ascending: true }),
    sb.from("size_charts").select("title, note, kids, grow_up_mm, rows").eq("brand_id", brand.id).maybeSingle(),
  ]);

  const byModel = new Map<ModelKey, DoduraColor[]>();
  for (const p of (rows as any[]) || []) {
    const c = toColor(p);
    if (!c.slug || !c.images.length) continue;
    const k = modelOf(p.title);
    byModel.set(k, [...(byModel.get(k) || []), c]);
  }
  const models: DoduraModel[] = MODEL_ORDER.filter((k) => byModel.has(k)).map((key) => {
    const colors = [...byModel.get(key)!].sort((a, b) => Number(b.inStock) - Number(a.inStock)); // stoktaki renk önce
    const prices = colors.map((c) => c.msrp).filter((x) => x > 0);
    const sizes = [...new Set(colors.flatMap((c) => c.variants.map((v) => v.size)))].sort((a, b) => sizeKey(a) - sizeKey(b));
    return { key, colors, cover: colors[0]?.images[0] ?? null, msrp: prices.length ? Math.min(...prices) : 0, inStock: colors.some((c) => c.inStock), sizes, reviews: [] as DoduraReview[] };
  });

  await attachReviews(sb, models);

  const data: DoduraData = {
    intro: String(brand.intro || ""),
    models,
    sizeChart: chart && Array.isArray(chart.rows) && chart.rows.length ? (chart as SizeChart) : null,
  };
  cache = { at: Date.now(), data };
  return data;
}
