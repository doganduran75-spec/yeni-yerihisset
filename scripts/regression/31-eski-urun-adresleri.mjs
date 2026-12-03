// ESKİ ÜRÜN / YAZI ADRESLERİ (kullanıcı 2026-11-29, Search Console verisi): Google'daki eski ürün bağlantılarının çoğu
// (…-ddrst01 gibi sonda model kodu, Attipas'ta "cocuk-ayakkabisi" → "ilk-adim-ayakkabisi", değişen renk adları) ürün yerine
// marka sayfasına düşüyordu; adı değişen eski yazılar (ör. "barefoot-bir-ciplak-ayaklinin-ozgecmisi", 1.868 gösterim, 1. sıra)
// makale yerine Bilgi Bankası listesine. Eski bağlantıdaki numara (?attribute_pa_numara=44) yeni sayfada seçili açılır.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Eski ürün / yazı adresleri doğru sayfaya",
  async run(t) {
    await t.part("Kural", async () => {
      let L = null;
      try { L = await import(new URL("../../src/lib/legacy-redirect.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!L) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const first = (o, want) => L.legacyProductCandidates(o).includes(want);
      const cases = [
        ["dodura-barefoot-ayakkabi-premium-deri-siyah-turuncu-ddrst01", "dodura-barefoot-ayakkabi-premium-deri-siyah-turuncu"],
        ["dodura-barefoot-ayakkabi-premium-deri-beyaz-beyaz-ddrbb01", "dodura-barefoot-ayakkabi-premium-deri-beyaz-beyaz-ddrbb01"],
        ["attipas-cutie-barefoot-cocuk-ayakkabisi-gri-a17c", "attipas-cutie-barefoot-ilk-adim-ayakkabisi-gri"],
        ["attipas-sports-barefoot-cocuk-ayakkabisi-gri-a20sp", "attipas-sports-barefoot-cocuk-ayakkabisi-gri"],
        ["dodura-barefoot-babet-premium-deri-celik-siyah-ddrbcs01", "dodura-barefoot-babet-premium-deri-celik-siyah"],
        ["dodura-barefoot-ayakkabi-premium-deri-mavi-naturel-ddrmn01", "dodura-barefoot-ayakkabi-premium-deri-mavi-naturel-ddrmk01"],
        ["yerihisset-denge-bari-90cm", "yerihisset-denge-bari"],
        ["attipas-cool-summer-barefoot-cocuk-ayakkabisi-mavi-a20co", "attipas-cool-summer-barefoot-ilk-adim-ayakkabisi-mavi"],
        ["attipas-rainbow-barefoot-cocuk-ayakkabisi-siyah-sr01", "attipas-rainbow-barefoot-cocuk-ayakkabisi-siyah"],
      ];
      const bad = cases.filter(([o, w]) => !first(o, w)).map(([o]) => o);
      const exactFirst = L.legacyProductCandidates("dodura-barefoot-ayakkabi-premium-deri-beyaz-beyaz-ddrbb01")[0] === "dodura-barefoot-ayakkabi-premium-deri-beyaz-beyaz-ddrbb01";
      t.add(!bad.length && exactFirst ? "ok" : "fail", "Eski ürün adı → yeni ürün (model kodu atılır, ilk-adim adı, değişen renk adları)", bad.join(" · "));
      t.add(L.LEGACY_POST_MAP["barefoot-bir-ciplak-ayaklinin-ozgecmisi"] === "/bilgi-bankasi/bir-ciplak-ayaklinin-ozgecmisi"
        && L.LEGACY_POST_MAP["blog-2-ciplak-ayakli-yurume-sebepleri"] === "/bilgi-bankasi/ciplak-ayakli-yurume-sebepleri"
        && L.LEGACY_POST_MAP["attipas-hakkinda-bilgi"] === "/marka/attipas" ? "ok" : "fail", "Adı değişen eski yazılar doğru makaleye");
      // Search Console 2026-12-03: eski ürün adresi kategoriyle (/urun/cocuk/<ad>/) "cocuk"u ürün adı sanıp mağazaya düşüyordu
      const sl = L.legacySlug;
      const sc = typeof sl === "function" && sl(["urun", "cocuk", "attipas-rainbow-barefoot-cocuk-ayakkabisi-siyah-sr01"]) === "attipas-rainbow-barefoot-cocuk-ayakkabisi-siyah-sr01"
        && sl(["urun", "gunluk-kullanim", "attipas-kingqueen-barefoot-cocuk-ayakkabisi-yesil-skq01", "feed"]) === "attipas-kingqueen-barefoot-cocuk-ayakkabisi-yesil-skq01"
        && sl(["urun", "dodura-barefoot-ayakkabi-premium-deri-siyah-turuncu-ddrst01"]) === "dodura-barefoot-ayakkabi-premium-deri-siyah-turuncu-ddrst01"
        && sl(["urun-kategori", "cocuk", "page", "2"]) === "cocuk" && sl(["yazi", "barefoot-ayakkabi-rehberi"]) === "barefoot-ayakkabi-rehberi";
      t.add(sc ? "ok" : "fail", "Kategorili eski ürün adresi (/urun/cocuk/<ad>/) ürüne gider, kategori adı ürün sanılmaz");
    });
    await t.part("Yönlendirme ucu", async () => {
      const lib = rd("src/lib/legacy-redirect.ts"), rt = rd("src/app/eski-adres/[...path]/route.ts");
      t.add(/const cands = legacyProductCandidates\(slug\)/.test(lib) && /const slug = legacySlug\(parts\)/.test(lib) && /if \(LEGACY_POST_MAP\[slug\]\) return LEGACY_POST_MAP\[slug\]/.test(lib)
        && /ilk-\?adim/.test(lib) && /attribute_pa_numara/.test(rt) && /\?beden=\$\{num\}/.test(rt) ? "ok" : "fail",
        "Uç yeni kuralları kullanır; eski numara bağlantısı ?beden ile o numarayı seçer");
    });
    await t.part("Çalışan site", async () => {
      try {
        const r = await fetch(`${t.APP}/urun/cocuk/attipas-rainbow-barefoot-cocuk-ayakkabisi-siyah-sr01`, { redirect: "manual" });
        const loc = r.headers.get("location") || "";
        t.add(r.status === 301 && /\/products\/attipas-rainbow/.test(loc) ? "ok" : "warn",
          "Kategorili eski ürün adresi ürüne yönlenir (ürün pasifse mağazaya düşer → uyarı)", `${r.status} → ${loc || "yok"}`);
      } catch (e) { t.add("warn", "Eski adres denenemedi", String(e?.message || e)); }
    });
    // Google Merchant (2026-11-29): ürün kimliği en fazla 50 karakter — "<ürün>_<varyant>" (73) 332 ürünü reddettirdi
    await t.part("Google ürün kimliği", async () => {
      const gi = rd("src/lib/gmc-items.ts");
      t.add(/id: String\(variant\.id\), \/\/ 36 karakter/.test(gi) && !/id: `\$\{product\.id\}_\$\{variant\.id\}`/.test(gi) ? "ok" : "fail",
        "Google / Meta ürün listesinde kimlik ≤ 50 karakter (numara kimliği)");
    });
  },
};
