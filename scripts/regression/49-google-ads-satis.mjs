// GOOGLE ADS SATIŞ ÖLÇÜMÜ (kullanıcı 2026-12-03, yeni Arama kampanyası): Ads hesabı hangi tıklamanın satışa döndüğünü
// göremiyordu. Satın alma dönüşümü sipariş tamamlanınca gider — YALNIZ pazarlama izniyle (KVKK); Ads hedefi Google betiği
// (istatistik izni) yüklüyse eklenir; sipariş numarası transaction_id olarak gider (aynı satış iki kez sayılmaz).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Google Ads satış ölçümü",
  async run(t) {
    await t.part("Kod", async () => {
      const ids = rd("src/lib/google-ads.ts"), ga = rd("src/components/GoogleAnalytics.tsx"), mt = rd("src/components/MarketingTags.tsx"), an = rd("src/lib/analytics.ts");
      t.add(/GOOGLE_ADS_ID = "AW-\d+"/.test(ids) && /GOOGLE_ADS_PURCHASE = "AW-\d+\/[\w-]+"/.test(ids) ? "ok" : "fail", "Ads hesap ve satın alma dönüşüm kimliği tanımlı", "src/lib/google-ads.ts");
      t.add(/window\.__yhAds = function/.test(ga) && /if \(window\.__yhAdsOn \|\| !window\.__yhGAon\) return;/.test(ga)
        && /if \(m === 'granted'\) window\.__yhAds\(\);/.test(ga) ? "ok" : "fail",
        "Ads hedefi yalnız pazarlama izniyle ve Google betiği yüklüyse eklenir (açılışta)", "GoogleAnalytics.tsx");
      t.add(/if \(c\.marketing && typeof w\.__yhAds === "function"\) w\.__yhAds\(\);/.test(mt) ? "ok" : "fail",
        "İzin sonradan verilirse Ads hedefi o an eklenir; izin yoksa eklenmez", "MarketingTags.tsx");
      t.add(/__yhAdsOn && hasMarketingConsent\(\)/.test(an) && /send_to: GOOGLE_ADS_PURCHASE/.test(an) && /transaction_id: params\.orderId/.test(an) ? "ok" : "fail",
        "Satış dönüşümü: pazarlama izni şart, sipariş tutarı + numarasıyla (çift sayım yok)", "src/lib/analytics.ts trackPurchase");
    });
    // 2026-12-04: Ads istekleri (pagead2.googlesyndication.com/ccm/collect) güvenlik kuralına (CSP) takılıyordu → dönüşüm Ads'e ulaşmıyordu
    const adsHosts = ["pagead2.googlesyndication.com", "googleads.g.doubleclick.net", "www.googleadservices.com", "www.google.com"];
    const cspOk = (csp) => ["connect-src", "img-src", "script-src"].every((d) => {
      const line = (csp.split(";").find((x) => x.trim().startsWith(d)) || "");
      return adsHosts.every((h) => line.includes(`https://${h}`));
    });
    await t.part("Güvenlik kuralı (CSP)", async () => {
      const nc = rd("next.config.ts");
      t.add(/const GADS = "[^"]*pagead2\.googlesyndication\.com/.test(nc) && (nc.match(/\$\{GADS\}/g) || []).length >= 3 ? "ok" : "fail",
        "Google Ads ölçüm adresleri güvenlik kuralında izinli (script / görsel / bağlantı)", "next.config.ts GADS");
      try {
        const r = await fetch(`${t.APP}/`, { method: "HEAD" });
        const csp = r.headers.get("content-security-policy") || "";
        t.add(!csp ? "warn" : cspOk(csp) ? "ok" : "fail", "Çalışan sitede Ads istekleri engellenmiyor (CSP başlığı)", csp ? "" : "CSP başlığı yok");
      } catch (e) { t.add("warn", "CSP başlığı okunamadı", String(e?.message || e)); }
    });
  },
};
