// SİPARİŞ ADIMLARINDA İZİN SORUSU (kullanıcı 2026-12-19: "sepeti onayla, sonra teslimat, sonra ödeme. bu sayfalarda tıklanan
// butonun üstünde kampanya ve çerez sorusu olsun, onayladıkları diğer sayfada gözükmesin ama onaylamama seçeneği olsun").
// src/components/consent/StepConsentAsk.tsx — KVKK: sipariş izne bağlı değil, "Hayır" eşit, aşama başına 30 günde bir.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Sipariş adımlarında çerez + kampanya sorusu",
  async run(t) {
    await t.part("Bileşen", async () => {
      const c = rd("src/components/consent/StepConsentAsk.tsx");
      t.add(/onClick=\{\(\) => cookieAnswer\(false\)\} className=\{noBtn\}>Hayır/.test(c) && /onClick=\{\(\) => campAnswer\(false\)\} className=\{noBtn\}>Hayır/.test(c) ? "ok" : "fail", "Her iki soruda da “Hayır” düğmesi (eşit boyda: flex-1, h-10)");
      t.add(/const noBtn = "h-10 flex-1/.test(c) && /const yesBtn = "h-10 flex-1/.test(c) ? "ok" : "fail", "Hayır ile İzin ver aynı boyda");
      t.add(/QUIET_MS = 30 \* 86400_000/.test(c) && /askDeclined\("cookie", stage\)/.test(c) && /askDeclined\("campaign", stage\)/.test(c) ? "ok" : "fail", "Aşamada “Hayır” denirse o aşamada 30 gün sorulmaz");
      t.add(/!cookieGranted && !askDeclined/.test(c) ? "ok" : "fail", "Çerez izni verilmişse soru görünmez");
      t.add(/Siparişini etkilemez/.test(c) && !/zorunlu|gerekli/i.test(c.match(/Küçük bir ricamız var[\s\S]{0,300}/)?.[0] || "") ? "ok" : "fail", "Metin: siparişi etkilemediği açık, “zorunlu / gerekli” yok");
      t.add(/useState\(false\)/.test(c) && !/defaultChecked|useState\(true\)/.test(c) ? "ok" : "fail", "Hiçbir izin kendiliğinden verilmez");
    });
    await t.part("Yerleşim", async () => {
      const s = rd("src/app/sepet/page.tsx");
      t.add(/<StepConsentAsk stage="cart" campaign="auto" \/>\s*<Link href="\/checkout"/.test(s) ? "ok" : "fail", "Sepet: “Teslimat bilgilerine geç”in üstünde");
      const co = rd("src/app/checkout/page.tsx");
      t.add(/<StepConsentAsk stage="teslimat" campaign=\{stepCampaign\} className="lg:hidden" \/>/.test(co) && /step === "teslimat" && <StepConsentAsk stage="teslimat"/.test(co) ? "ok" : "fail", "Teslimat: telefonda adım sonunda, bilgisayarda “Ödeme adımına geç”in üstünde");
      t.add(/<StepConsentAsk stage="odeme" campaign=\{stepCampaign\} \/>\s*<Button\s+onClick=\{handlePlaceOrder\}/.test(co) ? "ok" : "fail", "Ödeme: “Siparişi tamamla”nın hemen üstünde");
      t.add(/value: marketingOptIn \|\| marketingAlready/.test(co) && /if \(campaignIntent\(\)\) setMarketingOptIn\(true\)/.test(co) && /marketingConsent: marketingOptIn \|\| undefined/.test(co) ? "ok" : "fail", "Kampanya cevabı siparişle gider; sepette “Evet” diyen misafirin cevabı taşınır");
      t.add(/<StepConsentAsk stage="uyelik"/.test(rd("src/app/account/page.tsx")) ? "ok" : "fail", "Üyelik (Hesabım): çerez sorusu");
      const b = rd("src/components/CookieBanner.tsx");
      t.add(/window\.addEventListener\(CONSENT_EVENT, chosen\)/.test(b) ? "ok" : "fail", "Adım sorusunda seçim yapılınca çerez penceresi kapanır");
      t.add(/Google Ads satış ölçümü/.test(b) ? "ok" : "fail", "Pazarlama açıklaması Google reklam ölçümünü de söyler");
    });
  },
};
