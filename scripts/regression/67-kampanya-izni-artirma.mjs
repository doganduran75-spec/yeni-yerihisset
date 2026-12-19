// KAMPANYA İZNİ ARTIRMA (kullanıcı 2026-12-12: "kişiler eski siteden geldikleri için izin vermemiş … kampanya onaylama
// ekranlarını pazarlama yöneticisi bakış açısıyla tekrar analiz et, daha çok onay almak istiyorum" → "1-5 hepsini yap").
//  1) hoş geldin e-postası: izinsize indirimsiz davet düğmesi  2) sipariş tamam: tek tıklık kart (misafir de, 2 saat)
//  3) tek faydalı metin: kayıt / ödeme / şifre belirleme aynı belirgin kutu  4) Hesabım en üstte kart  5) Kuponlarım + sepet
// Kutu hep İŞARETSİZ, izin yalnız tıklamayla. Her izin kaynağıyla kaydedilir; analiz paketi kaynağa göre sayar (10 gün sonra bakılacak).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Kampanya izni artırma (5 ekran + kaynak kaydı)",
  async run(t) {
    await t.part("Metin + e-posta", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/welcome-legacy.ts", import.meta.url)); } catch { /* eski Node */ }
      if (m) {
        const base = { source: "woo_yerihisset", firstName: "A", hasPassword: false, link: "https://x/hesap-ac", couponExpires: new Date(), consentLink: "https://x/kampanya-izni?t=a&k=welcome_email" };
        const no = m.welcomeBodyHtml({ ...base, consent: false }), yes = m.welcomeBodyHtml({ ...base, consent: true });
        const at = m.welcomeBodyHtml({ ...base, source: "woo_attipas", consent: false });
        t.add(no.includes("k=welcome_email") && at.includes("k=welcome_email") && !yes.includes("k=welcome_email") && !/%\d+|indirim/i.test(no.split("Fırsatları ilk sen duy")[1] || "x%1") ? "ok" : "fail",
          "Hoş geldin: izinsize davet düğmesi (YeriHisset + Attipas), izinliye yok; davette indirim / tutar yazmıyor");
      } else t.add("warn", "Hoş geldin denenemedi", "Node TS yükleyemedi");
      const co = rd("src/components/consent/ConsentOffer.tsx");
      t.add(/<input type="checkbox" checked=\{checked\}/.test(co) && !/defaultChecked|useState\(true\)/.test(co) ? "ok" : "fail", "İzin kutusu işaretsiz başlar (yalnız müşterinin tıklamasıyla)");
    });
    await t.part("Ekranlar", async () => {
      t.add(/<ConsentCheckbox checked=\{marketingOk\}/.test(rd("src/app/login/page.tsx")) && /<StepConsentAsk stage="odeme" campaign=\{stepCampaign\}/.test(rd("src/app/checkout/page.tsx"))
        && /<ConsentCheckbox checked=\{consent\}/.test(rd("src/app/sifre-belirle/page.tsx")) && /src: "set_password"/.test(rd("src/app/sifre-belirle/page.tsx")) ? "ok" : "fail",
        "Kayıt / şifre belirleme: aynı faydalı izin kutusu · ödeme: adım sorusu (75b — StepConsentAsk, aynı metin)");
      const acc = rd("src/app/account/page.tsx");
      t.add(/<ConsentOffer src="account_card" className="order-first" \/>/.test(acc) && /<ConsentOffer src="coupons" compact \/>/.test(acc) ? "ok" : "fail", "Hesabım: en üstte kart + Kuponlarım'da soru");
      t.add(/<ConsentOffer src="cart" compact \/>/.test(rd("src/app/sepet/page.tsx")) ? "ok" : "fail", "Sepet: kuponu olan üyeye \"bitmeden hatırlatalım mı?\"");
      t.add(/src="order_done" orderId=\{orderId\}/.test(rd("src/app/siparis-tamam/page.tsx")) && /marketingConsent: !!prof\?\.marketing_consent/.test(rd("src/app/api/orders/summary/route.ts")) ? "ok" : "fail",
        "Sipariş tamam: izni olmayana tek tıklık kart");
    });
    await t.part("Sunucu + ölçüm", async () => {
      const api = rd("src/app/api/marketing-consent/route.ts"), lib = rd("src/lib/marketing-consent.ts");
      t.add(/body\.granted !== true/.test(api) && /ORDER_WINDOW_MS = 2 \* 3600_000/.test(api) && /setMarketingConsent\(o\.user_id, true, "order_done"\)/.test(api) ? "ok" : "fail",
        "Siparişle izin: yalnız izin verme, sipariş son 2 saatte verilmişse");
      t.add(/CLIENT_SOURCES\.has\(src\)/.test(api) && /LINK_SOURCES\.has\(src\)/.test(api) && /&k=\$\{src\}/.test(lib) && /k=|params\.get\("k"\)/.test(rd("src/app/kampanya-izni/page.tsx"))
        && /consentUrl\(uid, false, "order_email"\)/.test(rd("src/lib/notifications.ts")) ? "ok" : "fail", "Her izin hangi ekrandan geldiğiyle kaydedilir (yalnız izinli kaynak adları)");
      t.add(/Kampanya izni: şu an/.test(rd("src/lib/analysis-pack.ts")) && /marketing_consent_log/.test(rd("src/app/api/admin/analysis-pack/route.ts")) ? "ok" : "fail",
        "Analiz paketi: toplam izinli + dönemde kaynağa göre verilen / geri alınan");
    });
  },
};
