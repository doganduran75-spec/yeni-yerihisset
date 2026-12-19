// TAKSİT VAADİ YOK (kullanıcı 2026-12-19: sepetteki "TÜM KARTLARA TAKSİT İMKANI" — "bunu şuanda kaldır"). Garanti sanal POS'ta
// taksit açık değil (txninstallmentcount boş = peşin). Taksit açılana kadar sitede taksit vaadi olmaz: sepet yazısı, ana sayfa
// güven çubuğu ("Vade Farksız 3 Taksit"), reklam bandı (varsayılan kapalı) ve mobil ürün kartındaki "3 Taksit" etiketi.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (s) => s.split("\n").filter((l) => !/^\s*(\/\/|\{\/\*|\*)/.test(l)).join("\n").replace(/\/\/.*$/gm, "");

export default {
  name: "Taksit vaadi yok (kartta taksit açık değil)",
  async run(t) {
    await t.part("Metinler", async () => {
      t.add(!/TAKSİT İMKANI/.test(code(rd("src/app/sepet/page.tsx"))) ? "ok" : "fail", "Sepet: “TÜM KARTLARA TAKSİT İMKANI” yok");
      t.add(!/>3 Taksit</.test(rd("src/components/MobileHome.tsx")) ? "ok" : "fail", "Mobil ana sayfa ürün kartında “3 Taksit” etiketi yok");
      const hc = code(rd("src/config/homeContent.ts"));
      t.add(!/Taksit|TAKSİT/i.test(hc) ? "ok" : "fail", "Ana sayfa varsayılan metinlerinde taksit vaadi yok (güven çubuğu + reklam bandı)");
      t.add(/promo: \{\s*enabled: false/.test(hc) ? "ok" : "fail", "Reklam bandı varsayılan kapalı");
    });
  },
};
