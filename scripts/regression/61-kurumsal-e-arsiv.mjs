// KURUMSAL ALICI E-ARŞİV (kullanıcı 2026-12-12, YH38953: "kurumsal fatura kesmemiz gerekiyordu, bilgiler de mevcut" —
// Paraşüt "Kargo firması / VKN eksik (e-Arşiv)"). VKN'li (10 hane) alıcıda kargo firması hiç okunmuyordu ("şirket =
// e-Fatura" varsayımı); şirket e-Fatura mükellefi değilse fatura e-Arşiv'e düşüp kargo bilgisi boş kalıyordu. Artık kargo
// firması her alıcıda okunur; şirkette eksikse fatura baştan durmaz, yalnız e-Arşiv gerekirse sebebiyle hata verir.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Kurumsal alıcı e-Arşiv: kargo firması okunur",
  async run(t) {
    await t.part("Kod", async () => {
      const src = rd("src/lib/parasut-invoice.ts");
      t.add(!/if \(!corporate\) \{\n\s*const \{ data: cs \} = await s\.from\("cargo_carriers"\)/.test(src)
        && /if \(carrierErr && !corporate\) errs\.push\(carrierErr\)/.test(src) ? "ok" : "fail",
        "Kargo firması VKN'li alıcıda da okunur (e-Fatura mükellefi olmayan şirket → e-Arşiv)");
      t.add(/if \(!x\.carrier\) await fail\(`\$\{x\.business \? "Alıcı e-Fatura kullanıcısı değil/.test(src) ? "ok" : "fail",
        "e-Arşiv'de kargo eksikse hata sebebi açık yazar");
    });
  },
};
