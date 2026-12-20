// PARAŞÜT ESKİ KİMLİK YOLU KALKTI (iş listesi c-parasut-eski-temizlik; kullanıcı 2026-12-20: yeni bağlantı çalışıyor, fatura
// kesiyor). Eski api.parasut.com/oauth kod yapıştırma yolu 10 Aralık 2026'da kapandı. Bağlantı yalnız id.parasut.com
// (PKCE, "Paraşüt ile bağlan"). Eski Client ID / Secret kutuları ve kod yapıştırma kutusu panelde yok.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Paraşüt: eski kimlik yolu kaldırıldı",
  async run(t) {
    await t.part("Kod", async () => {
      const lib = rd("src/lib/parasut.ts");
      t.add(!/connectWithCode|authorizeUrl|urn:ietf:wg:oauth|\/oauth\/token|parasut_client_secret/.test(lib) ? "ok" : "fail", "Kütüphanede eski yol (kod yapıştırma / api.parasut.com/oauth) yok");
      t.add(/if \(a\.issuer !== "id"\) throw new ParasutError\(401, RECONNECT\)/.test(lib) ? "ok" : "fail", "Eski bağlantı kalmışsa yenilemeye çalışmaz, “yeniden bağlan” der");
      const route = rd("src/app/api/admin/parasut/route.ts");
      t.add(!/case "connect":/.test(route) && /case "connect_oidc":/.test(route) ? "ok" : "fail", "API'de yalnız yeni bağlanma (connect_oidc)");
      const card = rd("src/components/admin/settings/ParasutCard.tsx");
      t.add(!/Eski Client|parasut_client_id|Paraşüt’ün verdiği kod/.test(card) && /Yeni Client ID/.test(card) ? "ok" : "fail", "Panelde eski Client ID / Secret ve kod kutusu yok");
    });
  },
};
