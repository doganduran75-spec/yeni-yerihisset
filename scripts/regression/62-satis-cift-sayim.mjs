// SATIŞ ÇİFT SAYILMASIN (kullanıcı 2026-12-12, 7 günlük istatistik analizi → "5 düzelt"): 06.12 siparişi, sipariş sonuç
// sayfası başka sekmede / ziyarette yeniden açılınca ikinci kez "SATIN ALDI" yazıldı (panel 5 satış / ₺19.949, gerçeği 4).
// Artık: sunucu aynı sipariş numarasına ait ikinci satın almayı yazmaz; tarayıcıdaki "sayıldı" işareti sekmeye değil
// tarayıcıya yazılır (localStorage); MIG 20261227 geçmiş çift kayıtları temizler.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Satış çift sayılmaz (aynı sipariş bir kez)",
  async run(t) {
    await t.part("Kod", async () => {
      const rt = rd("src/app/api/track/route.ts");
      t.add(/\.eq\("event_type", "purchase"\)\.in\("meta->>order_id", buyIds\)/.test(rt) && /if \(seenOrders\.has\(oid\)\) return false;/.test(rt)
        ? "ok" : "fail", "Sunucu: aynı siparişin ikinci satın alma adımı yazılmaz");
      const st = rd("src/app/siparis-tamam/page.tsx"), co = rd("src/app/checkout/page.tsx");
      t.add(/already = localStorage\.getItem\(key\) === "1"/.test(st) && /localStorage\.setItem\(key, "1"\)/.test(st)
        && /localStorage\.setItem\(`yh_purchase_tracked_\$\{orderId\}`, "1"\)/.test(co) ? "ok" : "fail",
        "Tarayıcı: 'sayıldı' işareti tarayıcı genelinde (başka sekmede yeniden açılınca tekrar gönderilmez)");
    });
    await t.part("Uçtan uca", async () => {
      if (!t.SB_URL || typeof t.one !== "function") return;
      let s1 = null, s2 = null;
      try { s1 = t.one("SELECT gen_random_uuid()"); s2 = t.one("SELECT gen_random_uuid()"); } catch { return; } // yerel çalıştırma
      const oid = t.one("SELECT gen_random_uuid()");
      const UA = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36" };
      const buy = () => [{ type: "purchase", path: "/siparis-tamam", meta: { order_id: oid, value: 1 }, ts: Date.now() }];
      try {
        await t.api("/api/track", { headers: UA, body: { session_id: s1, cs: "1", landing_path: "/regresyon-test", events: buy() } });
        // Aynı sipariş: başka ziyaret + aynı gönderimde iki kez
        await t.api("/api/track", { headers: UA, body: { session_id: s2, cs: "1", landing_path: "/regresyon-test", events: [...buy(), ...buy()] } });
        const n = t.num(`SELECT count(*) FROM public.analytics_events WHERE event_type = 'purchase' AND meta->>'order_id' = ${t.lit(oid)}`);
        t.add(n === 1 ? "ok" : "fail", "Aynı sipariş iki ziyarette / iki kez gelince bir kez yazıldı", `${n} kayıt`);
      } finally {
        t.sql(`DELETE FROM public.analytics_sessions WHERE session_id IN (${t.lit(s1)}, ${t.lit(s2)})`);
      }
      const dup = t.num(`SELECT count(*) FROM (SELECT meta->>'order_id' FROM public.analytics_events WHERE event_type = 'purchase'
        AND coalesce(meta->>'order_id', '') <> '' GROUP BY 1 HAVING count(*) > 1) x`);
      t.add(dup === 0 ? "ok" : "fail", "Kayıtlarda iki kez sayılmış sipariş yok (MIG 20261227)", `${dup} sipariş`);
    });
  },
};
