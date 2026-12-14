// ATTIPAS VİTRİN SİTESİ — veri (kullanıcı 2026-12-14: "attipas.com.tr WordPress'iyle uğraşmak istemiyorum, portfolyo sayfası
// yeterli; almak isteyen yerihisset.com İlkadım'a gitsin"). Ürün, görsel, açıklama, numara ve ölçü tablosu yerihisset.com'un
// veritabanından okunur; panelde yapılan değişiklik attipas.com.tr'ye kendiliğinden yansır. Barkod / SKU sayfada GÖSTERİLMEZ.
import { anonServerClient } from "../supabase-server";
import type { SizeChart } from "../size-chart";

export type AttipasVariant = { size: string; stock: number; price: number; compareAt: number | null };
export type AttipasProduct = {
  slug: string;
  title: string;
  family: string;      // model adı ("Cool Summer") — renkler aynı aileye toplanır
  familySlug: string;
  color: string;       // "(Pembe)" kısmı; yoksa boş
  images: string[];
  shortDescription: string;
  description: string; // panelde yazılan zengin metin (HTML ya da düz metin)
  variants: AttipasVariant[];
  price: number;       // aktif varyasyonların en düşüğü
  compareAt: number | null;
  inStock: boolean;
};
export type AttipasFamily = { name: string; slug: string; products: AttipasProduct[]; inStock: boolean; cover: string | null };
export type AttipasBrand = { intro: string; about: string; faq: { q: string; a: string }[] };
export type AttipasData = { brand: AttipasBrand; products: AttipasProduct[]; families: AttipasFamily[]; sizeChart: SizeChart | null };

const TR: Record<string, string> = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", Ö: "o", Ş: "s", Ü: "u" };
export const slugify = (s: string) =>
  s.replace(/[çğıİöşüÇĞÖŞÜ]/g, (c) => TR[c] || c).toLowerCase().replace(/&/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** "Attipas Cool Summer Barefoot İlk Adım Ayakkabısı (Pembe)" → { family: "Cool Summer", color: "Pembe" } */
export function splitAttipasTitle(title: string): { family: string; color: string } {
  const t = String(title || "").trim();
  const m = t.match(/\(([^)]+)\)\s*$/);
  const color = m ? m[1].trim() : "";
  const family = t
    .replace(/İ/g, "I") // büyük İ büyük/küçük harf duyarsız eşleşmede "i" ile eşleşmez
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/^attipas\s+/i, "")
    .replace(/\s+(barefoot\s+)?((i|ı)lk\s?ad(ı|i)m|çocuk)?\s*ayakkab(ı|ısı)\s*$/iu, "")
    .replace(/\s+barefoot\s*$/i, "")
    .trim();
  return { family: family || t, color };
}

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : Number(v) || 0);
const sizeKey = (s: string) => parseFloat(String(s).replace(",", ".")) || 0;

function toProduct(p: any): AttipasProduct {
  const { family, color } = splitAttipasTitle(p.title);
  const variants: AttipasVariant[] = ((p.product_variants as any[]) || [])
    .filter((v) => v.is_active !== false)
    .map((v) => ({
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
  return {
    slug: p.slug, title: p.title, family, familySlug: slugify(family), color, images,
    shortDescription: String(p.short_description || "").trim(),
    description: String(p.description || "").trim(),
    variants, price, compareAt, inStock,
  };
}

let cache: { at: number; data: AttipasData } | null = null;
const TTL = 5 * 60 * 1000; // ürün sayfası ISR ile aynı: değişiklik en geç 5 dk'da yansır

/** Attipas markası + aktif ürünleri + ölçü tablosu. Sunucu belleğinde 5 dk tutulur (ziyaret başına sorgu yok). */
export async function getAttipasData(): Promise<AttipasData> {
  if (cache && Date.now() - cache.at < TTL) return cache.data;
  const sb = anonServerClient() as any;
  const { data: brand, error: be } = await sb.from("brands").select("id, intro, about, faq").eq("slug", "attipas").maybeSingle();
  if (be || !brand) {
    if (cache) return cache.data; // veritabanı anlık yanıt vermezse eski veriyle devam
    throw new Error("Attipas markası okunamadı");
  }
  const [{ data: rows }, { data: chart }] = await Promise.all([
    sb.from("products")
      .select("title, slug, price, stock, images, image_url, short_description, description, created_at, product_variants(is_active, stock, price, compare_at_price, variant_options(value))")
      .eq("brand_id", brand.id)
      .eq("is_active", true)
      .order("created_at", { ascending: false }),
    sb.from("size_charts").select("title, note, kids, grow_up_mm, rows").eq("brand_id", brand.id).maybeSingle(),
  ]);
  const products = ((rows as any[]) || []).map(toProduct).filter((p) => p.slug && p.images.length);

  // Aileler: stokta olan önce, sonra en yeni; ailenin içinde stoktaki renk önce
  const byFamily = new Map<string, AttipasProduct[]>();
  for (const p of products) {
    const arr = byFamily.get(p.familySlug) || [];
    arr.push(p);
    byFamily.set(p.familySlug, arr);
  }
  const families: AttipasFamily[] = [...byFamily.values()].map((list) => {
    const sorted = [...list].sort((a, b) => Number(b.inStock) - Number(a.inStock));
    return { name: sorted[0].family, slug: sorted[0].familySlug, products: sorted, inStock: sorted.some((p) => p.inStock), cover: sorted[0].images[0] ?? null };
  });
  families.sort((a, b) => Number(b.inStock) - Number(a.inStock));

  const faq = Array.isArray(brand.faq) ? (brand.faq as any[]).filter((f) => f?.q && f?.a).map((f) => ({ q: String(f.q), a: String(f.a) })) : [];
  const data: AttipasData = {
    brand: { intro: String(brand.intro || ""), about: String(brand.about || ""), faq },
    products,
    families,
    sizeChart: chart && Array.isArray(chart.rows) && chart.rows.length ? (chart as SizeChart) : null,
  };
  cache = { at: Date.now(), data };
  return data;
}
