/* eslint-disable @typescript-eslint/no-explicit-any */
// GARANTİ MUTABAKATI — bankada ödenmiş, bizde ödenmemiş / iptal görünen sipariş (YH41807, kullanıcı 2026-12-25).
// GarantiPay'de müşteri kendi uygulamasında onaylar; tarayıcıya dönmeyebilir ya da dönüş 3D bilgisi taşımaz. İki kullanım:
//   • zamanlanmış (15 dk, /api/cron/expire-orders, süresi dolanları iptalden ÖNCE): son 3 saatin ödenmemiş Garanti siparişleri
//   • panel: siparişte "Garanti'ye sor: ödendi mi?" (/api/admin/orders/garanti-check)
// Yalnız kesin çekilmiş para (inquiryCaptured: onay + provizyon no + tutar birebir) siparişi kendiliğinden açar.
import { garantiConfig, garantiInquiry, inquiryCaptured, type GarantiInquiry } from "@/lib/garanti";
import { confirmCardOrderPaid } from "@/lib/card-order-result";

export const RECONCILE_COLS = "id, user_id, total_amount, order_number, payment_status, status, payment_method, garanti_order_id, refunded_amount";
const WINDOW_MS = 3 * 3_600_000;
const MAX_PER_RUN = 20;

/** Bu sipariş bankaya sorulabilir mi (Garanti'den başlatılmış, ödenmemiş, iade kaydı yok) */
export function canReconcile(o: any): boolean {
  return o?.payment_method === "garanti" && !!o.garanti_order_id && ["pending", "failed"].includes(o.payment_status) && !(Number(o.refunded_amount || 0) > 0);
}

/** Sorgu cevabı, yöneticiye okunur */
export function inquiryText(inq: GarantiInquiry): string {
  if (!inq.reachable) return `sorgu yapılamadı (${inq.error})`;
  if (inq.status === "NOT_FOUND") return "bankada bu siparişe ait işlem bulunamadı";
  return [`durum ${inq.status || "boş"}`, `kod ${inq.code || "boş"}`, `tutar ₺${(inq.authAmountKurus / 100).toFixed(2)}`, inq.authCode ? "provizyon var" : "provizyon yok"].join(", ");
}

export async function askGaranti(order: any, ip = "127.0.0.1"): Promise<{ captured: boolean; inq: GarantiInquiry }> {
  const c = garantiConfig();
  if (!c) return { captured: false, inq: { reachable: false, error: "Garanti ayarları sunucuda yok" } };
  const inq = await garantiInquiry(c, order.garanti_order_id, Number(order.total_amount), ip);
  return { captured: inquiryCaptured(inq, Number(order.total_amount)), inq };
}

/** Siparişi ödendi olarak aç — ortak kural (stok, kredi, e-posta, bildirim, kupon); iade için banka referansı yazılır */
export function openAsPaid(supabase: any, order: any, inq: GarantiInquiry, note: string) {
  const ref = inq.reachable ? { ...(inq.retref ? { garanti_retref: inq.retref } : {}), ...(inq.authCode ? { garanti_auth_code: inq.authCode } : {}) } : {};
  return confirmCardOrderPaid(supabase, order, { provider: "Garanti", paidUpdate: ref, extraNotes: [note] });
}

/** Son 3 saatin ödenmemiş Garanti siparişlerini bankaya sor; çekilmiş olanları aç. Dönüş: açılan siparişler (YH…) */
export async function reconcileGarantiOrders(supabase: any): Promise<string[]> {
  if (!garantiConfig()) return [];
  const { data, error } = await supabase.from("orders").select(RECONCILE_COLS)
    .eq("payment_method", "garanti").not("garanti_order_id", "is", null).in("payment_status", ["pending", "failed"])
    .gte("created_at", new Date(Date.now() - WINDOW_MS).toISOString())
    .lte("created_at", new Date(Date.now() - 3 * 60_000).toISOString()) // müşteri daha ödeme sayfasında
    .order("created_at", { ascending: false }).limit(MAX_PER_RUN);
  if (error) throw new Error(error.message);
  const opened: string[] = [];
  const until = Date.now() + 60_000; // banka yavaşsa süre dolanların iptali beklemesin
  for (const o of ((data as any[]) || []).filter(canReconcile)) {
    if (Date.now() > until) break;
    const { captured, inq } = await askGaranti(o);
    if (!captured) {
      if (inq.reachable && inq.approved) console.error("[garanti-reconcile] onaylı ama kesin değil:", o.garanti_order_id, inquiryText(inq));
      continue;
    }
    const r = await openAsPaid(supabase, o, inq, "Garanti'ye soruldu: para çekilmiş (müşterinin dönüşü siteye ulaşmamıştı)");
    if (r === "claimed") opened.push(o.order_number ? `YH${o.order_number}` : o.id);
  }
  return opened;
}
