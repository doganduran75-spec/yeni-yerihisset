// ELDEN TESLİM (kullanıcı 2026-12-18, YH40069: "fiziken buluştuk ve elden teslimat yaptım … kargoda, teslim edildi emailleri
// gönderilmemeli … oldu demiş oluyor … fatura kesme süreci çalışmalı, faturası da email gönderilmeli … 15 gün deneme
// sonrasında yorum isteme de çalışmalı"). /api/admin/orders/ship-flow op "hand_delivered" + sipariş ekranı "Elden teslim edildi".
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Elden teslim: e-postasız teslim + oldu + fatura + yorum isteme",
  async run(t) {
    await t.part("Kural", async () => {
      const r = rd("src/app/api/admin/orders/ship-flow/route.ts");
      const blk = r.slice(r.indexOf('body.op === "hand_delivered"'), r.indexOf('body.op === "hb_package"'));
      t.add(blk.length > 200 ? "ok" : "fail", "ship-flow: “hand_delivered” işlemi var");
      t.add(/shipment_status: "delivered"/.test(blk) && /fit_status: "ok", fit_answered_at: now/.test(blk) && /cargo_provider: "Elden teslim"/.test(blk) ? "ok" : "fail",
        "Teslim edildi + “oldu” (yorum isteme “oldu”dan 15 gün sonra) + kargo: Elden teslim");
      t.add(!/sendOrderNotification|markDelivered|markPickedUp/.test(blk) ? "ok" : "fail", "Kargoda / teslim edildi / oldu mu? e-postası gönderilmez");
      t.add(/autoInvoiceSiteOrder\(sb, orderId, "elden teslim"\)/.test(blk) && /sendInvoiceEmail\(sb, orderId\)/.test(blk) ? "ok" : "fail",
        "Fatura kesilir; önceden kesilmiş PDF varsa fatura e-postası hemen");
      t.add(/\["paid", "partial_refund"\]\.includes/.test(blk) && /\.not\("shipment_status", "in"/.test(blk) && /Pazaryeri siparişi elden teslim edilemez/.test(blk) ? "ok" : "fail",
        "Yalnız ödemesi alınmış, kargolanmamış site siparişi (tek seferlik güncelleme)");
      const inv = rd("src/lib/parasut-invoice.ts");
      t.add(/\["shipped", "delivered", "undelivered", "returned"\]\.includes\(o\.shipment_status/.test(inv) && /sendInvoiceEmail\(sb, orderId\)/.test(inv) ? "ok" : "fail",
        "Fatura PDF'i hazır olunca teslim edilmiş siparişe fatura e-postası gider (parasut-invoice)");
      // Kullanıcı 2026-12-18: "kargo firması olarak elden teslim tanımlı değil, ayarlardan ekle diyor ama elden teslim için vkn giremiyorum"
      t.add(/norm\(carrierName\)\.startsWith\("elden"\)/.test(inv) && /carrier = \{ name: co\.title, vkn \}/.test(inv) ? "ok" : "fail",
        "e-Arşiv: elden teslimde taşıyıcı şirketin kendisi (künyedeki unvan + vergi no) — kargo firması listesi gerekmez");
      const rw = rd("src/lib/review-winback.ts");
      t.add(/o\.fit_status === "ok" && o\.fit_answered_at/.test(rw) ? "ok" : "fail", "Yorum isteme “oldu” anından sayar");
      const ns = rd("src/lib/order-next-step.ts");
      t.add((ns.match(/handAction/g) || []).length >= 4 && /label: "Elden teslim edildi"/.test(ns) ? "ok" : "fail", "Sıradaki adım: Hazırlanıyor / Kargo hazırlandı aşamalarında “Elden teslim edildi”");
      t.add(/case "hand_delivered"/.test(rd("src/app/admin/orders/page.tsx")) ? "ok" : "fail", "Sipariş ekranı düğmesi (onay penceresiyle)");
    });
  },
};
