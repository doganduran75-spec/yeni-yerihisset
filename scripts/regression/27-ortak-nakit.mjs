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
    });
  },
};
