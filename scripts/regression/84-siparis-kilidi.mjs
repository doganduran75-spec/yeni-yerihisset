// SİPARİŞ KİLİDİ + "KODU TEKRAR GÖNDER" (kullanıcı 2026-12-23: "o buton ilk gönderim sonrasında tekrar kodu gönder olarak
// değişmeli" / "paket hazır butonuna bastığımda yapılan işleme ait bir bilgilendirme göstererek diğer butonları pasif yapmalı.
// bu o ekrandaki tüm butonlar için geçerli").
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Sipariş kilidi + iade kodu düğmesi",
  async run(t) {
    const pg = rd("src/app/admin/orders/page.tsx");
    const lk = rd("src/components/admin/order-lock.tsx");
    await t.part("Sipariş kilidi", async () => {
      t.add(/<OrderLockBanner label=\{lock\.running\[selectedOrder\.id\]\} \/>/.test(pg) && /<div inert=\{!!lock\.running\[selectedOrder\.id\]\} data-order-body/.test(pg) ? "ok" : "fail", "İşlem sürerken detayda bilgi şeridi + bütün içerik pasif");
      t.add(/ids\.current\.has\(id\)/.test(lk) && /mine\.current/.test(lk) ? "ok" : "fail", "İkinci işlem başlamaz; panel yalnız kendi kilidini açar");
      t.add(!/setUpdatingId/.test(pg) && /await refreshOrder\(id\);[^\n]*finally \{ lock\.stop\(id\); \}/.test(pg) ? "ok" : "fail", "Kilit, siparişin yeni hâli okununca açılır");
      // Sunucuya giden her sipariş işlemi kilit almalı
      const body = (name) => { const i = pg.search(new RegExp(`async function ${name}\\(`)); return i < 0 ? "" : pg.slice(i, pg.indexOf("\n  }\n", i)); };
      const fns = ["updateField", "deleteOrder", "handleSkuLookup", "caseOp", "invoiceParasut", "refundParasut", "markPacked", "pickedUp", "pushTrendyolInvoice"];
      const bad = fns.filter((f) => !/lock\.start\(/.test(body(f)));
      t.add(!bad.length ? "ok" : "fail", "Durum, fatura, paket, kurye, talep, silme, ürün kodu: hepsi kilitli", bad.join(", "));
      const next = body("runNextAction");
      const ops = (next.match(/await shipFlowApi\(|marketplace-restock"/g) || []).length;
      t.add(ops > 0 && (next.match(/lock\.start\(/g) || []).length === ops ? "ok" : "fail", "Sıradaki adım düğmeleri: her sunucu işlemi kilitli", `${ops} işlem`);
      t.add((pg.match(/= useOrderBusy\(order\.id/g) || []).length === 2 && /useOrderBusy\(/.test(rd("src/components/admin/ShippingLabelBox.tsx")) && /useOrderBusy\(/.test(rd("src/components/admin/OrderAddressBox.tsx")) ? "ok" : "fail", "Talep, pazaryeri, etiket ve adres kutuları aynı kilide bağlı");
    });
    await t.part("İade kodu düğmesi", async () => {
      t.add(/sameCode \? "Kodu tekrar gönder" : codeSent \? "Yeni kodu gönder" : "Kodu müşteriye gönder"/.test(pg) && /data-code-sent/.test(pg) && /Kod tekrar gönderilsin mi\?/.test(pg) ? "ok" : "fail", "Gönderilince “Kodu tekrar gönder” + tarih; tekrar göndermeden önce sorar");
      t.add(/if \(r\.status !== "sent"\) await sb\.from\("order_cases"\)\.update\(\{ label_sent_at: null \}\)/.test(rd("src/app/api/admin/orders/case/route.ts")) ? "ok" : "fail", "E-posta gitmediyse gönderildi sayılmaz");
    });
  },
};
