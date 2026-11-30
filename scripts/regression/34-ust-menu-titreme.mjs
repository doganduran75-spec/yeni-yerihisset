// ÜST MENÜ TİTREMESİ (kullanıcı 2026-11-30, masaüstü video): sayfa 20–50 px kaydırılınca üst menü 96 → 64 px kısalıyor,
// sayfa yukarı kayıyor, tarayıcı kaydırmayı geri çekiyor, menü yine uzuyordu → sürekli titreme. Artık menünün dış kabuğu
// sabit yükseklikte; kısalma yalnız içeride olur, sayfa yerinden oynamaz.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Üst menü: kaydırınca titreme yok",
  async run(t) {
    await t.part("Menü kabuğu", async () => {
      const nb = rd("src/components/Navbar.tsx");
      const shell = /<div className="sticky top-0 z-50 h-16 md:h-24 pointer-events-none" data-navbar-shell>/.test(nb);
      const inner = /"relative pointer-events-auto transition-all duration-300 border-b"/.test(nb);
      const noStickyHeader = !/"sticky top-0 z-50 transition-all duration-300 border-b"/.test(nb);
      t.add(shell && inner && noStickyHeader ? "ok" : "fail",
        "Menü kısalınca sayfa kaymaz (dış kabuk sabit yükseklik, kısalma içeride)");
    });
  },
};
