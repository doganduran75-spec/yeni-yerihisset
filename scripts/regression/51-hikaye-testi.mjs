// HİKÂYE TESTİ + MAĞAZA SORUSU KALKTI + GÖRSELLİ MAĞAZA PANELİ (kullanıcı 2026-12-06, rakip incelemesi sonrası:
// Vivobarefoot / Be Lenka açılışta soru sormuyor, ürünü önce gösteriyor).
//  - Hikâyenin sonundaki "Mağazanı seç" ekranı yok: hikâye bitince (ya da "Alışverişe geç") kapanır, ana sayfadaki
//    görselli kategori kutularına (#kategoriler) inilir.
//  - Ölçüm: hikâyeyi görecek ilk ziyaretçilerin yarısına gösterilmez (yazı-tura satır içi betikte); grup izinli ilk
//    oturuma "story_ab" adımı olarak eklenir → İstatistik › Excel › "Hikâye testi" (gördü / görmedi karşılaştırması).
//  - Alt menüdeki "Hangi mağaza?" paneli görselli: iki kart yan yana (/api/segment-covers).
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Hikâye testi (gördü / görmedi) + mağaza sorusu yok + görselli mağaza paneli",
  async run(t) {
    await t.part("Kod", async () => {
      const ps = rd("src/components/PrincipleStories.tsx"), hc = rd("src/components/HomeCategories.tsx");
      t.add(!/<SegmentChooser/.test(ps) && !/>Mağazanı seç</.test(ps) && !/setPhase\("choose"\)/.test(ps)
        && /finish\("bitti"\)/.test(ps) && /finish\("alisveris"\)/.test(ps) && /getElementById\("kategoriler"\)/.test(ps)
        && /id=\{desk \? undefined : "kategoriler"\}/.test(hc) ? "ok" : "fail",
        "Hikâye bitince mağaza sorusu YOK; kapanır, ana sayfadaki görselli kategori kutularına inilir");
      const sp = rd("src/lib/story-preload.ts");
      // 2026-12-12 test bitti → hikâye herkese (STORY_AB_SHARE = 1); yazı-tura kodu yerinde (yeni test gerekirse oran düşürülür)
      t.add(/export const STORY_AB_SHARE = 1;/.test(sp) && /Math\.random\(\)>=\$\{j\(STORY_AB_SHARE\)\}/.test(sp) && /"x:"\+Date\.now\(\)/.test(sp)
        && /window\.__yhStoryAb="g"/.test(sp)
        && /__yhStoryAb \|\| \(Math\.random\(\) < STORY_AB_SHARE \? "g" : "x"\)/.test(ps) && /localStorage\.setItem\(SEEN_KEY, `x:\$\{Date\.now\(\)\}`\)/.test(ps)
        ? "ok" : "fail", "Hikâye herkese açık (test bitti, 2026-12-12); grup kaydı tarayıcıda 'g'");
      const tr = rd("src/lib/track.ts"), api = rd("src/app/api/track/route.ts"), an = rd("src/app/admin/analytics/page.tsx");
      t.add(/function storyAbEvent\(\)/.test(tr) && /type: "story_ab"/.test(tr) && /2 \* 3600_000/.test(tr) && /queue\.unshift\(ab\)/.test(tr)
        && /"story_ab",/.test(api) && /sheet\(storyTest, "Hikâye testi"\)/.test(an) ? "ok" : "fail",
        "Grup izinli ilk oturuma bir kez 'story_ab' olarak yazılır, sunucu kabul eder, Excel'de 'Hikâye testi' sayfası");
      const sc = rd("src/components/SegmentChooser.tsx"), tb = rd("src/components/MobileTabBar.tsx");
      t.add(/compact \? "grid grid-cols-2 gap-3"/.test(sc) && /aspectRatio: compact \? "1 \/ 1"/.test(sc) && !/\{!compact && \(\s*<div className="relative w-full/.test(sc)
        && /fetch\("\/api\/segment-covers"\)/.test(tb) && /<SegmentChooser compact images=\{covers\}/.test(tb)
        && existsSync(new URL("../../src/app/api/segment-covers/route.ts", import.meta.url)) ? "ok" : "fail",
        "Alt menüdeki mağaza paneli görselli (iki kart yan yana, kare görsel)");
    });
    await t.part("Çalışan site", async () => {
      try {
        const r = await fetch(`${t.APP}/api/segment-covers`);
        const d = r.ok ? await r.json() : {};
        const has = (v) => (Array.isArray(v) ? v.length > 0 : !!v);
        t.add(has(d.yetiskin) && has(d.ilkadim) ? "ok" : "fail", "Mağaza paneli görselleri geliyor (Yetişkin + İlkadım)",
          r.ok ? `yetişkin: ${has(d.yetiskin) ? "var" : "YOK"}, ilkadım: ${has(d.ilkadim) ? "var" : "YOK"}` : `HTTP ${r.status}`);
        const html = await (await fetch(`${t.APP}/`)).text();
        t.add(/id="kategoriler"/.test(html) ? "ok" : "warn", "Ana sayfada kategori kutuları (#kategoriler)", "yok — panelde kategori kutuları kapalıysa normal");
        // Satır içi betiği gerçekten çalıştır: telefon, ilk ziyaret → iki grup da çıkmalı (yaklaşık yarı yarıya)
        const m = /<script data-story-preload[^>]*>([\s\S]*?)<\/script>/.exec(html);
        if (!m) { t.add("warn", "Hikâye testi betiği çalıştırılamadı", "ana sayfada hikâye betiği yok — hikâye panelde kapalıysa normal"); return; }
        let x = 0, g = 0;
        for (let i = 0; i < 400; i++) {
          // Ayrı, boş bir vm bağlamında (process / require yok); yalnız tarayıcının gereken parçaları taklit edilir
          const store = {};
          const ctx = {
            location: { search: "" }, innerWidth: 375, URLSearchParams, Array, Math, Date,
            localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
            matchMedia: () => ({ matches: false }), setTimeout: () => {},
            document: { documentElement: { classList: { add() {}, remove() {} } }, createElement: () => ({ setAttribute() {} }), head: { appendChild() {} } },
          };
          ctx.window = ctx;
          vm.runInNewContext(m[1], ctx, { timeout: 200 });
          if (/^x:\d+$/.test(store["yh:stories-seen"] || "")) x++; else if (ctx.__yhStoryAb === "g") g++;
        }
        t.add(x === 0 && g === 400 ? "ok" : "fail", "Hikâye canlıda herkese açık: telefondaki her ilk ziyaretçi hikâyeyi görür", `gördü ${g} / görmedi ${x} (400 deneme)`);
      } catch (e) { t.add("warn", "Site denenemedi", String(e?.message || e)); }
    });
  },
};
