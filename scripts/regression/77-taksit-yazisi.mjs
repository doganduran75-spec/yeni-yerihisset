// TAKSİT YAZILARI DOĞRU (kullanıcı 2026-12-19: sepetteki "TÜM KARTLARA TAKSİT İMKANI" — "bunu şuanda kaldır"; 2026-12-20 Garanti:
// taksit yetkisi aktif, yalnız Bonus özellikli kredi kartları → "3 taksit olsun ama vade farkı bana ait olsun … bonus özellikli
// kartlara vade farksız 3 taksit bilgilendirmesi yapalım. hem anasayfada hem de ödeme sayfasında. bonus kartı var ise kullanmayı
// seçsin"). Sitede taksit vaadi yalnız "Bonus" diye; "tüm kartlara" yok. Ödeme adımında Garanti'de "Bonus kartımla 3 taksit"
// seçilince bankaya txninstallmentcount=3 gider, tutar değişmez (src/lib/installments.ts).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (s) => s.split("\n").filter((l) => !/^\s*(\/\/|\{\/\*|\*)/.test(l)).join("\n").replace(/\/\/.*$/gm, "");

export default {
  name: "Taksit: yalnız Bonus kartlara vade farksız 3 taksit",
  async run(t) {
    await t.part("Kural", async () => {
      let m;
      try { m = await import(new URL("../../src/lib/installments.ts", import.meta.url).href); }
      catch (e) { t.add("warn", "installments.ts denenemedi — Node TS yükleyemedi", String(e?.message || e).slice(0, 160)); return; }
      t.add(m.BONUS_INSTALLMENTS === 3 && m.garantiInstallment(3) === "3" && m.garantiInstallment("3") === "3" ? "ok" : "fail", "3 taksit seçilince bankaya “3” gider");
      t.add(m.garantiInstallment(6) === "" && m.garantiInstallment(undefined) === "" && m.garantiInstallment(1) === "" ? "ok" : "fail", "Başka sayı / boş → tek çekim (yalnız izin verilen sayı geçer)");
      t.add(m.monthlyAmount(1000) === 333.34 ? "ok" : "fail", "Aylık tutar yukarı yuvarlanır", String(m.monthlyAmount(1000)));
    });
    await t.part("Ödeme", async () => {
      const init = rd("src/app/api/checkout/iyzico/initialize/route.ts");
      t.add(/const inst = garantiInstallment\(body\?\.installments\)/.test(init) && /installments: inst \}\)/.test(init) && /amount: totalAmount/.test(init) ? "ok" : "fail", "Garanti formuna taksit sayısı gidiyor, tutar aynı (vade farkı bize ait)");
      const g = rd("src/lib/garanti.ts");
      t.add(/type \+ installment \+ c\.storeKey/.test(g) && /txninstallmentcount: installment/.test(g) ? "ok" : "fail", "Taksit sayısı imzada ve formda");
      const ck = rd("src/app/checkout/page.tsx");
      t.add(/data-installment-pick/.test(ck) && /cardProvider === "garanti" && installments === 3 \? 3 : undefined/.test(ck) && /Bonus kartımla \$\{BONUS_INSTALLMENTS\} taksit — vade farksız/.test(ck) ? "ok" : "fail", "Ödeme adımı: Tek çekim / Bonus kartımla 3 taksit seçimi (yalnız Garanti)");
      t.add(/useState<1 \| 3>\(1\)/.test(ck) ? "ok" : "fail", "Varsayılan tek çekim (müşteri Bonus'u kendisi seçer)");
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
