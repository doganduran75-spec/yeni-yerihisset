// KART İADESİ — siparişin ödendiği sağlayıcıdan otomatik iade (iyzico | Garanti). Tek yer: yönetici "Ücret iadesi yap"
// (src/app/api/admin/orders/action/route.ts) ve müşteri iptali (src/lib/customer-cancel.ts). Sipariş durumuna dokunmaz:
// çağıran, başarıdan sonra order_record_refund ile kaydeder (yöntem: bu dosyanın döndürdüğü "iyzico" | "garanti").
import { iyzicoRefund } from "@/lib/iyzico-refund";
import { garantiRefund } from "@/lib/garanti";

export type CardRefundOrder = {
  payment_method?: string | null;
  iyzico_payment_id?: string | null;
  garanti_order_id?: string | null;
  garanti_retref?: string | null;
  total_amount?: number | string | null;
  refunded_amount?: number | string | null;
};

/** Bu sipariş kartına otomatik iade edilebilir mi, hangi sağlayıcıdan (yoksa null: iade panelden elle yapılır) */
export function autoCardRefundProvider(o: CardRefundOrder): "iyzico" | "garanti" | null {
  if (o.payment_method === "garanti" && o.garanti_order_id) return "garanti";
  if (o.iyzico_payment_id) return "iyzico";
  return null;
}

export async function cardRefund(o: CardRefundOrder, amount: number, ip: string, note?: string):
  Promise<{ ok: true; method: "iyzico" | "garanti" } | { ok: false; error: string }> {
  const p = autoCardRefundProvider(o);
  if (p === "iyzico") {
    const r = await iyzicoRefund(String(o.iyzico_payment_id), amount, ip, note);
    return r.ok ? { ok: true, method: "iyzico" } : r;
  }
  if (p === "garanti") {
    const total = Number(o.total_amount || 0);
    const before = Number(o.refunded_amount || 0);
    // Tamamı + ilk iade → önce iptal (aynı gün, karta yansımaz), olmazsa iade — src/lib/garanti.ts
    const fullAndFirst = before <= 0.005 && Math.abs(amount - total) <= 0.005;
    const r = await garantiRefund({ orderId: String(o.garanti_order_id), amount, ip, fullAndFirst, retref: o.garanti_retref });
    return r.ok ? { ok: true, method: "garanti" } : r;
  }
  return { ok: false, error: "Bu sipariş kartla (iyzico / Garanti) otomatik ödenmemiş; iadeyi panelden yapıp başka bir yöntem seçin" };
}
