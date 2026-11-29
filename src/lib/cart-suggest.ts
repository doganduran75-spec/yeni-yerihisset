// Sepet önerisi kuralı (kullanıcı 2026-11-29, ziyaretçi videosu: yetişkin botunun yanında bebek ayakkabısı öneriliyordu):
// sepetteki ürünlerin mağazası (kategori segmenti: yetiskin / ilkadim) bulunur, öneriler yalnız o mağazadan gelir.
// Sepetteki ürün öneride çıkmaz. Sepetin mağazası bilinmiyorsa (kategorisiz ürün) eski davranış: en yeni ürünler.

type Row = { id: string; categories?: { segment?: string | null } | { segment?: string | null }[] | null };

export const segOf = (p: Row): string | null => {
  const c = Array.isArray(p.categories) ? p.categories[0] : p.categories;
  return c?.segment ?? null;
};

export function pickSuggestions<T extends Row>(candidates: T[], inCart: Row[], cartIds: string[], n = 4): T[] {
  const ex = new Set(cartIds);
  const segs = new Set(inCart.map(segOf).filter((s): s is string => !!s));
  return candidates
    .filter((p) => !ex.has(p.id))
    .filter((p) => !segs.size || segs.has(segOf(p) ?? ""))
    .slice(0, n);
}
