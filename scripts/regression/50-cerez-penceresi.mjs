// ÇEREZ PENCERESİ — TELEFON (kullanıcı 2026-12-04): köşedeki küçük kutu mağazanın yeşil süzgeç şeridiyle karışıyor, "engel" gibi
// duruyordu; arkada sayfa çalışırken soru cevapsız kalıyordu. Telefonda: hafif karartma (%85 saydam, arka plana dokunulmaz),
// kutu ve düğmeler ~2 kat; Reddet / Tercihler / Kabul aynı boyutta (KVKK). Bilgisayarda eskisi gibi sağ altta küçük kutu.
// 2026-12-06: karartma + kilit kaldırıldı (gezinti düştü) — kutu alt menünün üstünde, koyu, site gezilebilir.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Çerez penceresi (telefonda büyük, siteyi kilitlemez)",
  async run(t) {
    await t.part("Kod", async () => {
      const cb = rd("src/components/CookieBanner.tsx");
      t.add(/data-cookie-banner/.test(cb) && !/data-cookie-modal/.test(cb) && /fixed inset-x-0 bottom-\[76px\] z-\[60\] pointer-events-none/.test(cb)
        && /pointer-events-auto/.test(cb) && !/bg-black\/15/.test(cb) && !/touch-none/.test(cb) ? "ok" : "fail",
        "Telefonda pencere siteyi KİLİTLEMEZ, arkayı karartmaz (2026-12-06: kilitli pencereden sonra gezinti düştü); alt menünün üstünde, koyu kutu");
      t.add(/const big = "flex-1 basis-0 min-w-min min-h-\[88px\] md:min-h-11/.test(cb) && (cb.match(/className=\{`\$\{big\} /g) || []).length === 3 ? "ok" : "fail",
        "Telefonda düğmeler büyük (88 px), üçü aynı boyutta (reddetmek kabul kadar kolay)");
      t.add(/<div className="flex gap-2">\s*<button onClick=\{\(\) => choose\(NONE\)\}/.test(cb) && !/const big = "[^"]*(?:^|[ "])h-\[/.test(cb) ? "ok" : "fail",
        "Telefon yazısı büyütülmüşse düğme yazısı taşmaz: düğme kelimesinden dar olmaz, boyu yazıyla uzar (2026-12-24)");
      // Prensip hikâyesi (z-70) çerez sorusunun üstünde kalır
      const ps = rd("src/components/PrincipleStories.tsx");
      t.add(/fixed inset-0 z-\[70\]/.test(ps) ? "ok" : "fail", "Prensip hikâyesi çerez penceresinin üstünde (hikâye bitince soru görünür)");
    });
  },
};
