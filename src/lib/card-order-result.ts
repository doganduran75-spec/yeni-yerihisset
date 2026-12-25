/* eslint-disable @typescript-eslint/no-explicit-any */
// KART ÖDEMESİ SONUCU — iyzico ve Garanti dönüşlerinin ortak yan etkileri (tek kural):
//   onay  → sipariş "ödendi" (TEK SEFERLİK), kontrol notları, stok düşümü (soft), bildirimler, kupon sayacı,
//           şifresiz hesaba aktivasyon e-postası
//   red   → sipariş iptal (TEK SEFERLİK), ayrılan stok + kredi geri, neden sipariş geçmişine + "Hata alan müşteriler"
// Eskiden yalnız src/app/api/checkout/iyzico/callback/route.ts içindeydi (2026-12-16 Garanti için ayrıldı; davranış aynı).
import { kickMarketplaceSync } from "@/lib/marketplace/sync";
import { restoreOrderCredit, reclaimOrderCredit } from "@/lib/store-credit";
import { isTestOrder } from "@/lib/notifications";

export type CardOrderRow = { id: string; user_id: string | null; total_amount: number | string; order_number?: number | null; payment_status?: string | null; status?: string | null };

/**
 * Ödeme onaylandı. paidUpdate: sağlayıcıya özel kolonlar (iyzico_payment_id / garanti_retref …).
 * providerAmount: sağlayıcının onayladığı tutar (TL) — sipariş tutarından farklıysa not düşülür.
 * Dönüş: "claimed" (bu çağrı onayladı) · "already" (önceden onaylanmış / aynı anda gelen ikinci dönüş — yan etkisiz).
 */
