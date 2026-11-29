// TELEFON (kullanıcı 2026-11-29, sipariş YH36146): kasadaki telefon kutusu 10 rakamda kesiyordu — müşteri numarayı başında 0
// ile yazınca son rakam kesildi ("0544978037"), bizim kontrol 10 hane gördüğü için geçti, kargo firması (Kargonomi) reddetti.
// Artık başta 0 / 90 / +90 atılıp 10 rakam alınır; kargo öncesi kontrol 0 ile başlayanı da yakalar; yönetici "Kargoya ver"
// penceresinde "Telefonu düzelt" ile numarayı düzeltir (açık taslak silinir, yeni teklif doğru numarayla).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Telefon: kasada son rakam kesilmez, kargoda düzeltilir",
  async run(t) {
    await t.part("Kural", async () => {
      let P = null;
      try { P = await import(new URL("../../src/lib/phone.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!P) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const n = P.normalizeTrPhone;
      const ok = n("05449780377") === "5449780377" && n("+90 (544) 978 03 77") === "5449780377" && n("905449780377") === "5449780377"
        && n("544 978 03 77") === "5449780377" && n("0212 555 44 33") === "2125554433" && n("") === ""
        && P.isTrPhone("5449780377") && P.isTrPhone("2125554433") && !P.isTrPhone("0544978037") && !P.isTrPhone("544978037") && !P.isTrPhone("");
      t.add(ok ? "ok" : "fail", "Başta 0 / 90 / +90 yazılsa da 10 rakam doğru alınır; 0 ile başlayan / eksik numara geçmez", JSON.stringify([n("05449780377"), n("+90 (544) 978 03 77")]));
      t.add(P.formatTrPhone("5321111111") === "532 111 11 11" && P.formatTrPhone("53211") === "532 11" && P.formatTrPhone("") === "" ? "ok" : "fail",
        "Numara yazarken “532 111 11 11” biçiminde görünür");
    });
    await t.part("Ekranlar", async () => {
      const co = rd("src/app/checkout/page.tsx"), ac = rd("src/app/account/page.tsx"), kf = rd("src/lib/kargonomi-flow.ts"), dl = rd("src/components/admin/KargonomiDialog.tsx"), rt = rd("src/app/api/kargonomi/ship/route.ts");
      t.add(/phone: normalizeTrPhone\(e\.target\.value\)/.test(co) && /if \(!isTrPhone\(guestAddr\.phone\)\)/.test(co) && !/phone: e\.target\.value\.replace\(\/\D\/g, ""\)\.slice\(0, 10\)/.test(co)
        && /const digits = normalizeTrPhone\(e\.target\.value\)/.test(ac) && /value=\{formatTrPhone\(guestAddr\.phone\)\}/.test(co) && />\+90<\/span>/.test(co)
        && /data-checkout-phone-hint/.test(co) ? "ok" : "fail", "Kasa + Hesabım telefon kutuları son rakamı kesmez; kasada +90 öneki, “532 111 11 11” biçimi, eksikse “N rakam kaldı”");
      t.add(/if \(!isTrPhone\(phone\)\) throw new KargonomiError\(422/.test(kf) && /export async function setOrderPhone/.test(kf) && /case "set_phone"/.test(rt)
        && /data-kargo-phone-edit/.test(dl) && /!isTrPhone\(normalizeTrPhone\(addr\.phone\)\) && phoneEdit === null/.test(dl) && /op: "set_phone"/.test(dl) ? "ok" : "fail", "Kargoya ver: hatalı telefon açık mesajla durur, “Telefonu düzelt” ile düzeltilir");
    });
    // Sepet hatırlatması gece gitmez (kullanıcı 2026-11-29): TR 10:00–20:00; geceki ertesi sabah 10:00 turunda
    await t.part("Sepet hatırlatma saati", async () => {
      let W = null;
      try { W = await import(new URL("../../src/lib/send-window.ts", import.meta.url)); } catch { /* eski Node */ }
      if (W) {
        const at = (h) => new Date(Date.UTC(2026, 10, 29, h - 3, 30)); // TR = UTC+3
        const ok = !W.inSendWindow(at(23)) && !W.inSendWindow(at(9)) && W.inSendWindow(at(10)) && W.inSendWindow(at(19)) && !W.inSendWindow(at(20)) && W.trHour(at(23)) === 23;
        t.add(ok ? "ok" : "fail", "Pazarlama e-postası yalnız Türkiye saatiyle 10:00–20:00");
      } else t.add("warn", "Kural denenemedi", "Node TS yükleyemedi");
      t.add(/if \(!inSendWindow\(\)\) return NextResponse\.json/.test(rd("src/app/api/cron/cart-abandonment/route.ts")) ? "ok" : "fail", "Sepet hatırlatma işi gece aday değerlendirmez (sabah 10:00'da)");
      let C = null;
      try { C = await import(new URL("../../src/lib/cart-reminder-html.ts", import.meta.url)); } catch { /* eski Node */ }
      if (C) {
        const h = C.cartItemsHtml([{ name: "Dodura <Bot>", size: "42", price: 3650 }, { name: "Attipas", size: null, price: 0 }]);
        t.add(/width:72%/.test(h) && /Numara: <b>42<\/b>/.test(h) && /₺3\.650/.test(h) && /&lt;Bot>/.test(h) && (h.match(/<li /g) || []).length === 2 ? "ok" : "fail",
          "Sepet e-postası ürün satırı: dar ad sütunu (2 satıra kayar), altında numara, sağda fiyat");
      } else t.add("warn", "Kural denenemedi", "Node TS yükleyemedi");
      t.add(/m\?\.size \|\| m\?\.variant/.test(rd("src/app/api/cron/cart-abandonment/route.ts")) ? "ok" : "fail", "Ürün sayfasından eklenen ürünün numarası da e-postada (meta.variant)");
    });
  },
};
