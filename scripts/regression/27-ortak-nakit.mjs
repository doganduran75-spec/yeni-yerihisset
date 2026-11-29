// SATIŞ ORTAĞI — NAKİT / HAVALE ÖDEME (kullanıcı 2026-11-29: "ödemeyi nakit ya da havale yapabilirim, bunu ödeme
// sürecinde karar verilecek şekilde planla. havale yaptım dediğimde hesap hareketlerine işler ve alacağını ona göre
// hesaplarız") + eski sitedeki ortak kodlu siparişler (mert10) ortağa bağlanır.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Satış ortağı: nakit / havale ödeme",
  async run(t) {
    await t.part("Kural: ödeme kaydı", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/affiliate-cash.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!m) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const id = "11111111-2222-3333-4444-555555555555";
      const day = new Date("2026-11-29T10:00:00Z");
      const a = m.parseCashPayment({ affiliate_id: id, amount: "1.234,56", method: "havale", paid_on: "" }, day);
      const b = m.parseCashPayment({ affiliate_id: id, amount: "314.91", method: "nakit", paid_on: "2026-11-30", note: " Ekim " }, day);
      const bad = [
        m.parseCashPayment({ affiliate_id: id, amount: "0", method: "havale" }),
        m.parseCashPayment({ affiliate_id: id, amount: "abc", method: "havale" }),
        m.parseCashPayment({ affiliate_id: id, amount: "100", method: "kart" }),
        m.parseCashPayment({ affiliate_id: "x", amount: "100", method: "havale" }),
        m.parseCashPayment({ affiliate_id: id, amount: "100", method: "havale", paid_on: "29.11.2026" }),
      ];
      const ok = a.amount === 1234.56 && a.method === "havale" && a.paidOn === "2026-11-29" && a.note === null
        && b.amount === 314.91 && b.method === "nakit" && b.paidOn === "2026-11-30" && b.note === "Ekim"
        && bad.every((x) => "error" in x) && m.payoutMethodOf("cash") === "cash" && m.payoutMethodOf("x") === "credit";
      t.add(ok ? "ok" : "fail", "“Ödeme yaptım”: tutar (1.234,56 / 314.91), havale / nakit, gün; hatalı giriş reddedilir", JSON.stringify({ a, b, bad }));
    });

    await t.part("Hakediş + ekran + aktarım", async () => {
      const r = rd("src/app/api/admin/affiliate/payout/route.ts");
      t.add(/mode === "cash_payment"/.test(r) && /affiliate_cash_ledger"\)\.insert\(\{ affiliate_id: p\.affiliateId, type: "payment", amount: -p\.amount/.test(r)
        && /if \(method === "cash"\)/.test(r) && /cash_balance: cashBal/.test(r) && /body\.methods\?\.\[g\.affiliate_id\]/.test(r) ? "ok" : "fail",
        "Hakediş: nakit / havale seçilen ortağın tutarı alacağa (kredi yüklenmez, e-posta gitmez); “Ödeme yaptım” alacaktan düşer");
      const pg = rd("src/app/admin/affiliates/page.tsx");
      t.add(/data-payout-method/.test(pg) && /data-aff-pay/.test(pg) && /data-aff-ledger/.test(pg) && /data-aff-cash-balance/.test(pg) && /methods \}\)/.test(pg) ? "ok" : "fail",
        "Panel: hakedişte ödeme şekli seçimi, ortakta alacak + “Ödeme yaptım” + hesap hareketleri");
      const w = rd("scripts/woo-import.mjs");
      t.add(/affiliate_id: affiliateFor\(o\.coupon_lines, affByCode\)/.test(w) && /\.is\("affiliate_id", null\)/.test(w) && /String\(c\?\.code \|\| ""\)\.toUpperCase\(\)/.test(w) ? "ok" : "fail",
        "Eski site aktarımı: ortağa bağlı kupon koduyla gelen sipariş ortağa bağlanır (bağlı olan değişmez)");
      const mig = rd("supabase/migrations/20261206000001_affiliate_cash_payout.sql");
      t.add(/'MERT10'/.test(mig) && /upper\(k\) = upper\(c\.code\)/.test(mig) ? "ok" : "fail", "Mert: MERT10 kuponu + eski mert10 siparişleri bağlanıyor");

      // "Satış ortağı ekle" (Elena — 2026-11-29): şifresiz üye, Kişiler bağlantısı, kupon, eski siparişler
      const cr = rd("src/app/api/admin/affiliate/create/route.ts");
      t.add(/role !== "admin"/.test(cr) && /mark_account_passwordless/.test(cr) && /linked_user_id: userId/.test(cr) && /orderHasCode\(r\.ext, p\.couponCode\)/.test(cr)
        && /<AffiliateCreateForm/.test(pg) ? "ok" : "fail", "Satış ortağı ekle: üye yoksa şifresiz açılır, Kişiler kaydı bağlanır, kupon + eski kodlu siparişler");
    });

    await t.part("Kural: satış ortağı ekleme", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/affiliate-create.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!m) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const ok1 = m.parseAffiliateCreate({ email: " Ad_Soyad@Hotmail.com ", first_name: "Elena", last_name: "Ozyurt", phone: "0 539 290 09 71", code: "Elena", coupon_code: "elena10", coupon_percent: "10", rate: "10", payout_method: "cash" });
      const ok2 = m.parseAffiliateCreate({ email: "a@b.co", first_name: "A", last_name: "B", phone: "", code: "abc", coupon_code: "", rate: "12,5", payout_method: "credit" });
      const bads = [
        { email: "x", first_name: "A", last_name: "B", code: "abc", rate: 10 },
        { email: "a@b.co", first_name: "A", last_name: "B", code: "çağ", rate: 10 },
        { email: "a@b.co", first_name: "A", last_name: "B", code: "abc", rate: 0 },
        { email: "a@b.co", first_name: "A", last_name: "B", code: "abc", rate: 10, coupon_code: "X1Y", coupon_percent: 80 },
        { email: "a@b.co", first_name: "A", last_name: "B", code: "abc", rate: 10, phone: "12345" },
      ].map((b) => m.parseAffiliateCreate(b));
      const ok = ok1.email === "ad_soyad@hotmail.com" && ok1.phone === "5392900971" && ok1.code === "elena" && ok1.couponCode === "ELENA10" && ok1.payoutMethod === "cash"
        && ok2.phone === null && ok2.couponCode === null && ok2.rate === 12.5 && ok2.payoutMethod === "credit" && bads.every((x) => "error" in x)
        && m.orderHasCode(["elena10"], "ELENA10") && !m.orderHasCode(["mert10"], "ELENA10") && !m.orderHasCode(null, "X");
      t.add(ok ? "ok" : "fail", "Satış ortağı ekle: e-posta / telefon / kod / kupon / oran denetimi; eski sipariş kodu harf farksız", JSON.stringify({ ok1, ok2, bads }));
    });
  },
};
