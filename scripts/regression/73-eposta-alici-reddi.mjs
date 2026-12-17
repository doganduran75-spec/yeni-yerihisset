// E-POSTA SAĞLIĞI: alıcı adresi reddi sistem hatası değil (kullanıcı 2026-12-17: deneme siparişine uydurma adres
// yazınca panoda "E-posta: son 1 gönderim başarısız — 550 5.1.1 … User unknown" uyarısı çıktı, "ne yapmalıyım?").
// SMTP çalışıyor, sorun yazılan adreste → Pano › Sistem › E-posta uyarısı açılmaz. src/lib/mail-guard.ts
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "E-posta sağlığı: alıcı adresi reddi uyarı açmaz",
  async run(t) {
    await t.part("Kural", async () => {
      const g = rd("src/lib/mail-guard.ts");
      t.add(/recordMailResult\(isRecipientRejected\(e\)/.test(g) ? "ok" : "fail", "Gönderim hatasında alıcı reddi ayrı tutulur (sağlık kaydı başarılı sayar)");
      let b;
      try { b = await import(new URL("../../src/lib/mail-bounce.ts", import.meta.url).href); }
      catch (e) { t.add("warn", "mail-bounce.ts denenemedi", String(e?.message || e).slice(0, 160)); }
      if (b) {
        const real = "Can't send mail - all recipients were rejected: 550 5.1.1 <x@example.com>: Recipient address rejected: User unknown in virtual mailbox table";
        t.add(b.isRecipientBounceText(real) && !b.isRecipientBounceText("Connection timeout") && !b.isRecipientBounceText("535 5.7.8 Authentication failed") ? "ok" : "fail",
          "Gerçek hata metni (550 5.1.1 User unknown) tanınır; bağlantı / giriş hatası tanınmaz");
      }
      t.add(/isRecipientBounceText\(msg\)/.test(g) ? "ok" : "fail", "Pano kuralı ile sipariş ekranı aynı tanımı kullanır (mail-bounce.ts)");
      t.add(/throw e;/.test(g.slice(g.indexOf("isRecipientRejected(e)"))) ? "ok" : "fail", "Hata yine gönderene iletilir (yalnız pano uyarısı açılmaz)");
      // Kullanıcı 2026-12-17: "email teslim edilemedi belki sipariş içinde bir alanda tutulabilir"
      const o = rd("src/app/admin/orders/page.tsx");
      t.add(/from\("notification_log"\)[\s\S]{0,120}eq\("order_id", id\)[\s\S]{0,40}eq\("status", "failed"\)/.test(o) && /E-posta teslim edilemedi ✗/.test(o) ? "ok" : "fail",
        "Sipariş ekranında adresin yanında “E-posta teslim edilemedi” (sipariş e-posta kaydından)");
    });
  },
};
