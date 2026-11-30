// ÜRÜN SAYFASI / HAKKIMIZDA GÖRÜNÜM (kullanıcı 2026-11-29 Android notları + 2026-11-30 kontrol turu):
// yorumsuz üründe "☆☆☆☆☆ 0.0 (0 Değerlendirme)" yazıyordu; galeride 5. küçük foto tek başına alt satıra düşüyordu;
// Hakkımızda'da 4 prensip kartı 5 sütunluk ızgarada duruyor, sağda boşluk kalıyordu.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Ürün sayfası + Hakkımızda görünüm",
  async run(t) {
    await t.part("Görünüm", async () => {
      const rv = rd("src/components/products/ProductReviews.tsx");
      t.add(/\{reviews\.length > 0 && \(\s*\n\s*<div className="flex items-center gap-3" data-review-summary>/.test(rv) ? "ok" : "fail",
        "Yorumsuz üründe puan satırı (0.0 / 0 Değerlendirme) gösterilmez");
      const pp = rd("src/app/products/[slug]/ProductPageClient.tsx");
      t.add(/data-gallery-thumbs/.test(pp) && /overflow-x-auto/.test(pp.slice(pp.indexOf("data-gallery-thumbs") - 120, pp.indexOf("data-gallery-thumbs"))) && /shrink-0 snap-start w-\[calc\(\(100%-2\.25rem\)\/4\)\]/.test(pp) ? "ok" : "fail",
        "Galeri küçük fotoğrafları tek satır (fazlası yana kayar)");
      const hk = rd("src/app/hakkimizda/page.tsx");
      t.add(/data-principle-grid/.test(hk) && /principles\.length >= 5 \? "lg:grid-cols-5"/.test(hk) && !/lg:grid-cols-5 gap-4">\s*\n\s*\{principles\.map/.test(hk) ? "ok" : "fail",
        "Hakkımızda prensip kartları: sütun sayısı kart sayısı kadar");
      const sp = rd("src/config/static-pages.ts");
      const blk = sp.slice(sp.indexOf('"hakkimizda-bilgi": {'), sp.indexOf('"barefoot-nedir": {'));
      t.add(/draftDefault: false/.test(blk) && !/\[[A-ZÇĞİÖŞÜa-zçğıöşü][^\]]{3,}\]/.test(blk.slice(blk.indexOf("body:"))) && (blk.match(/<h2>/g) || []).length === 4 ? "ok" : "fail",
        "Hakkımızda › Ayakkabılarımız hakkında: 4 sekme dolu, köşeli parantezli not yok, yayında");
    });
  },
};
