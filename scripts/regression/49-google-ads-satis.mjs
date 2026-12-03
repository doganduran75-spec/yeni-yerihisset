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
  },
};
