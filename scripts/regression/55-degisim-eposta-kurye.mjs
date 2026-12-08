// DEĞİŞİM "YENİ NUMARAN YOLA ÇIKTI" E-POSTASI KURYE ALINCA (kullanıcı 2026-12-08): e-posta "Alternatifi gönder"e basınca
// gidiyordu (paket daha bizdeyken, takip kodu henüz bir şey göstermiyor). Kargo entegrasyonuyla giden değişimde e-posta kurye
// paketi alınca (Kargonomi "teslim sürecinde" / Basit Kargo "kargoda") gider — normal siparişteki "kargoya verildi" gibi.
// Elle kod girilen gönderide hemen; doğrudan "teslim edildi" gelirse gitmez ("hangisi oldu?" gider).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Değişim e-postası kurye paketi alınca (yeni numaran yola çıktı)",
  async run(t) {
    await t.part("Kod", async () => {
      const route = rd("src/app/api/admin/orders/case/route.ts"), ex = rd("src/lib/exchange-shipping.ts");
      t.add(/if \(c\.alt_shipment_id && !altPickedUp\(c\.alt_kargo_api, c\.alt_kargo_status\)\) \{\s*await sb\.from\("order_cases"\)\.update\(\{ alt_mail_pending: \{ lines \} \}\)/.test(route)
        && /email: "pending"/.test(route) ? "ok" : "fail",
        "\"Alternatifi gönder\": entegrasyonla giden değişimde e-posta bekler (elle kodda hemen gider)");
      t.add(/c\.alt_mail_pending && \["alt_shipped", "alt_delivered"\]\.includes\(c\.status\) && altPickedUp\(c\.alt_kargo_api, status\)/.test(ex)
        && /\.not\("alt_mail_pending", "is", null\)/.test(ex) && /took\?\.length && !delivered/.test(ex)
        && /r\.alt_mail_pending \|\|/.test(ex) ? "ok" : "fail",
        "Kurye alınca e-posta bir kez gider (her 5 dk sorgu); doğrudan teslim edildiyse \"yola çıktı\" gitmez");
      t.add(/\[MOVING_STATUS, DELIVERED_STATUS\]/.test(ex) && /bk\.MOVING_STATUSES, "DELIVERED"/.test(ex)
        && /alt_mail_pending: null,\n/.test(route.replace(/\r\n/g, "\n")) && /status: "alt_delivered", alt_mail_pending: null/.test(route) ? "ok" : "fail",
        "Kargonomi + Basit Kargo durumları; başka numara / elle teslimde bekleyen e-posta temizlenir");
    });
    await t.part("Veritabanı", async () => {
      const ok = t.one(`SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'order_cases' AND column_name = 'alt_mail_pending'`);
      t.add(ok === "1" ? "ok" : "fail", "order_cases.alt_mail_pending var");
    });
  },
};
