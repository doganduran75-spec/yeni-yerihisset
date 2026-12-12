// DEĞİŞİM — AYIRMAYI GERİ AL (kullanıcı 2026-12-12: "stok sayımında 42 numara 1 adet var diye girdim, bekleyen değişime ayrıldı,
// stok otomatik 0 oldu; ama hata yapmışım, stokta yokmuş — geri nasıl alırım"). "Talebi kapat" ve başka ürün seçmek ayrılanı
// stoğa GERİ EKLER (exchange_release_item) — hatalı sayımda yanlış. Yeni "Ayırmayı geri al (stok hatalıydı)": kalem silinir,
// stok değişmez, talep yeniden "Stok bekleniyor" (gerçek stok girince yine kendiliğinden ayrılır).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Değişim: stoğa ayırmayı geri al (hatalı sayım)",
  async run(t) {
    await t.part("Sunucu + ekran", async () => {
      const r = rd("src/app/api/admin/orders/case/route.ts");
      const op = (r.split('case "unreserve": {')[1] || "").split("\n    }\n")[0];
      t.add(op && /c\.status !== "reserved"/.test(op) && /\.from\("order_items"\)\.delete\(\)/.test(op) && /\.not\("exchange_of", "is", null\)/.test(op) ? "ok" : "fail",
        "Geri al: yalnız ayrılmış değişimde, yalnız değişim kalemini siler");
      t.add(op && !/exchange_release_item|product_variants|stock_events/.test(op) ? "ok" : "fail", "Geri al stoğu geri eklemez (o adet hiç yoktu)");
      t.add(/wait: true, reserved_item_id: null/.test(op) && /status: "waiting_stock"/.test(op) ? "ok" : "fail", "Talep yeniden “Stok bekleniyor” — gerçek stok girince yine ayrılır");
      t.add(/c\.alt_shipment_id\) return/.test(op) ? "ok" : "fail", "Kargo kodu alınmışsa geri al reddedilir (önce gönderi iptali)");
      const ui = rd("src/app/admin/orders/page.tsx");
      t.add(/data-unreserve/.test(ui) && /op: "unreserve"/.test(ui) && /Ayırmayı geri al \(stok hatalıydı\)/.test(ui) ? "ok" : "fail", "Siparişte “Ayırmayı geri al (stok hatalıydı)” düğmesi (onaylı)");
    });
  },
};
