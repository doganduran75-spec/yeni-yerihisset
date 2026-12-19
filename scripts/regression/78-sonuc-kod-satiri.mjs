// DEPLOY SONUCUNDA KOD (kullanıcı 2026-12-19: "bir sonraki deployun sonucunda bu senin anladığın kodu göstersin, böylece arada
// birşey kaçırmayayım"). SONUÇ satırının altında "== KOD: <kısa commit> · <başlık> ==" — Claude'un verdiği kodla karşılaştırılır.
import { readFileSync } from "node:fs";

export default {
  name: "Deploy sonucunda denenen kod",
  async run(t) {
    await t.part("Sonuç satırı", async () => {
      const r = readFileSync(new URL("../regression.mjs", import.meta.url), "utf8");
      t.add(/\["log", "-1", "--format=%h%x09%s"\]/.test(r) && /== KOD: \$\{hash\}/.test(r) && /if \(codeLine\) console\.log\(codeLine\)/.test(r) ? "ok" : "fail",
        "SONUÇ satırının altında sunucudaki commit kodu + başlığı yazılıyor");
    });
  },
};
