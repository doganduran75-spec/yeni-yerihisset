// ÖDEME: GERÇEK MÜŞTERİ BOT SANILMASIN + ÇEVİRİ ÇÖKMESİ (kullanıcı 2026-12-14, panoda "Hata alan müşteriler": misafir müşteri kartla
// 4 kez "Kart ödemesi başlatılamadı: Ad / metin alanı geçersiz görünüyor"; aynı ziyarette ürün + ödeme sayfası "Failed to execute
// 'removeChild' / 'insertBefore' on 'Node'" ile çöktü). Adres artık rastgele-harf kontrolüne girmez (bitişik yazım, kısaltma, blok
// kodu olağan); ad / soyad takılırsa mesaj hangi alan olduğunu söyler. Tarayıcı çevirisi / eklentinin DOM değişikliği sayfayı çökertmez.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Ödeme: adres bot sayılmaz + çeviri çökmesi",
  async run(t) {
    await t.part("Bot kontrolü + çökme önlemi", async () => {
      for (const f of ["src/app/api/checkout/iyzico/initialize/route.ts", "src/app/api/orders/create/route.ts"]) {
        const s = rd(f);
        t.add(/named: \{ firstName: g\.firstName, lastName: g\.lastName \}/.test(s) && !/g\.addressDetail\]/.test(s) ? "ok" : "fail",
          `Misafir sipariş adresi rastgele-harf kontrolüne girmez (${f.includes("iyzico") ? "kart" : "havale"})`);
      }
      let m = null;
      try { m = await import(new URL("../../src/lib/bot-verdict.ts", import.meta.url)); } catch { /* eski Node */ }
      if (m) {
        const v = m.botVerdict({ _t: 9000 }, { named: { firstName: "Ayşe", lastName: "kJhGfDsAqW" }, gibberish: "invalid" });
        t.add(v?.reason === "gibberish:lastName" ? "ok" : "fail", "Takılan alan kaydedilir (içerik değil)", JSON.stringify(v));
        t.add(m.botVerdict({ _t: 9000 }, { named: { firstName: "Şükrü", lastName: "Öztürkoğlu" }, gibberish: "invalid" }) === null ? "ok" : "fail", "Türkçe ad / soyad geçer");
      } else t.add("warn", "bot-guard denenemedi", "Node TS yükleyemedi");
      t.add(/Soyad|FIELD_LABELS/.test(rd("src/lib/bot-guard.ts")) && /alanı geçersiz görünüyor \(rastgele harf dizisi gibi\)/.test(rd("src/lib/bot-guard.ts")) ? "ok" : "fail", "Hata mesajı hangi alan olduğunu söyler");
      const lay = rd("src/app/layout.tsx");
      t.add(/P\.removeChild=function/.test(lay) && /P\.insertBefore=function/.test(lay) ? "ok" : "fail", "Çeviri / eklenti DOM değişikliği sayfayı çökertmez (removeChild / insertBefore koruması)");
      // 2026-12-14 "i.apply is not a function" (site tamamen çöktü): koruma kapalı blokta olmalı — global değişken başka script'le çakışır
      const g = (lay.match(/__html: "(\(function\(\)\{try\{var P=window[^"]+)"/) || [])[1];
      if (g) {
        const N = class { constructor() { this.parentNode = null; } removeChild(c) { c.parentNode = null; return c; } insertBefore(n) { n.parentNode = this; return n; } };
        const win = { Node: N }; new Function("window", "Node", g)(win, N);
        Object.assign(win, { i: undefined, r: 5, rc: 1, ib: 1 }); // başka script'in global'leri
        const a = new N(), b = new N(), c = new N(); a.insertBefore(c, null);
        const ok = b.removeChild(c) === c && c.parentNode === a && a.removeChild(c) === c && a.insertBefore(new N(), null) instanceof N && !("P" in win) && !("i" in win && win.i !== undefined);
        t.add(ok ? "ok" : "fail", "DOM koruması kapalı blokta — başka script'in global değişkenleri bozamaz");
      } else t.add("fail", "DOM koruması kapalı blokta değil", "(function(){… })() bekleniyor");
    });
  },
};
