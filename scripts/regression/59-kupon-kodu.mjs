// KUPON KODU YAZILABİLİR + ORTAK BAĞLANTISI KUPONU EKLER (kullanıcı 2026-12-10: "sitede mert10 kuponunu girebileceğim bir yer
// var mı?" → C: ikisi de). Sepette "Kupon kodun var mı?" (giriş yapmış müşteri; geçen kod listeye eklenir, geçmeyenin sebebi
// kutunun altında; yanlış kod denemesi sınırı coupon-rules'ta). ?ref=KOD ile gelen müşterinin sepetine ortağın kuponu
// (kişiye özel olmayan, açık, süresi dolmamış) kendiliğinden eklenir.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Kupon kodu yazma + satış ortağı bağlantısıyla kupon",
  async run(t) {
    await t.part("Kod", async () => {
      const cart = rd("src/app/sepet/page.tsx"), click = rd("src/app/api/affiliate/click/route.ts"), cap = rd("src/components/AffiliateRefCapture.tsx"), rules = rd("src/lib/coupon-rules.ts");
      t.add(/data-coupon-code-box/.test(cart) && /Kupon kodun var mı\?/.test(cart) && /addCouponCode\(c\)/.test(cart) && /typedRes && !typedRes\.ok/.test(cart) ? "ok" : "fail",
        "Sepet: kupon kodu kutusu (geçmeyenin sebebi görünür)");
      t.add(/rateExceeded\("coupon-miss"/.test(rules) ? "ok" : "fail", "Yanlış kupon denemesi sınırlı (kod tahmini engellenir)");
      t.add(/\.eq\("affiliate_id", affiliate\.id\)\.eq\("is_active", true\)\.eq\("is_personal", false\)/.test(click)
        && /return NextResponse\.json\(\{ ok: true, coupon \}\)/.test(click) && /addCouponCode\(String\(j\.coupon\)\)/.test(cap) ? "ok" : "fail",
        "Ortak bağlantısı (?ref=): ortağın kuponu sepete kendiliğinden eklenir");
    });
    await t.part("Canlı", async () => {
      const r = await fetch(`${t.APP}/api/affiliate/click`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: "REGRESYON-YOK-KOD" }) }).catch(() => null);
      t.add(r?.status === 404 ? "ok" : "fail", "Olmayan ortak kodu: 404, kupon dönmez", r ? `HTTP ${r.status}` : "erişilemedi");
    });
  },
};
