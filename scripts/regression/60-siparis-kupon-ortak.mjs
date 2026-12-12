// SİPARİŞ DETAYINDA KUPON KODU + ORTAK (kullanıcı 2026-12-12, YH38953: "hangi kod kullanıldı göremedim, mert10 olması
// gerekiyor … hakediş oluşacak, her şey çalışıyor mu"). Detayda "Kupon indirimi · MERT10" ve kuponla gelen ortak
// "Satış ortağı (komisyon) mert · MERT10 kuponu ile" yazar. Birden çok kupon birleşince orders.coupon_id artık ortağa bağlı
// kupon (hakediş ortağı coupon_id'den bulur; eskiden ilk kupondu → ortak kuponu ikinci sıradaysa hakediş kaçardı).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Sipariş detayında kupon kodu + kuponla gelen satış ortağı",
  async run(t) {
    await t.part("Kod", async () => {
      const page = rd("src/app/admin/orders/page.tsx");
      t.add(/async function loadUsedCoupons\(order: Order\)/.test(page) && /from\("order_coupons"\)\.select\("coupon_id, discount"\)/.test(page)
        && /Kupon indirimi\{codes &&/.test(page) ? "ok" : "fail", "Sipariş detayı: kullanılan kupon kodu yazar");
      t.add(/\$\{couponAff!\.code\} kuponu ile/.test(page) ? "ok" : "fail", "Sipariş detayı: kuponla gelen satış ortağı yazar");
      const pick = /couponId = \(cr\.applied\.find\(\(a\) => a\.coupon\.affiliate_id\) \?\? cr\.applied\[0\]\)\?\.coupon\.id \?\? null;/;
      t.add(pick.test(rd("src/app/api/orders/create/route.ts")) && pick.test(rd("src/app/api/checkout/iyzico/initialize/route.ts")) ? "ok" : "fail",
        "Birden çok kuponda orders.coupon_id = ortağın kuponu (havale + kart)");
    });
  },
};
