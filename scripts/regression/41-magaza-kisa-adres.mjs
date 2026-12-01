// MAĞAZA KISA ADRESLERİ (kullanıcı 2026-12-01: "yetişkin ayakkabısı görüp gelen bebek ayakkabısı görünce müşteri
// kaybediyorum … /magaza/yetiskin-ayakkabi (ayakkabı filtresi), /magaza/dodura (marka filtresi)"). src/lib/store-alias.ts.
// Mağazanın kendisi açılır, süzgeç önseçili; Google'a ayrı sayfa verilmez (noindex, canonical = mağaza). Panel › Ayarlar ›
// Reklam linkleri bu adresleri de listeler.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Mağaza kısa adresleri",
  async run(t) {
    await t.part("Adres çözümleme", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/store-alias.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!m) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const cats = [{ slug: "ayakkabi", segment: "yetiskin" }, { slug: "bot", segment: "yetiskin" }, { slug: "ilkadim", segment: "ilkadim" }];
      const brands = m.brandSegments([
        { brands: { slug: "dodura" }, categories: { segment: "yetiskin" } }, { brands: { slug: "dodura" }, categories: { segment: "yetiskin" } },
        { brands: { slug: "attipas" }, categories: { segment: "ilkadim" } }, { brands: { slug: "attipas" }, categories: { segment: "ilkadim" } },
        { brands: { slug: "attipas" }, categories: { segment: "yetiskin" } }, { brands: null, categories: { segment: "yetiskin" } },
      ]);
      const r = (s) => JSON.stringify(m.resolveStoreAlias(s, cats, brands));
      const ok = r("yetiskin") === JSON.stringify({ seg: "yetiskin", cat: null, brand: null })
        && r("yetiskin-ayakkabi") === JSON.stringify({ seg: "yetiskin", cat: "ayakkabi", brand: null })
        && r("ilkadim-ayakkabi") === "null" && r("yetiskin-xyz") === "null" && r("olmayan") === "null"
        && r("dodura") === JSON.stringify({ seg: "yetiskin", cat: null, brand: "dodura" })
        && r("attipas") === JSON.stringify({ seg: "ilkadim", cat: null, brand: "attipas" });
      t.add(ok ? "ok" : "fail", "/magaza/yetiskin-ayakkabi → Yetişkin + Ayakkabı; /magaza/dodura → Yetişkin + Dodura; /magaza/attipas → İlkadım; bilinmeyen → 404",
        ["yetiskin-ayakkabi", "ilkadim-ayakkabi", "dodura", "attipas", "olmayan"].map((s) => `${s}=${r(s)}`).join(" "));
    });

    await t.part("Sayfa + panel", async () => {
      const pg = rd("src/app/magaza/[segment]/page.tsx");
      t.add(/async function storeTarget/.test(pg) && /robots: \{ index: false, follow: true \}/.test(pg) && /initialCat=\{target\.cat\} initialBrand=\{target\.brand\}/.test(pg)
        && /if \(!target\) notFound\(\)/.test(pg) ? "ok" : "fail", "Kısa adres mağazayı süzgeç seçili açar; Google'a ayrı sayfa verilmez; bilinmeyen adres 404");
      const g = rd("src/components/SizeFilterGrid.tsx");
      t.add(/p\.categories\?\.slug === initialCat/.test(g) && /useState<string \| null>\(initialBrand \?\? null\)/.test(g) ? "ok" : "fail", "Mağaza ızgarası önseçili kategori / markayla açılıyor (müşteri yine değiştirebilir)");
      const ad = rd("src/components/admin/settings/AdLinksCard.tsx");
      t.add(/\/magaza\/\$\{seg\}-\$\{c\.slug\}/.test(ad) && /\/magaza\/\$\{b\.slug\}/.test(ad) ? "ok" : "fail", "Panel › Reklam linkleri kategori ve marka kısa adreslerini de listeliyor");
    });
  },
};
