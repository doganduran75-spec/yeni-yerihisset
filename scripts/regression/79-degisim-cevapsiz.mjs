// DEĞİŞİMDE CEVAPSIZ MÜŞTERİ (kullanıcı 2026-12-19: "Süren değişim işine ait kargoyu teslim ettiğimiz 9 gün olmuş fakat müşteri
// dönüş yapmamış. bu aşamada bir takip sistemimiz yok sanırım. 2.ürün teslim olduktan 3 gün sonra bu iş o gruptan çıkıp önemli
// işler grubuna taşınsın."). Alternatif teslim edildi (alt_delivered) + EXCHANGE_ANSWER_DAYS gün geçti → iş yöneticide:
// panoda "Süreçte › Süren değişim"den çıkar, "Acil › Değişim — senin adımın"a geçer. src/lib/order-next-step.ts
// 2026-12-20: süre 1 gün, otomatik "hangisi oldu?" e-postası kalktı ("ürün teslim olduktan 1 gün sonra iş olarak düşsün,
// müşteriye aynı yolla ulaşıp sonucu öğrenip bağlayalım").
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Değişim — teslimden 1 gün sonra müşteriye ulaş",
  async run(t) {
    await t.part("Kural", async () => {
      let nx;
      try { nx = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url).href); }
      catch (e) { t.add("warn", "order-next-step.ts denenemedi — Node TS yükleyemedi", String(e?.message || e).slice(0, 160)); return; }
      const D = new Date().toISOString();
      const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
      const base = { channel: "site", import_source: null, status: "delivered", payment_status: "paid", shipment_status: "delivered", invoice_status: "invoiced",
        total_amount: 1000, refunded_amount: 0, created_at: D, delivered_at: D, fit_status: "exchange" };
      const st = (updated_at) => nx.orderNextStep({ ...base, open_case: { kind: "exchange", status: "alt_delivered", updated_at } });
      const fresh = st(ago(0.2)), edge = st(ago(0.9)), late = st(ago(9));
      t.add(nx.EXCHANGE_ANSWER_DAYS === 1 ? "ok" : "fail", "Süre 1 gün", String(nx.EXCHANGE_ANSWER_DAYS));
      t.add(!fresh.needsAction && !edge.needsAction && !nx.isExchangeMyStep(fresh, true) ? "ok" : "fail", "1 gün dolmadan müşteri deniyor — iş yok (Süreçte › Süren değişim)");
      t.add(late.needsAction && nx.isExchangeMyStep(late, true) && !nx.isGeneralOrderTodo(late, true) ? "ok" : "fail", "1 günü geçince iş yöneticide — “Değişim — senin adımın” (genel sipariş işine düşmez)", late.stage);
      t.add(/müşteriye ulaş/.test(late.stage) && /9 gün/.test(late.hint || "") && late.actions.some((a) => a.key === "case_link") ? "ok" : "fail", "Aşama adı + kaç gün + “Müşteri adına seç”", late.hint?.slice(0, 80));
      const wa = nx.orderNextStep({ ...base, open_case: { kind: "exchange", status: "alt_delivered", updated_at: ago(2), contact_pref: "whatsapp" } });
      t.add(/WhatsApp ile/.test(wa.hint || "") ? "ok" : "fail", "Müşterinin seçtiği yol yazıyor (WhatsApp ile ulaş)", wa.hint?.slice(0, 60));
      const noTs = nx.orderNextStep({ ...base, open_case: { kind: "exchange", status: "alt_delivered" } });
      t.add(!noTs.needsAction ? "ok" : "fail", "Tarih yoksa iş üretmez");
    });
    await t.part("Pano", async () => {
      const p = rd("src/app/admin/page.tsx");
      t.add(/order_cases \([^)]*updated_at/.test(p) ? "ok" : "fail", "Pano talebin updated_at'ini okur (süre hesabı)");
      const e = rd("src/lib/exchange-shipping.ts");
      t.add(/const TRACKED = \[[^\]]*\]/.test(e) && !/const TRACKED = \[[^\]]*alt_delivered/.test(e) ? "ok" : "fail", "Teslimden sonra kargo takibi talebi güncellemez (süre bozulmaz)");
    });
  },
};
