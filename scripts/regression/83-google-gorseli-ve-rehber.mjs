// GOOGLE GÖRSELİ + İKİ REHBER YAZISI (kullanıcı 2026-12-20, 2026 Analytics analizi: "1-2 ok").
// 1) Babet Koyu Yeşil-Krep çok bakılıyor ama Google Alışveriş'te tıklanmıyor → üründe "Google görseli" seçimi (products.google_image);
//    besleme (Google + Meta) seçili resmi ana görsel yapar, sitedeki sıra değişmez; seçili resim ürünün resimlerinde değilse kapak.
// 2) "Ayak ölçüsü nasıl alınır?" + "Bebek ve çocuk ayak numarası" Bilgi Bankası'na (MIG 20261231000003), tablolu.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Google görseli + rehber yazıları",
  async run(t) {
    await t.part("Google görseli", async () => {
      const mig = rd("supabase/migrations/20261231000002_product_google_image.sql");
      t.add(/ADD COLUMN IF NOT EXISTS google_image text/.test(mig) ? "ok" : "fail", "products.google_image kolonu");
      const g = rd("src/lib/gmc-items.ts");
      t.add(/images, image_url, google_image,/.test(g) && /product\.google_image && imgs\.includes\(product\.google_image\)/.test(g) && /imgs\.filter\(\(u\) => u !== primaryImage\)/.test(g) ? "ok" : "fail", "Besleme: seçili Google görseli ana görsel (ürünün resimlerindeyse), diğerleri ek görsel");
      const f = rd("src/components/admin/products/ProductForm.tsx");
      t.add(/google_image: formData\.google_image && formData\.images\.includes\(formData\.google_image\) \? formData\.google_image : null/.test(f) && /data-google-image/.test(f) && /google_image: p\.google_image === url \? "" : url/.test(f) ? "ok" : "fail", "Panel: resmin üstünde “G” ile seç / kaldır, GOOGLE rozeti; silinen resim seçili kalmaz");
    });
    await t.part("Rehber yazıları", async () => {
      const kb = rd("supabase/migrations/20261231000003_kb_size_guides.sql");
      t.add(/'ayak-olcusu-nasil-alinir'/.test(kb) && /'bebek-cocuk-ayak-numarasi-tablosu'/.test(kb) && (kb.match(/WHERE NOT EXISTS/g) || []).length === 2 ? "ok" : "fail", "İki yazı, aynı adres varsa eklenmez");
      t.add((kb.match(/<table>/g) || []).length === 2 && /href="\/magaza\/yetiskin"/.test(kb) && /href="\/magaza\/ilkadim"/.test(kb) && /href="\/iade-degisim"/.test(kb) && !/TASLAK|Görsel önerisi|Hedef aramalar/.test(kb) ? "ok" : "fail", "Tablolar + iç bağlantılar var, taslak notları yazıya girmemiş");
      const pg = rd("src/app/bilgi-bankasi/[slug]/page.tsx");
      t.add(/\.kb-content table \{/.test(pg) && /\.kb-content th, \.kb-content td/.test(pg) ? "ok" : "fail", "Makale sayfasında tablo stili (telefonda yana kayar)");
    });
  },
};
