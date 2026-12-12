// GOOGLE MERCHANT: FİYATSIZ KALEM GÖNDERİLMEZ (kullanıcı 2026-12-12, iş listesi c03 "ürünler onaylı mı, hata var mı?"):
// Merchant Center'da 3 kalem "Ürün fiyatı eksik / geçersiz" diye onaylanmamıştı — sonradan anlaşıldı: eski WordPress
// sitesinden kalma kalemler (adres /urun/…, kimlik "a18g"), bizim beslemeden değil. Yine de korunma: panelde fiyatı boş
// kalem beslemede Number(null) = 0 diye yazılırdı; sitede de satılamaz (sipariş "fiyat bulunamadı"). Artık besleme
// (Google + Meta, aynı kaynak) fiyatı boş / 0 olan kalemi göndermez; panelde fiyat girilince kendiliğinden geri gelir.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Google Merchant: fiyatsız kalem gönderilmez",
  async run(t) {
    await t.part("Kod", async () => {
      const g = rd("src/lib/gmc-items.ts");
      t.add(/return items\.filter\(\(it\) => Number\.isFinite\(it\.price\) && it\.price > 0 && \(it\.salePrice == null \|\| it\.salePrice > 0\)\);/.test(g) ? "ok" : "fail",
        "Besleme fiyatı boş / 0 olan kalemi göndermez (Google'da \"fiyat eksik\" onaylanmama olmaz)");
      const reg = rd("scripts/regression.mjs");
      t.add(/count\(\*\) FILTER \(WHERE coalesce\(v\.price, 0\) > 0\) AS np/.test(reg) && /Fiyatı boş aktif kalem/.test(reg) ? "ok" : "fail",
        "Deploy testi besleme sayımında fiyatsız kalemi saymaz, adıyla uyarır");
      t.add(/realPrice/.test(rd("src/lib/order-pricing.ts")) && /fiyat bulunamadı/.test(rd("src/lib/order-pricing.ts")) ? "ok" : "fail",
        "Sitede fiyatsız kalem satılmıyor (besleme ile tutarlı)");
    });
  },
};
