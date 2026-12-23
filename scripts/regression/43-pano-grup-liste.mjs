// PANO GRUPLARI = ÜYELER LİSTESİ (kullanıcı 2026-12-01: "panodaki rakamlar ile üyeler sayfası denk gelmedi"). Pano › Kişiler
// kartı herkesi tek gruba koyar (en üstteki geçerli); Üyeler'deki "Rol" süzgeci rolü olan herkesi getiriyordu (Tutkun'da Meraklı
// rolü de var). MIG 20261216: profile_tier tek kural → pano + Üyeler › "Grup" süzgeci; pano satırına tıklayınca liste o grupla
// açılır. Sayıların birebir tuttuğu MIG kontrolünde (scripts/regression.mjs 20261216), canlı süzgeç denemesi 10-siparis-akisi.mjs.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Pano grupları = Üyeler listesi",
  async run(t) {
    await t.part("Ekran", async () => {
      const mig = rd("supabase/migrations/20261216000001_people_tier_filter.sql");
      t.add(/public\.profile_tier\(pr\.id\) AS tier/.test(mig) && /p_tier IS NULL OR \(p\.deleted_at IS NULL AND public\.profile_tier\(p\.id\) = p_tier\)/.test(mig) ? "ok" : "fail",
        "Pano sayımı ve liste süzgeci aynı kuralı (profile_tier) kullanıyor");
      const pg = rd("src/app/admin/members/page.tsx");
      t.add(/data-tier-filter/.test(pg) && /p_tier: tierFilter \|\| null/.test(pg) && /get\("grup"\)/.test(pg) && !/Rol: tümü/.test(pg) && /data-kisi-hint/.test(pg) ? "ok" : "fail",
        "Üyeler: Rol yerine Grup süzgeci, ?grup= ile kendiliğinden listeler; Kişi grubunda Kişiler sekmesi notu");
      const ds = rd("src/components/admin/DashboardSummary.tsx");
      t.add(/href=\{`\/admin\/members\?grup=\$\{r\.slug\}`\}/.test(ds) ? "ok" : "fail", "Pano › Kişiler satırına tıklayınca Üyeler aynı grupla açılıyor");
    });
    // HAFTALIK TREND (kullanıcı 2026-12-23): solda roller, Toplam, sonra 6 hafta yeni katılan; Satış Özeti'nin altında aynı genişlikte
    await t.part("Haftalık yeni katılan", async () => {
      const mig = rd("supabase/migrations/20261231000004_people_tiers_weekly.sql");
      t.add(/weeks int\[\]/.test(mig) && /generate_series\(1, 6\)/.test(mig) && /date_trunc\('week', now\(\) AT TIME ZONE 'Europe\/Istanbul'\)/.test(mig) && /REVOKE ALL ON FUNCTION public\.people_tiers\(\) FROM PUBLIC, anon, authenticated/.test(mig) ? "ok" : "fail", "Grup başına son 6 hafta (Pazartesi, Türkiye saati); dışarıya kapalı");
      const api = rd("src/app/api/admin/dashboard-summary/route.ts");
      t.add(/Array\.from\(\{ length: 6 \}/.test(api) && /"Bu hafta"/.test(api) && /t\.weeks/.test(api) ? "ok" : "fail", "Başlıklar aynı 6 hafta, en sağda “Bu hafta”");
      const ds = rd("src/components/admin/DashboardSummary.tsx");
      const sales = ds.indexOf("{/* Satış özeti */}"), people = ds.indexOf("data-people-weekly"), kids = ds.lastIndexOf("{children}");
      t.add(sales > 0 && sales < people && people < kids && /lg:grid-cols-2 items-start">\s*<div className="space-y-3 min-w-0">/.test(ds) && !/Son 30 gün/.test(ds) ? "ok" : "fail", "Kişiler, Satış Özeti'nin altında aynı sütunda; Bugünün işleri sağda");
    });
  },
};
