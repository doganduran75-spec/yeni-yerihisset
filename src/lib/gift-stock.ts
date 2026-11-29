// HEDİYE STOKTA MI — ürün kartındaki "Hediyeli" rozeti ile ürün sayfasındaki hediye kutusu (GiftPromo) AYNI kuralı
// kullanır. Kullanıcı 2026-11-29: kartta "Hediyeli" yazıyor, ürüne girince hediyeye dair hiçbir şey yok ("olta gibi")
// — kutu hediye stokta değilse gizleniyordu, rozet ise stoka bakmıyordu. Hediye ürünü sitede PASİFSE ziyaretçi onu
// göremez (join boş gelir) → hediye yok sayılır; sepete de eklenmez.
export type GiftProduct = { has_variants?: boolean | null; stock?: number | null; product_variants?: { stock?: number | null }[] | null } | null | undefined;

/** Hediyenin stokta olan seçenek sayısı (varyantsızsa 0 / 1) */
export function giftInStockCount(g: GiftProduct): number {
  if (!g) return 0;
  if (g.has_variants) return (g.product_variants ?? []).filter((v) => Number(v?.stock ?? 0) > 0).length;
  return Number(g.stock ?? 0) > 0 ? 1 : 0;
}

/** Aktif kurallardan, hediyesi stokta olanların tetik kategorileri (kartta "Hediyeli" rozeti) */
export function giftBadgeCategories(rules: { trigger_category_id: string | null; gift_product?: GiftProduct }[]): Set<string> {
  const s = new Set<string>();
  for (const r of rules) if (r.trigger_category_id && giftInStockCount(r.gift_product) > 0) s.add(r.trigger_category_id);
  return s;
}
