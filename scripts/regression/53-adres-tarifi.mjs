// ADRES TARİFİ / KURYE NOTU (kullanıcı 2026-12-07, YH38462): müşteri tarifi açık adresin içine yazınca adres uzadı ve
// Kargonomi reddetti (422: yalnız Latin harf, rakam, izinli noktalama — adreste "**" vardı). Artık:
//  * ödeme sayfasında ve adres formunda ayrı "Adres tarifi / kuryeye not" alanı → siparişte shipping_address.note
//  * not kargo firmasına gitmez; etikette altta büyük basılır (Etiket yazdır kutusuna kendiliğinden dolar)
//  * kargoya giden ad / adres temizlenir (yıldız, iki nokta, emoji, Kiril… atılır)
//  * sipariş detayında "Adresi düzelt" (firma seçilmeden; açık taslak silinir)
import { readFileSync } from "node:fs";
import vm from "node:vm";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Adres tarifi ayrı alan + kargoya temiz adres + Adresi düzelt",
  async run(t) {
    await t.part("Kod", async () => {
      const lib = rd("src/lib/address-note.ts");
      // cargoSafeText'i TypeScript tipleri olmadan çalıştır (fonksiyon gövdesi saf JS)
      const m = lib.match(/export function cargoSafeText\(v: unknown\): string \{([\s\S]*?)\n\}/);
      let out = "";
      try {
        out = m ? vm.runInNewContext(`(function (v) {${m[1]}\n})(input)`, { input: "Çiçekli Mah. Deneme Sok. No:5 Daire 2, kapı kodu : **0000 😀 Привет" }) : "";
      } catch (e) { out = `HATA ${e?.message || e}`; }
      t.add(out && !/[*:😀П]/u.test(out) && /Çiçekli Mah\. Deneme Sok\. No 5 Daire 2, kapı kodu 0000/.test(out) ? "ok" : "fail",
        "Kargoya giden adres temizlenir (yıldız, iki nokta, emoji, Kiril atılır; Türkçe harf kalır)", out.slice(0, 120));
      const flow = rd("src/lib/kargonomi-flow.ts");
      t.add(/const address = cargoSafeText\(addr\.address\)/.test(flow) && /const name = cargoSafeText\(/.test(flow) ? "ok" : "fail",
        "Kargonomi + Basit Kargo alıcısı (recipient) temizlenmiş ad / adresle gider");
      t.add(/note: cleanAddressNote\(a\?\.delivery_note\)|const note = cleanAddressNote\(a\?\.delivery_note\)/.test(lib)
        && ["src/app/api/orders/create/route.ts", "src/app/api/checkout/iyzico/initialize/route.ts", "src/app/api/admin/orders/create/route.ts"].every((p) => /JSON\.stringify\(shippingSnapshot\(address\)\)/.test(rd(p)))
        && /delivery_note: cleanAddressNote\(g\.addressNote\)/.test(rd("src/lib/guest-checkout.ts")) ? "ok" : "fail",
        "Siparişe adres tarifi geçer (havale, kart, panelden sipariş, misafir)");
      t.add(/data-checkout-address-note/.test(rd("src/app/checkout/page.tsx")) && /addressNote: guestAddr\.addressNote/.test(rd("src/app/checkout/page.tsx"))
        && /data-address-note/.test(rd("src/app/account/page.tsx")) && /delivery_note: cleanAddressNote\(addressForm\.delivery_note\)/.test(rd("src/app/account/page.tsx")) ? "ok" : "fail",
        "Ödeme sayfasında ve Adreslerim formunda ayrı \"Adres tarifi / kuryeye not\" alanı");
      t.add(/note: String\(a\.note \|\| ""\)\.trim\(\) \|\| undefined/.test(rd("src/app/api/admin/orders/labels/route.ts"))
        && /orderAddressNote\(order\.shipping_address\)/.test(rd("src/components/admin/ShippingLabelBox.tsx"))
        && /l\.id in notes \?/.test(rd("src/lib/shipping-label.ts"))
        && /\.pack \{ flex: 1 0 auto;/.test(rd("src/lib/shipping-label.ts")) && /\.note\.long \{ font-size: 1\.4em; \}/.test(rd("src/lib/shipping-label.ts")) ? "ok" : "fail",
        "Etikette adres tarifi altta büyük, paket içeriğinin üstüne binmez (uzun tarif küçülür; tek etikette kutuya dolar, toplu etikette siparişten)");
      t.add(/case "set_address": return NextResponse\.json\(await setOrderAddress\(/.test(rd("src/app/api/kargonomi/ship/route.ts"))
        && /Kargo firması seçildi — adres artık buradan değişmez/.test(flow)
        && /<OrderAddressBox/.test(rd("src/app/admin/orders/page.tsx")) && /op: "set_address"/.test(rd("src/components/admin/OrderAddressBox.tsx")) ? "ok" : "fail",
        "Sipariş detayında \"Adresi düzelt\" (firma seçildiyse kapalı)");
    });
    await t.part("Veritabanı", async () => {
      const ok = t.one(`SELECT has_column_privilege('authenticated', 'public.user_addresses', 'delivery_note', 'INSERT')
        AND has_column_privilege('authenticated', 'public.user_addresses', 'delivery_note', 'UPDATE')
        AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_addresses_delivery_note_len')`);
      t.add(ok === "t" ? "ok" : "fail", "Adres tarifi alanı var (üye yazar, en çok 200 karakter)");
    });
  },
};
