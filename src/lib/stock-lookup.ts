/* eslint-disable @typescript-eslint/no-explicit-any */
// HIZLI STOK BAKMA (kullanıcı 2026-12-20: "bot siyah 39 yazarak var mı yok mu bakabileyim … şuanda 2 ekranlı bir kullanımım yok").
// Sipariş ekranındaki değişim kutusunda ("Olmadı — müşteriyle konuş"): müşteriyle konuşurken başka sayfaya geçmeden stok.
// Kelimeler ürün adında aranır (Türkçe harf duyarsız); sayı olan kelime NUMARAYA eşlenir ("39" → yalnız 39 numara).
// Saf eşleştirme (matchStock) regresyonda denenir: scripts/regression/80-degisim-insan.mjs

export type StockProduct = { id: string; title: string; image?: string | null; sizes: { variant_id: string; size: string; stock: number; in_production: number }[] };

export function trNorm(s: string): string {
  return String(s || "").toLocaleLowerCase("tr-TR")
    .replaceAll("ı", "i").replaceAll("ş", "s").replaceAll("ğ", "g").replaceAll("ü", "u").replaceAll("ö", "o").replaceAll("ç", "c");
}

const sizeNum = (v: string) => Number(String(v || "").replace(",", ".").match(/\d+(\.\d+)?/)?.[0] ?? NaN);

/** Sorguya uyan ürünler; numara yazıldıysa yalnız o numara. Stokta olan önde; en fazla `limit` ürün. */
export function matchStock(products: StockProduct[], q: string, limit = 8): StockProduct[] {
  const tokens = trNorm(q).split(/[\s,]+/).filter(Boolean);
  if (!tokens.length) return [];
  const sizeTokens = tokens.filter((t) => /^\d+([.,]\d+)?$/.test(t)).map((t) => Number(t.replace(",", ".")));
  const words = tokens.filter((t) => !/^\d+([.,]\d+)?$/.test(t));
  if (!words.length && !sizeTokens.length) return [];
  const out: StockProduct[] = [];
  for (const p of products) {
    const title = trNorm(p.title);
    if (!words.every((w) => title.includes(w))) continue;
    const sizes = sizeTokens.length ? p.sizes.filter((s) => sizeTokens.includes(sizeNum(s.size))) : p.sizes;
    if (!sizes.length) continue;
    out.push({ ...p, sizes: [...sizes].sort((a, b) => sizeNum(a.size) - sizeNum(b.size)) });
  }
  const inStock = (p: StockProduct) => p.sizes.some((s) => s.stock > 0);
  return out.sort((a, b) => Number(inStock(b)) - Number(inStock(a)) || a.title.localeCompare(b.title, "tr")).slice(0, limit);
}

/** Etkin ürünlerin numara / stok listesi (sunucu, yönetici). */
export async function loadStockProducts(sb: any): Promise<StockProduct[]> {
  const { data } = await sb.from("products")
    .select("id, title, image_url, images, product_variants(id, stock, in_production, is_active, variant_options(value))")
    .eq("is_active", true).limit(2000);
  return ((data as any[]) || []).map((p) => ({
    id: p.id, title: p.title || "", image: p.image_url || p.images?.[0] || null,
    sizes: ((p.product_variants as any[]) || []).filter((v) => v.is_active !== false)
      .map((v) => ({ variant_id: v.id, size: String(v.variant_options?.value ?? ""), stock: Number(v.stock || 0), in_production: Number(v.in_production || 0) })),
  })).filter((p) => p.sizes.length);
}
