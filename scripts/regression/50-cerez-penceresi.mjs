// ÇEREZ PENCERESİ — TELEFON (kullanıcı 2026-12-04): köşedeki küçük kutu mağazanın yeşil süzgeç şeridiyle karışıyor, "engel" gibi
// duruyordu; arkada sayfa çalışırken soru cevapsız kalıyordu. Telefonda: hafif karartma (%85 saydam, arka plana dokunulmaz),
// kutu ve düğmeler ~2 kat; Reddet / Tercihler / Kabul aynı boyutta (KVKK). Bilgisayarda eskisi gibi sağ altta küçük kutu.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Çerez penceresi (telefonda karartmalı, büyük düğmeler)",
  async run(t) {
    await t.part("Kod", async () => {
      const cb = rd("src/components/CookieBanner.tsx");
      t.add(/data-cookie-modal/.test(cb) && /fixed inset-0 z-\[60\] bg-black\/15 touch-none/.test(cb) && /md:bg-transparent md:pointer-events-none/.test(cb)
        ? "ok" : "fail", "Telefonda sayfanın üstünde hafif karartma (arka plana dokunulmaz); bilgisayarda karartma yok");
      t.add(/const big = "h-\[88px\] md:h-11/.test(cb) && (cb.match(/className=\{`\$\{big\} /g) || []).length === 3 ? "ok" : "fail",
        "Telefonda düğmeler eskisinin 2 katı (88 px), üçü aynı boyutta (reddetmek kabul kadar kolay)");
      // Prensip hikâyesi (z-70) çerez sorusunun üstünde kalır
      const ps = rd("src/components/PrincipleStories.tsx");
      t.add(/fixed inset-0 z-\[70\]/.test(ps) ? "ok" : "fail", "Prensip hikâyesi çerez penceresinin üstünde (hikâye bitince soru görünür)");
    });
  },
};
