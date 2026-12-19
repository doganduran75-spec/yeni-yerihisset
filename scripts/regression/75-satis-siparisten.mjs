// SATIŞ = SİPARİŞ (kullanıcı 2026-12-19, 7 günlük analiz: istatistikte 2 satış, siparişlerde 4 gerçek site satışı; çerezi
// reddedenin satın alma adımı kaydolmuyordu — "Evet, düzelt"). İstatistik sayfası + analiz paketi satış / ciroyu siparişlerden
// sayar; kaynak: ziyaret kaydı → yoksa siparişin reklam bilgisi → yoksa "kaynak bilinmiyor". src/lib/order-sales.ts
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Satış / ciro siparişlerden (çerez reddi dahil)",
  async run(t) {
    await t.part("Kural (saf fonksiyonlar)", async () => {
      let m, ts;
      try { m = await import(new URL("../../src/lib/order-sales.ts", import.meta.url).href); ts = await import(new URL("../../src/lib/traffic-source.ts", import.meta.url).href); }
      catch (e) { t.add("warn", "order-sales.ts denenemedi — Node TS yükleyemedi", String(e?.message || e).slice(0, 160)); return; }
      const base = { created_at: "2026-12-18T12:03:00Z", channel: "site", status: "processing", payment_status: "paid", total_amount: 3650 };
      const orders = [
        { ...base, id: "a" },                                                           // ziyaret kaydı var
        { ...base, id: "b", attribution: { source: { utm_source: "google-ads", utm_medium: "cpc", utm_campaign: "pmax", gclid: "1", landing: "/" } } },
        { ...base, id: "c" },                                                           // kaynak yok (çerez reddi, doğrudan)
        { ...base, id: "d", status: "cancelled" },                                      // iptal
        { ...base, id: "e", payment_status: "failed" },                                 // başarısız kart
        { ...base, id: "f", channel: "trendyol" },                                      // pazaryeri
        { ...base, id: "g", import_source: "woo" },                                     // eski siteden aktarılan
        { ...base, id: "h", total_amount: 3650, refunded_amount: 650, payment_status: "partial_refund" },
        { ...base, id: "i", user_id: "test" },                                          // test / yönetici alıcı
      ];
      const sales = m.buildSales(orders, (id) => (id === "a" ? { source: "Instagram", campaign: null } : undefined), ts.sessionSource, (o) => o.user_id === "test");
      const by = Object.fromEntries(sales.map((x) => [x.id, x]));
      t.add(sales.length === 4 && by.a && by.b && by.c && by.h ? "ok" : "fail", "Ödenmiş site siparişleri satış; iptal / başarısız / pazaryeri / aktarılan / test alıcı sayılmaz", sales.map((x) => x.id).join(","));
      t.add(by.a?.source === "Instagram" && by.a.tracked ? "ok" : "fail", "Ziyaret kaydı olan satış o ziyaretin kaynağıyla");
      t.add(by.b?.source === "Google reklam" && by.b.campaign === "pmax" && !by.b.tracked ? "ok" : "fail", "Ziyaret kaydı yoksa siparişin reklam bilgisinden (Google reklam · pmax)", `${by.b?.source} · ${by.b?.campaign}`);
      t.add(by.c?.source === m.UNKNOWN_SOURCE ? "ok" : "fail", "Hiç bilgi yoksa “kaynak bilinmiyor”");
      t.add(by.h?.total === 3000 ? "ok" : "fail", "Ciro: tutar − iade (pano kuralı)", String(by.h?.total));
    });
    await t.part("Kullanım", async () => {
      const a = rd("src/app/admin/analytics/page.tsx");
      t.add(/buildSales\(saleOrders, \(id\) => bought\.get\(id\), sessionSource/.test(a) && /purchases = sales\.length/.test(a) && !/if \(e\.event_type === "purchase"\) \{ purchases\+\+/.test(a) ? "ok" : "fail", "İstatistik sayfası: özet satış / ciro siparişlerden");
      t.add(/for \(const x of sales\)/.test(a) && /Satın alma \(siparişlerden\)/.test(a) ? "ok" : "fail", "Kaynak tablosu + Excel satışları siparişlerden");
      const r = rd("src/app/api/admin/analysis-pack/route.ts");
      t.add(/buildSales\(orders as SaleOrder\[\], \(id\) => boughtIn\.get\(id\), sessionSource/.test(r) && /sales: sales\.map/.test(r) ? "ok" : "fail", "Analiz paketi: satış listesi siparişlerden");
      const p = rd("src/lib/analysis-pack.ts");
      t.add(/const sales = d\.sales \?\?/.test(p) && /ds\.length, tl\(rev\)/.test(p) ? "ok" : "fail", "Analiz paketi günlük / kaynak / saatlik satış sütunları aynı listeden");
    });
  },
};
