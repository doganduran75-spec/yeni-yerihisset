// SİTE SİMGESİ (kullanıcı 2026-12-01: "websitesinin ico'sunu değiştirmek istiyorum, wordpress sitemdekine erişip alabiliyor
// musun"): sekmede Next'in varsayılan siyah üçgeni görünüyordu → eski WordPress'teki yeşil yaprak-ayak logosu
// (wp-content/uploads/2022/08/favico.png, 512 px). src/app/favicon.ico (16/32/48), icon.png (192), apple-icon.png (180, beyaz zemin).
import { readFileSync, statSync } from "node:fs";

const url = (p) => new URL(`../../${p}`, import.meta.url);

export default {
  name: "Site simgesi (favicon)",
  async run(t) {
    await t.part("Dosyalar", async () => {
      const ico = readFileSync(url("src/app/favicon.ico"));
      const n = ico.readUInt16LE(4);
      const sizes = Array.from({ length: n }, (_, i) => ico.readUInt8(6 + 16 * i) || 256);
      t.add(ico.readUInt16LE(2) === 1 && [16, 32, 48].every((s) => sizes.includes(s)) && ico.length < 64000 ? "ok" : "fail",
        "favicon.ico YeriHisset logosu: 16 / 32 / 48 px (Next'in varsayılan simgesi değil)", `${sizes.join(",")} · ${ico.length} bayt`);
      const png = (p, w) => {
        const b = readFileSync(url(p));
        return b.slice(1, 4).toString() === "PNG" && b.readUInt32BE(16) === w && b.readUInt32BE(20) === w && statSync(url(p)).size < 64000;
      };
      t.add(png("src/app/icon.png", 192) && png("src/app/apple-icon.png", 180) ? "ok" : "fail",
        "icon.png 192 px + apple-icon.png 180 px (telefonda ana ekrana ekleyince)");
      const px = readFileSync(url("src/proxy.ts"), "utf8");
      t.add(/favicon\.ico\|icon\.png\|apple-icon\.png/.test(px) ? "ok" : "fail", "Simgeler bakım modunda da görünür (proxy dışında)");
    });
  },
};
