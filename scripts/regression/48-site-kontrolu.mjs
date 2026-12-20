// SİTE KONTROLÜ BULGULARI (kullanıcı 2026-12-03, dış tarama: telefonda LCP 4,5 sn + "LCP request discovery" hatası,
// www yönlendirmesinde HSTS yok, security.txt yok, COOP yok).
//  - Telefonda ilk ziyarette açılan prensip hikâyesinin ilk görseli HTML okunurken indirilmeye başlar (satır içi betik,
//    yalnız hikâyeyi görecek ziyaretçide: telefon, ilk kez, reklam / utm yok, hareketi azalt kapalı; ?hikaye=1 zorlar).
//  - Cross-Origin-Opener-Policy: same-origin-allow-popups (COEP / CORP yok: Facebook / Google / iyzico bozulur).
//  - /.well-known/security.txt; www → kök 301 yanıtına HSTS (scripts/caddy-www-hsts.sh, golive-caddy.sh şablonu).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Site kontrolü: hikâye görseli erken + güvenlik başlıkları + canonical",
  async run(t) {
    await t.part("Kod", async () => {
      const sp = rd("src/lib/story-preload.ts"), ps = rd("src/components/PrincipleStories.tsx"), pg = rd("src/app/page.tsx");
      // İlk prensip kartı görseli lazy değil (c-lcp-dogrula 2026-12-20: Lighthouse mobil LCP 5 sn, görsel ~1,9 sn geç isteniyordu)
      const pcar = rd("src/components/PrincipleCarousel.tsx");
      t.add(/loading=\{first \? "eager" : "lazy"\} fetchPriority=\{first \? "high" : undefined\}/.test(pcar) && /<CardImg it=\{it\} first=\{i === 0\} \/>/.test(pcar) ? "ok" : "fail", "Telefonda ilk prensip kartı görseli hemen ve yüksek öncelikle iner (açılış hızı)");
      t.add(/storyPreloadScript\(content\.principles\)/.test(pg) && /data-story-preload/.test(pg)
        && /STORIES_SEEN_KEY, STORY_AD_PARAMS/.test(ps) && /const SEEN_KEY = STORIES_SEEN_KEY/.test(ps)
        && /innerWidth>=768/.test(sp) && /utm_/.test(sp) && /prefers-reduced-motion/.test(sp) && /optimizedImg\(src, "100vw"\)/.test(sp)
        && /replace\(\/<\/g/.test(sp) ? "ok" : "fail",
        "Ana sayfa hikâye görselini erken indirir; koşullar hikâyeyle ortak, aynı boyut (çift indirme yok), </script> kaçışlı");
      // 2026-12-06: telefonda önce site görünüyor, sonra hikâye açılıyordu → hikâye açılana kadar site düz zeminle örtülür
      const css = rd("src/app/globals.css");
      t.add(/h\.classList\.add\(\$\{j\(STORY_WAIT_CLASS\)\}\);setTimeout\(function\(\)\{h\.classList\.remove/.test(sp) && /STORY_WAIT_CLASS = "yh-story-wait"/.test(sp)
        && /html\.yh-story-wait body::after \{[\s\S]{0,120}position: fixed;[\s\S]{0,60}z-index: 69;/.test(css) && /fixed inset-0 z-\[70\]/.test(ps)
        && /useEffect\(\(\) => \{ if \(open\) unwait\(\); \}, \[open\]\)/.test(ps) && (ps.match(/unwait\(\); return;/g) || []).length >= 4 ? "ok" : "fail",
        "Telefonda ilk ziyarette önce hikâye: site hikâye açılana kadar örtülü (hikâye açılmazsa örtü hemen / en geç 8 sn'de kalkar)");
      t.add(/Cross-Origin-Opener-Policy", value: "same-origin-allow-popups"/.test(rd("next.config.ts")) && !/Cross-Origin-Embedder-Policy/.test(rd("next.config.ts")) ? "ok" : "fail",
        "COOP same-origin-allow-popups; COEP yok");
      t.add(/htmlLimitedBots: \/\.\*\//.test(rd("next.config.ts")) ? "ok" : "fail", "Meta etiketleri (canonical / robots) akışla gövdeye değil <head>'e (Search Console kopya sayfa)", "next.config.ts htmlLimitedBots");
      const gc = rd("scripts/golive-caddy.sh"), hs = rd("scripts/caddy-www-hsts.sh");
      t.add(/www\.yerihisset\.com \{\n\theader Strict-Transport-Security/.test(gc) && /caddy validate/.test(hs) && /cp "\$CF" "\$CF\.bak-\$TS"/.test(hs) ? "ok" : "fail",
        "www yönlendirmesinde HSTS (şablon + yedekli, doğrulamalı betik)");
    });
    await t.part("Çalışan site", async () => {
      try {
        const r = await fetch(`${t.APP}/`, { redirect: "manual" });
        const html = await r.text();
        t.add(r.headers.get("cross-origin-opener-policy") === "same-origin-allow-popups" ? "ok" : "fail", "Ana sayfada COOP başlığı", r.headers.get("cross-origin-opener-policy") || "yok");
        t.add(/data-story-preload/.test(html) ? "ok" : "warn", "Ana sayfada hikâye ön-indirme betiği", "yok — hikâye panelde kapalıysa normal");
        const s = await fetch(`${t.APP}/.well-known/security.txt`);
        const tx = s.ok ? await s.text() : "";
        const exp = Date.parse((/^Expires: (.+)$/m.exec(tx) || [])[1] || "");
        t.add(s.ok && /^Contact: mailto:/m.test(tx) && exp > Date.now() + 30 * 864e5 ? "ok" : "fail", "security.txt yayında ve süresi dolmamış",
          s.ok ? (exp ? `bitiş ${new Date(exp).toISOString().slice(0, 10)} — public/.well-known/security.txt Expires'ı ileri al` : "Expires yok") : `HTTP ${s.status}`);
        // Ürün sayfası ?variant=… → canonical <head>'de ve parametresiz (Googlebot kimliğiyle)
        const slug = t.one("SELECT slug FROM products WHERE is_active AND slug IS NOT NULL ORDER BY created_at DESC LIMIT 1");
        if (slug) {
          const ph = await (await fetch(`${t.APP}/products/${slug}?variant=x`, { headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" } })).text();
          const head = ph.slice(0, ph.indexOf("</head>"));
          const canon = (/<link rel="canonical" href="([^"]+)"/.exec(head) || [])[1] || "";
          t.add(canon && !canon.includes("?") && canon.endsWith(`/products/${slug}`) ? "ok" : "fail", "Ürün sayfasında canonical <head>'de, parametresiz", canon || "head'de canonical yok");
        }
      } catch (e) { t.add("warn", "Site denenemedi", String(e?.message || e)); }
    });
  },
};
