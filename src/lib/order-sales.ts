/* eslint-disable @typescript-eslint/no-explicit-any */
// SATIŞ = SİPARİŞ (kullanıcı 2026-12-19, 7 günlük analiz: istatistikte 2 satış, siparişlerde 4 gerçek site satışı — "Evet, düzelt").
// Ziyaretçi yolculuğundaki "satın alma" adımı yalnız çerezi kabul eden (ya da seçim yapmayan) ziyaretçide kaydolur; reddeden
// müşterinin satışı istatistikte görünmüyordu. Satış sayısı ve ciro artık SİPARİŞLERDEN: sitemizden verilmiş, ödemesi alınmış,
// iptal edilmemiş siparişler (pano ciro kuralı: tutar − iade). Kaynak: ziyaret kaydı varsa o ziyaretin kaynağı, yoksa siparişin
// kendi reklam kaynağı (orders.attribution.source — çerez onayından bağımsız saklanır, src/lib/ad-context.ts), o da yoksa
// "kaynak bilinmiyor". İstatistik sayfası ve analiz paketi aynı kuralı kullanır.
// Saf modül (import yok; regresyon Node'da doğrudan yükler) — kaynak adı için çağıran sessionSource'u verir (src/lib/traffic-source.ts).
type SourceFn = (s: { utm_source?: string | null; utm_medium?: string | null; landing_path?: string | null; referrer?: string | null }) => string;

export type SaleOrder = {
  id: string; created_at: string; total_amount: number | string | null; refunded_amount?: number | string | null;
  channel?: string | null; import_source?: string | null; status?: string | null; payment_status?: string | null;
  attribution?: { source?: Record<string, unknown> | null } | null; user_id?: string | null;
};

export const SALE_PAYMENT = ["paid", "partial_refund", "refunded"];
export const UNKNOWN_SOURCE = "kaynak bilinmiyor";

/** Sitemizden verilmiş, ödemesi alınmış, iptal edilmemiş sipariş (eski siteden aktarılan / pazaryeri hariç) */
export function isSiteSale(o: SaleOrder): boolean {
  return (o.channel || "site") === "site" && !o.import_source && SALE_PAYMENT.includes(String(o.payment_status || "")) && o.status !== "cancelled";
}

/** Ciroya giren tutar: sipariş tutarı − iade (panodaki ciro kuralı) */
export function saleNet(o: SaleOrder): number {
  const total = Number(o.total_amount || 0);
  const refunded = Math.min(Number(o.refunded_amount || 0), total);
  return Math.max(0, Math.round((total - refunded) * 100) / 100);
}

/** Siparişin kendi reklam kaynağından istatistikteki kaynak / kampanya adı (ziyaret kaydı olmayan satış için) */
export function orderSaleSource(o: SaleOrder, sessionSource: SourceFn): { source: string; campaign: string | null } {
  const s = (o.attribution?.source || null) as Record<string, any> | null;
  if (!s || !(s.utm_source || s.gclid || s.fbclid)) return { source: UNKNOWN_SOURCE, campaign: null };
  const q = s.gclid ? "?gclid=1" : s.fbclid ? "?fbclid=1" : "";
  const source = sessionSource({ utm_source: s.utm_source || null, utm_medium: s.utm_medium || null, landing_path: `${s.landing || "/"}${q}`, referrer: null });
  return { source, campaign: s.utm_campaign ? String(s.utm_campaign) : null };
}

export type Sale = { id: string; t: string; total: number; source: string; campaign: string | null; tracked: boolean };

/**
 * Satış listesi: her sipariş bir satış. trackedSource(orderId) → o siparişin satın alma adımını içeren ziyaretin kaynağı
 * (yoksa undefined → siparişin kendi kaynağı).
 */
export function buildSales(orders: SaleOrder[], trackedSource: (orderId: string) => { source: string; campaign: string | null } | undefined,
  sessionSource: SourceFn, exclude: (o: SaleOrder) => boolean = () => false): Sale[] {
  return orders.filter((o) => isSiteSale(o) && !exclude(o)).map((o) => {
    const tr = trackedSource(o.id);
    const src = tr ?? orderSaleSource(o, sessionSource);
    return { id: o.id, t: o.created_at, total: saleNet(o), source: src.source, campaign: src.campaign, tracked: !!tr };
  });
}
