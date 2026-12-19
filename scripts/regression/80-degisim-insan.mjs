// DEĞİŞİMDE İNSAN KATMANI + STOK ALANI (kullanıcı 2026-12-20: "müşteriye farklı bir deneyim sağlamak istiyorum ama değerini
// bilsin"; "olmadı bilgisinin altında 39 no stok bilgisi görsem iyi olur … bot siyah 39 yazarak var mı yok mu bakabileyim").
// "Oldu mu?" → Olmadı: müşteri numara seçmez, sorunu + iletişim yolunu yazar (order_cases.status 'talk', contact_pref) →
// yönetici konuşur, sipariş ekranındaki stok alanından numarayı seçip "Değişim başlat" → "konuştuğumuz gibi" e-postası.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Değişimde insan katmanı (Olmadı → konuş → Değişim başlat) + stok alanı",
  async run(t) {
    await t.part("Kural (saf fonksiyonlar)", async () => {
      let nx, sl;
      try {
        nx = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url).href);
        sl = await import(new URL("../../src/lib/stock-lookup.ts", import.meta.url).href);
      } catch (e) { t.add("warn", "Kural denenemedi — Node TS yükleyemedi", String(e?.message || e).slice(0, 160)); return; }
      const D = new Date().toISOString();
      const base = { channel: "site", import_source: null, status: "delivered", payment_status: "paid", shipment_status: "delivered", invoice_status: "invoiced",
        total_amount: 1000, refunded_amount: 0, created_at: D, delivered_at: D, fit_status: "exchange" };
      const talk = nx.orderNextStep({ ...base, open_case: { kind: "exchange", status: "talk", reason: "small", contact_pref: "whatsapp", updated_at: D } });
      t.add(talk.needsAction && nx.isExchangeMyStep(talk, true) && !nx.isGeneralOrderTodo(talk, true) ? "ok" : "fail", "“Olmadı” hemen iş: Acil › Değişim — senin adımın (genel sipariş işine düşmez)", talk.stage);
      t.add(/müşteriyle konuş/.test(talk.stage) && /Küçük geldi/.test(talk.hint || "") && /WhatsApp/.test(talk.hint || "") && /Değişim başlat/.test(talk.hint || "") ? "ok" : "fail", "Aşama: sorun + iletişim yolu + “Değişim başlat”", talk.hint?.slice(0, 90));
      t.add(nx.caseReasonLabel("narrow") === "Dar geldi" && nx.contactPrefLabel("phone") === "Telefon" ? "ok" : "fail", "Yeni sebep / iletişim adları");

      const P = [
        { id: "a", title: "Bot Siyah", sizes: [{ variant_id: "a38", size: "38", stock: 0, in_production: 2 }, { variant_id: "a39", size: "39", stock: 3, in_production: 0 }] },
        { id: "b", title: "Bot Kahve", sizes: [{ variant_id: "b39", size: "39", stock: 1, in_production: 0 }] },
        { id: "c", title: "Babet Siyah", sizes: [{ variant_id: "c39", size: "39", stock: 0, in_production: 0 }] },
        { id: "d", title: "Çocuk Botu Şeker", sizes: [{ variant_id: "d25", size: "25", stock: 4, in_production: 0 }] },
      ];
      const r1 = sl.matchStock(P, "bot siyah 39");
      t.add(r1.length === 1 && r1[0].id === "a" && r1[0].sizes.length === 1 && r1[0].sizes[0].size === "39" ? "ok" : "fail", "“bot siyah 39” → yalnız Bot Siyah, yalnız 39", JSON.stringify(r1.map((p) => [p.id, p.sizes.map((s) => s.size)])));
      const r2 = sl.matchStock(P, "39");
      t.add(r2.length === 3 && r2[r2.length - 1].id === "c" ? "ok" : "fail", "Yalnız numara → o numarası olan bütün ürünler, stoktakiler önde", r2.map((p) => p.id).join(","));
      t.add(sl.matchStock(P, "cocuk seker").length === 1 && sl.matchStock(P, "").length === 0 ? "ok" : "fail", "Türkçe harf duyarsız; boş sorgu sonuç vermez");
    });

    await t.part("Müşteri tarafı", async () => {
      const api = rd("src/app/api/after-sale/route.ts");
      t.add(/body\.action === "talk"/.test(api) && /status: "talk"/.test(api) && /contact_pref: pref/.test(api) && /sendExchangeTalkEmail\(orderId/.test(api) && /"Olmadı — müşteriyle konuş"/.test(api) ? "ok" : "fail", "“Olmadı” kaydı: talep talk + iletişim yolu, yöneticiye bildirim, müşteriye “notunu aldık”");
      t.add(/if \(!view\.admin\) return NextResponse\.json\(\{ error: "Değişim için “Olmadı”yı seç/.test(api) ? "ok" : "fail", "Numara seçerek değişim yalnız yönetici “müşteri adına” bağlantısında");
      const pg = rd("src/app/deneme-sonucu/page.tsx");
      t.add(/\["olmadi", "Olmadı"\]/.test(pg) && /data-olmadi-form/.test(pg) && /action: "talk"/.test(pg) && /mode === "degisim" && y/.test(pg) && /if \(s0 === "degisim"\) return y \? "degisim" : "olmadi"/.test(pg) ? "ok" : "fail", "Sayfa: Oldu / Olmadı / İade; eski “secim=degisim” bağlantısı Olmadı'ya açılır");
      t.add(/"exchange:talk":/.test(pg) ? "ok" : "fail", "Açık “Olmadı” talebinde müşteriye bekleme yazısı");
      const fb = rd("src/lib/after-sale.ts"), tr = rd("src/lib/trial-reminder.ts");
      t.add(/afterSaleUrl\(orderId, "olmadi"\), "Olmadı, konuşalım"/.test(fb) && /afterSaleUrl\(orderId, "olmadi"\), "Olmadı, konuşalım"/.test(tr) ? "ok" : "fail", "Teslim + hatırlatma e-postasında düğme “Olmadı, konuşalım”");
      const m = rd("supabase/migrations/20261230000001_exchange_talk.sql");
      t.add(/ADD COLUMN IF NOT EXISTS contact_pref text/.test(m) ? "ok" : "fail", "Migration: order_cases.contact_pref");
    });

    await t.part("Panel", async () => {
      const route = rd("src/app/api/admin/orders/case/route.ts");
      t.add(/case "start":/.test(route) && /c\.status !== "talk"/.test(route) && /status: wait \? "waiting_stock" : "requested"/.test(route) && /sendExchangeAgreedEmail\(orderId/.test(route) ? "ok" : "fail", "“Değişim başlat”: talk → gönderilecek / stok bekliyor + “konuştuğumuz gibi” e-postası");
      t.add(/case "stock_search":/.test(route) && /matchStock\(await loadStockProducts\(sb\), q, 8\)/.test(route) && /prior = count \|\| 0/.test(route) ? "ok" : "fail", "Hızlı stok arama + önceki değişim sayısı");
      t.add(!/sendAltDeliveredEmail/.test(route) && !/sendAltDeliveredEmail/.test(rd("src/lib/exchange-shipping.ts")) ? "ok" : "fail", "Alternatif teslimde otomatik “hangisi oldu?” e-postası yok");
      const ui = rd("src/app/admin/orders/page.tsx"), panel = rd("src/components/admin/ExchangeStockPanel.tsx");
      t.add(/<ExchangeStockPanel orderId=\{order\.id\}/.test(ui) && /\["talk", "none_fit", "alt_delivered"\]\.includes\(kase\.status\)/.test(ui) && /op: "start"/.test(ui) && /data-case-contact/.test(ui) ? "ok" : "fail", "Sipariş ekranı: stok alanı + Değişim başlat + iletişim (telefon / WhatsApp bağlantısı)");
      t.add(/mark="current"/.test(panel) && /üretimde \{prod\}/.test(panel) && /data-stock-search/.test(panel) && /data-prior-exchanges/.test(panel) && /Stoğa girince gönder/.test(panel) ? "ok" : "fail", "Stok alanı: aldığı numara, üretimde, arama, önceki değişim, stokta yoksa bekle");
      const tg = rd("src/lib/telegram.ts"), ea = rd("src/lib/email-approval.ts");
      t.add(/Olmadı — müşteriyle konuş/.test(tg) && /Ulaşım: <b>/.test(tg) ? "ok" : "fail", "Telegram: “Olmadı — müşteriyle konuş” + ulaşım");
      t.add(/exchange_talk:/.test(ea) && /exchange_agreed:/.test(ea) ? "ok" : "fail", "Yeni e-posta türleri onay ekranında adlı");
    });
  },
};
