// ÜRÜNLER LİSTESİNDE MODEL (kullanıcı 2026-12-02: "ürünler sayfasında bir kolonda model bilgisini göster").
// Yönetici › Ürünler tablosunda Kategori'nin yanında "Model" sütunu (Ayarlar › Varyasyonlar › Modeller: kod · ad; yoksa "-").
// Liste ürünleri product_models ile tek sorguda alır → products → product_models arasında tek bağ olmalı (iki bağ olursa sorgu bozulur).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Ürünler listesinde model sütunu",
  async run(t) {
    await t.part("Ekran + veritabanı", async () => {
      const pg = rd("src/app/admin/products/page.tsx");
      t.add(/product_models\(code, name\)/.test(pg) && /<TableHead>Model<\/TableHead>/.test(pg) && /data-product-model/.test(pg) ? "ok" : "fail",
        "Ürünler tablosunda Model sütunu (kod · ad)", "src/app/admin/products/page.tsx eksik");
      const fk = Number(t.one(`SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND conrelid = 'public.products'::regclass AND confrelid = 'public.product_models'::regclass`) || 0);
      t.add(fk === 1 ? "ok" : "fail", "Ürün → model bağı tek (liste sorgusu modeli ürünle birlikte alabiliyor)", `${fk} bağ`);
    });
  },
};
