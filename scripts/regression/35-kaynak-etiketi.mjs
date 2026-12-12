// ZİYARET KAYNAĞI ETİKETİ + HIZLI TARAYICI (kullanıcı 2026-11-30, istatistik): "geldiği site" doluyordu ama "Kaynak" yalnız
// utm_source'a bakıyordu — Google reklamı (gad_source), Google ürün listesi (srsltid), Google araması, Instagram "doğrudan"
// görünüyordu; Tor çıkışlı tarayıcılar 6 sn'de 18 sayfa gezip insan sayılıyordu. Regresyon sonucu satırında bitiş saati (TR).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "İstatistik: kaynak etiketi + hızlı tarayıcı",
  async run(t) {
    await t.part("Kaynak etiketi", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/traffic-source.ts", import.meta.url)); } catch { /* eski Node */ }
      if (m) {
        const S = m.sessionSource;
        const cases = [
          [{ landing_path: "/?gad_source=1&gad_campaignid=1", referrer: "https://www.google.com/" }, "Google reklam"],
          [{ landing_path: "/?srsltid=AbC", referrer: "https://www.google.com/" }, "Google arama"],
          [{ landing_path: "/marka/dodura?srsltid=x", referrer: "android-app://com.google.android.googlequicksearchbox/" }, "Google arama"],
          [{ landing_path: "/", referrer: "https://www.google.com/" }, "Google arama"],
          [{ utm_source: "ig", referrer: "https://l.instagram.com/" }, "Instagram"],
          [{ landing_path: "/", referrer: "https://chatgpt.com/" }, "ChatGPT"],
          [{ landing_path: "/admin/analytics", referrer: "https://yerihisset.com/admin/analytics" }, "doğrudan"],
          [{ landing_path: "/" }, "doğrudan"],
          [{ utm_source: "meta", landing_path: "/?fbclid=1" }, "meta"],
          [{ utm_source: "chatgpt.com", landing_path: "/?utm_source=chatgpt.com" }, "ChatGPT"],
          // Google Ads URL son eki (2026-12-03): kampanyalar ayrı görünür, kaynak yine "Google reklam"
          [{ utm_source: "google-ads", utm_campaign: "arama-bot", landing_path: "/kategori/bot?utm_source=google-ads&gclid=x" }, "Google reklam"],
          // Reklam adresinde de etiket (google + cpc, 2026-12-12): aynı reklam iki satıra bölünmez
          [{ utm_source: "google", utm_medium: "cpc", utm_campaign: "arama-bot" }, "Google reklam"],
          [{ utm_source: "google", utm_medium: "organic" }, "Google"],
        ];
        const bad = cases.filter(([s, want]) => S(s) !== want).map(([s, want]) => `${JSON.stringify(s)} → ${S(s)} (beklenen ${want})`);
        t.add(bad.length ? "fail" : "ok", "Kaynak: reklam / Google ürün listesi / Google arama / Instagram / site içi doğru ayrılır", bad.join(" · "));
        const ev = (n, gap) => Array.from({ length: n }, (_, i) => ({ event_type: "page_view", created_at: new Date(1e12 + i * gap).toISOString() }));
        t.add(m.isCrawlerSession(ev(18, 350)) && !m.isCrawlerSession(ev(18, 20000)) && !m.isCrawlerSession(ev(5, 100)) ? "ok" : "fail",
          "Saniyede bir sayfa gezen 8+ sayfalık oturum bot sayılır; normal gezinti sayılmaz");
      } else t.add("warn", "Kural denenemedi", "Node TS yükleyemedi");
      const an = rd("src/app/admin/analytics/page.tsx");
      t.add(/const src = sessionSource\(s\);/.test(an) && /Kaynak: sessionSource\(s\)/.test(an) && /isCrawlerSession\(eventsBySession/.test(an)
        && /Bot: isBotS\(s\)/.test(an) && /sessionSource\(s\)/.test(rd("src/components/admin/MemberJourney.tsx")) ? "ok" : "fail",
        "İstatistik ekranı + Excel + üye yolculuğu bu etiketi kullanır");
    });
    await t.part("Regresyon bitiş saati", async () => {
      t.add(/timeZone: "Europe\/Istanbul"/.test(rd("scripts/regression.mjs")) && /bitiş \$\{trNow\} \(TR\)/.test(rd("scripts/regression.mjs")) ? "ok" : "fail",
        "Sonuç satırında Türkiye saatiyle bitiş saati");
    });
    await t.part("Google Analytics kimliği", async () => {
      const ga = rd("src/components/GoogleAnalytics.tsx"), se = rd("src/app/admin/settings/page.tsx");
      t.add(/\^G-\[A-Z0-9\]\{4,\}\$/.test(ga) && /data-ga-id-warning/.test(se) && /Google Analytics kimliği yanlış/.test(rd("scripts/regression.mjs")) ? "ok" : "fail",
        "“G-” ile başlamayan kimlik (ör. mülk numarası) panelde kırmızı uyarı, sitede yüklenmez, regresyonda HATA");
    });
    await t.part("Merchant ayar kartı", async () => {
      const se = rd("src/app/admin/settings/page.tsx");
      t.add(/data-gmc-id-note/.test(se) && !/onChange=\{\(e\) => set\(\{ gmc_merchant_id/.test(se) ? "ok" : "fail",
        "Genel ayarlardaki kaydedilmeyen Merchant no kutusu yerine Entegrasyonlar kartına yönlendirme");
    });
    await t.part("Canlı kontrolleri kendiliğinden", async () => {
      const r = rd("scripts/regression.mjs");
      t.add(/const LIVE = process\.argv\.includes\("--canli"\)\s*\n\s*\|\| \/\^https\?:/.test(r) && /NEXT_PUBLIC_SITE_URL/.test(r.slice(r.indexOf("const LIVE"), r.indexOf("const QUICK"))) ? "ok" : "fail",
        "Site adresi canlı alan adıysa canlı kontrolleri her deploy'da çalışır (--canli gerekmez)");
    });
  },
};
