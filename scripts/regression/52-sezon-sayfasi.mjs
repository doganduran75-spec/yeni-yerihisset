// SEZON SAYFASI (kullanıcı 2026-12-06): reklamlar mevsime uygun gruba gider — /sezon, panelde açık sezonun kategorileri
// (Kış: bot + ayakkabı, babet yok; Yaz: babet + ayakkabı, bot yok). Sezon değişince reklam adresi değişmez.
// Ayarlar › Kategoriler › Sezon sayfası; Reklam linkleri kartında ilk satır; site haritasında.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Sezon sayfası (/sezon — reklamlar mevsime uygun gruba)",
  async run(t) {
    await t.part("Kod", async () => {
      const pg = rd("src/app/sezon/page.tsx"), ls = rd("src/lib/season.ts");
      t.add(/getActiveSeason\(sb\)/.test(pg) && /q\.in\("category_id", season\.category_ids\)/.test(pg) && /q\.eq\("categories\.segment", "yetiskin"\)/.test(pg)
        && /sort_order: order\.get\(p\.categories\.id\)/.test(pg) && /canonical: `\$\{SITE\}\$\{SEASON_PATH\}`/.test(pg)
        && /\.eq\("is_active", true\)/.test(ls) ? "ok" : "fail",
        "/sezon açık sezonun kategorilerini sezondaki sırayla gösterir; açık sezon yoksa Yetişkin mağazasının tamamı (reklam boşa düşmez)");
      const card = rd("src/components/admin/settings/SeasonPagesCard.tsx"), ct = rd("src/components/admin/settings/CategoriesTab.tsx");
      t.add(/<SeasonPagesCard \/>/.test(ct) && /update\(\{ is_active: false \}\)\.eq\("is_active", true\)/.test(card) && /en az bir kategori seç/.test(card) ? "ok" : "fail",
        "Panelde sezon aç / kategori seç (Ayarlar › Kategoriler › Sezon sayfası); aynı anda tek sezon açık");
      t.add(/label: "Sezon sayfası \(önerilen\)", path: SEASON_PATH/.test(rd("src/components/admin/settings/AdLinksCard.tsx"))
        && /\$\{SITE_URL\}\/sezon/.test(rd("src/app/sitemap.ts")) && /p\.startsWith\("\/sezon"\)/.test(rd("src/components/MobileTabBar.tsx")) ? "ok" : "fail",
        "Reklam linklerinde ilk satır sezon sayfası; site haritasında; alt menüde Mağaza seçili görünür");
    });
    await t.part("Veritabanı", async () => {
      const ok = t.one(`SELECT (SELECT count(*) FROM public.season_pages WHERE is_active) = 1
        AND has_table_privilege('anon', 'public.season_pages', 'SELECT') AND NOT has_table_privilege('anon', 'public.season_pages', 'UPDATE')`);
      t.add(ok === "t" ? "ok" : "fail", "Tek sezon açık; ziyaretçi okur, değiştiremez");
      // Üye (yönetici olmayan) sezonu değiştiremez: kural yalnız yöneticiye
      const pol = t.one(`SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'season_pages' AND cmd = 'ALL' AND qual ~ 'is_admin'`);
      t.add(pol === "1" ? "ok" : "fail", "Sezonu yalnız yönetici değiştirir (is_admin kuralı)");
    });
    await t.part("Çalışan site", async () => {
      try {
        const r = await fetch(`${t.APP}/sezon`);
        const html = await r.text();
        const key = t.one("SELECT key FROM public.season_pages WHERE is_active LIMIT 1") || "";
        t.add(r.ok && new RegExp(`data-season="${key}"`).test(html) ? "ok" : "fail", "/sezon açık, açık sezonu gösteriyor", r.ok ? `açık sezon: ${key || "yok"}` : `HTTP ${r.status}`);
        // Sezondaki bir kategorinin ürünü VAR, sezonda olmayan yetişkin kategorisinin ürünü YOK
        const inS = t.one(`SELECT p.slug FROM public.products p JOIN public.season_pages s ON s.is_active AND p.category_id = ANY (s.category_ids) WHERE p.is_active LIMIT 1`);
        const outS = t.one(`SELECT p.slug FROM public.products p JOIN public.categories c ON c.id = p.category_id JOIN public.season_pages s ON s.is_active
          WHERE p.is_active AND coalesce(c.segment, 'yetiskin') = 'yetiskin' AND NOT (p.category_id = ANY (s.category_ids)) LIMIT 1`);
        t.add(inS && html.includes(`/products/${inS}"`) && (!outS || !html.includes(`/products/${outS}"`)) ? "ok" : "fail",
          "Yalnız sezonun kategorileri listeleniyor (ör. kışın babet yok)", `sezonda: ${inS || "-"} · sezon dışı: ${outS || "-"}`);
        const sm = await (await fetch(`${t.APP}/sitemap.xml`)).text();
        t.add(/\/sezon</.test(sm) ? "ok" : "fail", "Site haritasında /sezon");
      } catch (e) { t.add("warn", "Site denenemedi", String(e?.message || e)); }
    });
  },
};