export async function confirmCardOrderPaid(supabase: any, order: CardOrderRow, opts: {
  paidUpdate: Record<string, unknown>; providerAmount?: number | null; provider: string; extraNotes?: string[];
}): Promise<"claimed" | "already"> {
  if (order.payment_status === "paid") return "already";
  // Durum yeniden okunur: banka sorgusu sürerken sipariş iptal edilmiş olabilir
  const { data: now } = await supabase.from("orders").select("status, auto_expired").eq("id", order.id).maybeSingle();
  const wasCancelled = (now?.status ?? order.status) === "cancelled"; // süresi dolup / başarısız sayılıp iptal edilmişti

  // TEK SEFERLİK (güvenlik 2026-11-16): yalnız henüz "ödendi" olmayan satır güncellenir
  const { data: claimed, error: claimErr } = await supabase
    .from("orders")
    // recovery_due_at: "ödemen yarıda kaldı" hatırlatması ödeyen müşteriye gitmesin
    .update({ status: "processing", payment_status: "paid", shipment_status: "preparing", ...(wasCancelled ? { auto_expired: false, recovery_due_at: null } : {}), ...opts.paidUpdate })
    .eq("id", order.id)
    .neq("payment_status", "paid")
    .select("id");
  if (claimErr) throw new Error(`sipariş onaylanamadı: ${claimErr.message}`);
  if (!claimed?.length) return "already";

  const notes: string[] = [];
  const amt = Number(opts.providerAmount ?? NaN);
  if (Number.isFinite(amt) && Math.abs(amt - Number(order.total_amount)) > 0.01) {
    notes.push(`⚠ ${opts.provider} tutarı (₺${amt.toFixed(2)}) sipariş tutarından (₺${Number(order.total_amount).toFixed(2)}) farklı — kontrol et`);
  }
  if (wasCancelled) {
    notes.push(now?.auto_expired ? "Ödeme süresi dolup otomatik iptal edilmişti; ödeme sonradan geldi → sipariş yeniden açıldı"
      : "Sipariş “ödeme başarısız” diye iptal edilmişti; ödemenin alındığı doğrulandı → sipariş yeniden açıldı");
    // İptalde stoğa dönen adet sıfırlanır; yoksa bu sipariş sonradan iptal / iade edilince stok geri eklenmez (restore_order_stock)
    await supabase.from("order_items").update({ restocked_qty: 0 }).eq("order_id", order.id);
    // İptalde geri yüklenen kredi yeniden düşülür (müşteri krediyle indirilmiş tutarı ödedi)
    const { shortfall } = await reclaimOrderCredit(supabase, order.id);
    if (shortfall > 0) notes.push(`⚠ Bu siparişte kullanılan YeriHisset Kredisi iptalde geri verilmişti; yeniden düşülürken bakiye yetmedi — ₺${shortfall.toFixed(2)} eksik (müşteri bu tutarı fazladan indirim almış oldu)`);
  }
  for (const n of [...notes, ...(opts.extraNotes || [])]) {
    await supabase.from("order_events").insert({ order_id: order.id, type: "note", note: n });
  }

  // STOK DÜŞÜMÜ (soft): para çekildi → sipariş ASLA reddedilmez; stok yetmezse 0'a sabitlenir + admin notu
  try {
    const { data: reduceRes } = await supabase.rpc("reduce_order_stock", { p_order_id: order.id, p_strict: false });
    kickMarketplaceSync(); // stok değişti → pazaryerlerine gönder
    const shortages = reduceRes?.shortages;
    if (Array.isArray(shortages) && shortages.length > 0) {
      console.error("[card-result] STOK EKSİĞİ order", order.id, shortages);
      const note = "⚠ STOK EKSİĞİ (ödeme alındı): " + shortages
        .map((s: any) => `${s.title || s.product_id} — gereken ${s.needed}, mevcut ${s.available}`)
        .join("; ");
      await supabase.from("orders").update({ admin_note: note }).eq("id", order.id);
    }
  } catch (e) {
    console.error("[card-result] stok düşümü hatası:", e);
  }

  // Bildirimler (beklenmez)
  Promise.allSettled([
    import("@/lib/meta-capi").then(({ sendMetaPurchaseFromOrder }) => sendMetaPurchaseFromOrder(order.id)),
    import("@/lib/notifications").then(({ sendOrderNotification }) =>
      sendOrderNotification("order_placed", { orderId: order.id, userId: order.user_id as string })),
    import("@/lib/notifications").then(({ sendAdminNewOrderNotification }) =>
      sendAdminNewOrderNotification(order.id).then((r) => {
        if (r.status !== "sent") console.error("[admin-order-mail]", JSON.stringify(r));
        else console.log("[admin-order-mail] sent");
      })),
    import("@/lib/notifications").then(({ alertOutOfStockForOrder }) => alertOutOfStockForOrder(order.id)),
    import("@/lib/telegram").then(({ kickTelegram }) => kickTelegram()),
    import("@/lib/coupon-rules").then(({ countOrderCoupons }) => countOrderCoupons(supabase, order.id, order.user_id)),
  ]).catch(() => {});

  // Misafir (şifresiz hesap) → "hesabını aktifleştir" e-postası
  (async () => {
    const { data: prof } = await supabase.from("profiles").select("email, first_name").eq("id", order.user_id).maybeSingle();
    if (!prof?.email) return;
    const { data: st } = await supabase.rpc("account_password_state", { p_email: prof.email });
    if (st !== "passwordless") return;
    const { sendGuestActivationEmail, reportCustomerEmailFailure } = await import("@/lib/notifications");
    const r = await sendGuestActivationEmail({
      email: prof.email,
      name: prof.first_name ?? null,
      orderLabel: order.order_number ? `YH${order.order_number}` : null,
    });
    if (r.status !== "sent") {
      console.error("[guest-activation]", r.error);
      await reportCustomerEmailFailure({ orderId: order.id, email: prof.email, kind: "hesap aktivasyonu", reason: r.error });
    }
  })().catch((e) => console.error("[guest-activation]", e?.message || e));

  return "claimed";
}

/**
 * Ödeme olmadı. Dönüş: true (bu çağrı iptal etti) · false (sipariş artık "bekliyor" değil — yan etkisiz).
 * reason: sipariş geçmişine + Pano › "Hata alan müşteriler"e (kart bilgisi yok).
 */
export async function failCardOrder(supabase: any, order: CardOrderRow, reason: string): Promise<boolean> {
  if (order.payment_status !== "pending") return false;
  const { data: failedNow, error: failErr } = await supabase
    .from("orders")
    .update({ status: "cancelled", payment_status: "failed" })
    .eq("id", order.id)
    .eq("payment_status", "pending")
    .select("id");
  if (failErr) throw new Error(`sipariş iptal edilemedi: ${failErr.message}`);
  if (!failedNow?.length) return false;
  await supabase.rpc("restore_order_stock", { p_order_id: order.id });
  kickMarketplaceSync();
  await restoreOrderCredit(supabase, order.id);
  // Regresyon test siparişi (@….test üye) panoyu "hata alan müşteri" ile doldurmasın
  if (!(await isTestOrder(supabase, order.user_id)))
    await supabase.from("client_errors").insert({ kind: "payment_failed", message: String(reason).slice(0, 300), path: "/checkout", user_id: order.user_id ?? null, order_id: order.id });
  await supabase.from("order_events").insert({ order_id: order.id, type: "note", note: `Kart ödemesi başarısız: ${reason}` });
  return true;
}
