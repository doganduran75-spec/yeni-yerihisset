// BOT: KALIN ÇORAP → BİR BÜYÜK NUMARA (kullanıcı 2026-12-09: "botlar kalın çorap ile giyilebiliyor, beden seçimi alanına not
// ekleyip 1 numara yukarı yönlendirmemiz gerekiyor"). Kategori slug'ı "bot" olan üründe numara seçiminin altında not;
// "Numaramı bul" ölçünün bir büyük numarasını önerir (en büyük numarada o numara; çocuk tablosunda uygulanmaz).
import { readFileSync } from "node:fs";
import vm from "node:vm";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Bot ürününde kalın çorap notu + bir büyük numara önerisi",
  async run(t) {
    await t.part("Kod", async () => {
      const lib = rd("src/lib/size-chart.ts"), guide = rd("src/components/products/SizeGuide.tsx"), page = rd("src/app/products/[slug]/ProductPageClient.tsx");
      t.add(/THICK_SOCK_CATEGORIES = \["bot"\]/.test(lib) && /sizeUp=\{needsSizeUp\(product\.categories\?\.slug\)\}/.test(page)
        && /data-boot-size-note/.test(page) && /recommendSize\(chart, mm, \{ sizeUp \}\)/.test(guide) && /advice\.kind === "thick"/.test(guide) ? "ok" : "fail",
        "Bot ürün sayfası: numara seçiminde kalın çorap notu; Numaramı bul bir büyük önerir");
      // Öneri kuralı (saf işlev): TypeScript derleyicisiyle JS'e çevir, çalıştır
      const ts = (await import("typescript")).default;
      const js = ts.transpileModule(lib, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
      const ctx = {};
      try {
        const exp = {}; vm.runInNewContext(js, { exports: exp, module: { exports: exp } }); Object.assign(ctx, exp);
        const chart = { kids: false, grow_up_mm: 0, rows: [{ label: "38", min_mm: 241, max_mm: 247 }, { label: "39", min_mm: 248, max_mm: 254 }, { label: "40", min_mm: 255, max_mm: 261 }] };
        const a = ctx.recommendSize(chart, 245, { sizeUp: true }), b = ctx.recommendSize(chart, 245), c = ctx.recommendSize(chart, 258, { sizeUp: true });
        const kids = ctx.recommendSize({ ...chart, kids: true }, 245, { sizeUp: true });
        const ok = a.kind === "thick" && a.row.label === "39" && a.base.label === "38" && b.row.label === "38" && c.row.label === "40" && kids.row.label === "38"
          && ctx.needsSizeUp("bot") && !ctx.needsSizeUp("babet") && !ctx.needsSizeUp(null);
        t.add(ok ? "ok" : "fail", "Öneri: 24,5 cm → botta 39 (normalde 38); en büyük numarada aynı; çocukta yok",
          ok ? "" : JSON.stringify({ a: a?.row?.label, b: b?.row?.label, c: c?.row?.label, kids: kids?.row?.label }));
      } catch (e) { t.add("fail", "Öneri işlevi çalıştırılamadı", String(e?.message || e).slice(0, 120)); }
    });
    // Kullanıcı 2026-12-24 ("Siteyi de düzelt"): ürün açıklaması ve rehberler de aynı şeyi söyler (eskiden "kendi numaranızı alın")
    await t.part("Metinler bir büyük numara diyor", async () => {
      const sp = rd("src/config/static-pages.ts");
      t.add(!/bir numara büyük alman gerekmez/.test(sp) && /<b>Botta<\/b> kalın çorap payı için bir numara büyüğünü al/.test(sp) ? "ok" : "fail", "Hakkımızda › Numara seçimi: botta bir numara büyüğü");
      const n = t.one(`SELECT (SELECT count(*) FROM public.products p JOIN public.categories c ON c.id = p.category_id WHERE c.slug = 'bot' AND p.description ~ 'Hayır, kendi numaranızı alın')
        + (SELECT count(*) FROM public.static_pages WHERE body ~ 'bir numara büyük alman gerekmez')
        + (SELECT count(*) FROM public.kb_articles WHERE slug = 'ayak-olcusu-nasil-alinir' AND content ~ '<br>Hayır\\. Barefoot ayakkabıların burnu')
        + (SELECT count(*) FROM public.categories WHERE slug = 'bot' AND faq::text ~ 'numarayı çorapla ölçmenizi')`);
      t.add(String(n) === "0" ? "ok" : "fail", "Bot açıklaması, Hakkımızda, ölçü rehberi ve Bot soruları “kendi numaranı al” demiyor", `${n} kayıt`);
    });
  },
};
