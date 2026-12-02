// MAĞAZA KARTI + GÜVEN ŞERİDİ + KATEGORİ ÇİPLERİ (kullanıcı 2026-12-01, Yetişkin mağazası telefonda):
//  - Kart başlığı 3 satır büyük harf eğikti → "DODURA (yeşil) Barefoot Bot", altında renk noktaları + renk, "Premium Deri" küçük.
//    2026-12-02: "Premium Deri" (malzeme) satırı karttan kalktı (kullanıcı: kaldırırsak daha güzel).
//    Ürün adı değişmez (pazaryeri / fatura / Google aynı). Beğenilmezse geri alınabilir.
//  - Her kartta "DODURA" + "ÜCRETSİZ KARGO" etiketi → başlık altında tek ince şerit (Ücretsiz Kargo · Kolay İade-Değişim ·
//    %100 Müşteri Memnuniyeti); her ürün ücretsiz kargolu değilse şerit eşiği yazar, kart etiketleri kalır.
//  - Kategori açılır menüsü → görünen çipler, açılışta hepsi seçili; hepsi seçiliyken dokunulan tek başına seçilir,
//    sonra ekle / çıkar; hiçbiri ya da hepsi → hepsi.
//  - Ürün sayfasında Sepete Ekle altı kutuların yazısı büyüdü (aynı punto, sığıyor).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Mağaza kartı + güven şeridi + kategori çipleri",
  async run(t) {
    await t.part("Ürün adı bölme", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/product-title.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!m) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const a = m.splitTitle("Dodura Barefoot Bot - Premium Deri (Siyah-Siyah)", "Dodura");
      const b = m.splitTitle("Attipas Robot Ayakkabı (Gri-Mavi)", "Attipas");
      const c = m.splitTitle("YeriHisset Denge Barı", "YeriHisset");
      const d = m.splitTitle("Dodura Barefoot Ayakkabı - Premium Mat Deri (Koyu Yeşil-Siyah)", "Dodura");
      const e = m.splitTitle("Garip ürün adı", null);
      const ok = a.brand === "Dodura" && a.model === "Barefoot Bot" && a.material === "Premium Deri" && a.color === "Siyah-Siyah" && a.colors.length === 2
        && b.brand === "Attipas" && b.model === "Robot Ayakkabı" && b.material === null && b.colors.join("|") === "Gri|Mavi"
        && c.brand === "YeriHisset" && c.model === "Denge Barı" && c.color === null
        && d.colors.join("|") === "Koyu Yeşil|Siyah" && m.colorHex("Koyu Yeşil") && m.colorHex("natürel") && m.colorHex("Uzay Grisi") === null
        && e.brand === null && e.model === "Garip ürün adı"
        && m.colorHex("Mercan") !== m.colorHex("Turuncu") && !!m.colorHex("Koyu Kahverengi");
      t.add(ok ? "ok" : "fail", "Ad parçalanıyor: marka + model, malzeme, renk(ler); kalıba uymayan ad olduğu gibi", JSON.stringify({ a, b, c, d, e }));
    });

    await t.part("Ekran", async () => {
      const g = rd("src/components/SizeFilterGrid.tsx");
      t.add(/data-card-title/.test(g) && /tp\.brand && <span className="text-olive-600 uppercase">/.test(g) && /data-card-color/.test(g) && !/tp\.material/.test(g)
        && !/uppercase italic">\{product\.title\}/.test(g) ? "ok" : "fail", "Kart başlığı: MARKA (yeşil) + model, renk noktaları; malzeme satırı yok; büyük harf eğik tam ad yok");
      t.add(!/\{brand\.name\}<\/span>/.test(g) && /!hideFreeBadge && qualifiesFreeShipping/.test(g) ? "ok" : "fail", "Kartta marka etiketi yok; ücretsiz kargo etiketi yalnız şerit yokken");
      t.add(/useState<string\[\] \| null>\(\(\) =>/.test(g) && /function toggleCat/.test(g) && /if \(!cur\) next = \[id\]/.test(g) && /data-cat-chips/.test(g)
        && !/setSheet\("cat"\)/.test(g) ? "ok" : "fail", "Kategori çipleri: açılışta hepsi seçili, ilk dokunuş tek seçer, sonra ekle / çıkar (açılır menü yok)");
      // 2026-12-01 (2): renk noktaları üründeki Saya + Taban verisinden (1. saya, 2. taban); mercan / turuncu ayırt edilir;
      // numara seçiliyken marka listesi yalnız o numarası olan ürünlerden (42'de YeriHisset markası çıkmıyor)
      t.add(/const dots = saya && taban \? \[saya, taban\] : tp\.colors/.test(g) && /title=\{dotTitle\}/.test(g)
        && /saya:variant_options!products_saya_option_id_fkey\(value\), taban:variant_options!products_taban_option_id_fkey\(value\)/.test(rd("src/app/magaza/[segment]/page.tsx")) ? "ok" : "fail",
        "Renk noktaları ürünün Saya + Taban verisinden (yoksa addan)");
      t.add(/inCat\(p\) && \(!sizeFirstEff \|\| \(p\.product_variants/.test(g) ? "ok" : "fail", "Numara seçiliyken o numarası olmayan marka (aksesuar) süzgeçte çıkmıyor");
      const pg = rd("src/app/magaza/[segment]/page.tsx");
      t.add(/<TrustStrip freeLabel=\{freeLabel\} \/>/.test(pg) && /hideFreeBadge=\{allFree\}/.test(pg) && /TL üzeri ücretsiz kargo/.test(pg) ? "ok" : "fail",
        "Mağazada güven şeridi; her ürün ücretsiz kargolu değilse şerit eşiği yazar, kart etiketi kalır");
      const ts = rd("src/components/TrustStrip.tsx");
      t.add(/Kolay İade-Değişim/.test(ts) && /%100 Müşteri Memnuniyeti/.test(ts) && /grid-cols-3/.test(ts) ? "ok" : "fail", "Şerit: Ücretsiz Kargo · Kolay İade-Değişim · %100 Müşteri Memnuniyeti (tek satır)");
      const pp = rd("src/app/products/[slug]/ProductPageClient.tsx");
      t.add(/data-benefits/.test(pp) && /text-sm leading-tight font-bold text-slate-900 uppercase whitespace-nowrap/.test(pp) ? "ok" : "fail", "Ürün sayfası: Sepete Ekle altı kutu yazıları büyük ve aynı punto");
    });
  },
};
