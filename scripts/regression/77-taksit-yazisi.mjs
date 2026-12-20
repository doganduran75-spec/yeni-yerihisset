// TAKSİT YAZILARI DOĞRU (kullanıcı 2026-12-19: sepetteki "TÜM KARTLARA TAKSİT İMKANI" — "bunu şuanda kaldır"; 2026-12-20 Garanti:
// taksit yetkisi aktif, yalnız Bonus özellikli kredi kartları → "3 taksit olsun ama vade farkı bana ait olsun … bonus özellikli
// kartlara vade farksız 3 taksit bilgilendirmesi yapalım. hem anasayfada hem de ödeme sayfasında. bonus kartı var ise kullanmayı
// seçsin"). Sitede taksit vaadi yalnız "Bonus" diye; "tüm kartlara" yok. Ödeme adımında Garanti'de "Bonus kartımla 3 taksit"
// seçilince bankaya txninstallmentcount=3 gider, tutar değişmez (src/lib/installments.ts).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (s) => s.split("\n").filter((l) => !/^\s*(\/\/|\{\/\*|\*)/.test(l)).join("\n").replace(/\/\/.*$/gm, "");

export default {
  name: "Taksit: yalnız Bonus kartlara vade farksız 2 / 3 taksit",
  async run(t) {
    await t.part("Kural", async () => {
      let m;
      try { m = await import(new URL("../../src/lib/installments.ts", import.meta.url).href); }
      catch (e) { t.add("warn", "installments.ts denenemedi — Node TS yükleyemedi", String(e?.message || e).slice(0, 160)); return; }
      t.add(m.BONUS_INSTALLMENTS === 3 && m.garantiInstallment(3) === "3" && m.garantiInstallment("3") === "3" ? "ok" : "fail", "3 taksit seçilince bankaya “3” gider");
      t.add(m.garantiInstallment(2) === "2" && m.garantiInstallment(6) === "" && m.garantiInstallment(undefined) === "" && m.garantiInstallment(1) === "" ? "ok" : "fail", "2 ve 3 geçer; başka sayı / boş → tek çekim (kullanıcı 2026-12-20: peşin, 2 taksit, 3 taksit)");
      t.add(m.monthlyAmount(1000, 2) === 500 ? "ok" : "fail", "2 taksitte aylık tutar", String(m.monthlyAmount(1000, 2)));
      t.add(m.monthlyAmount(1000) === 333.34 ? "ok" : "fail", "Aylık tutar yukarı yuvarlanır", String(m.monthlyAmount(1000)));
    });
    await t.part("Ödeme", async () => {
      const init = rd("src/app/api/checkout/iyzico/initialize/route.ts");
      t.add(/const inst = garantiInstallment\(body\?\.installments\)/.test(init) && /installments: inst \}\)/.test(init) && /amount: totalAmount/.test(init) ? "ok" : "fail", "Garanti formuna taksit sayısı gidiyor, tutar aynı (vade farkı bize ait)");
      const g = rd("src/lib/garanti.ts");
      t.add(/type \+ installment \+ c\.storeKey/.test(g) && /txninstallmentcount: installment/.test(g) ? "ok" : "fail", "Taksit sayısı imzada ve formda");
      const ck = rd("src/app/checkout/page.tsx");
      t.add(/data-installment-pick/.test(ck) && /cardProvider === "garanti" && instNow > 1 \? instNow : undefined/.test(ck) && /INSTALLMENT_OPTIONS\.map\(\(k\) => \[k, `Bonus kartımla \$\{k\} taksit — vade farksız`/.test(ck) && /"Peşin \(tek çekim\)"/.test(ck) ? "ok" : "fail", "Ödeme adımı: Peşin / Bonus 2 taksit / Bonus 3 taksit (yalnız Garanti)");
      t.add(/useState<number>\(1\)/.test(ck) ? "ok" : "fail", "Varsayılan peşin (müşteri Bonus taksiti kendisi seçer)");
      // Taksit reddedilince (Bonus olmayan kart) → "Aynı tutarı peşin öde" (kullanıcı 2026-12-20: "bu tecrübe hoş değil")
      t.add(/sessionStorage\.setItem\(LAST_INST_KEY/.test(ck) && /failNeden === "banka" \? Number\(sessionStorage\.getItem\(LAST_INST_KEY/.test(ck) ? "ok" : "fail", "Bankaya giderken taksit sayısı saklanıyor, yalnız banka reddinde okunuyor");
      t.add(/data-inst-retry/.test(ck) && /setInstallments\(1\); setPaymentMethod\("credit_card"\); goToOdeme\(\)/.test(ck) && /Aynı tutarı peşin öde/.test(ck) ? "ok" : "fail", "Taksit reddinde “Aynı tutarı peşin öde” düğmesi: peşin seçili ödeme adımına götürür");
    });
    await t.part("Bilgilendirme", async () => {
      const sepet = code(rd("src/app/sepet/page.tsx"));
      t.add(!/TÜM KARTLARA TAKSİT/.test(sepet) && /BONUS KARTLARA VADE FARKSIZ 3 TAKSİT/.test(sepet) ? "ok" : "fail", "Sepet: “Bonus kartlara vade farksız 3 taksit” (tüm kartlara değil)");
      const hc = code(rd("src/config/homeContent.ts"));
      t.add(/label: "Bonus'a Vade Farksız 3 Taksit"/.test(hc) && /trust: \[\s*\{ icon: "card"/.test(hc) ? "ok" : "fail", "Ana sayfa güven çipi Bonus taksit (telefonda da görünsün diye başta)");
      t.add(/promo: \{\s*enabled: true/.test(hc) && /title: "BONUS KARTLARA VADE FARKSIZ 3 TAKSİT"/.test(hc) ? "ok" : "fail", "Ana sayfa reklam bandı açık, Bonus diye yazıyor");
      t.add(!/(?<!Bonus'a |BONUS KARTLARA )Vade Farksız 3 Taksit|(?<!BONUS KARTLARA )VADE FARKSIZ 3 TAKSİT/.test(hc) ? "ok" : "fail", "Bonus demeyen taksit vaadi yok");
      t.add(!/>3 Taksit</.test(rd("src/components/MobileHome.tsx")) ? "ok" : "fail", "Mobil ürün kartında Bonus demeyen “3 Taksit” etiketi yok");
    });
  },
};
