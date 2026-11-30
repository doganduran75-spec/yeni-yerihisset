// SUNUCU SAĞLIĞI › SON 24 SAAT (kullanıcı 2026-11-30: "bugün sunucuda ne yaşanmış görebiliyor muyum … farklı günlerde
// bakıp senden analiz isteyebilirim"): 15 dakikalık ölçümlerden işlemci / bellek grafiği, gün içindeki uyarılar, müşterinin
// gördüğü site hataları ve "Analiz için kopyala". Pano › Ayarlar › Sistem › Sunucu Sağlığı kartı.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Sunucu sağlığı: son 24 saat",
  async run(t) {
    await t.part("Ölçümü okuma kuralı", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/server-health.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!m) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const p = m.historyPoint({
        created_at: "2026-11-30T05:15:00Z", status: "warn",
        checks: [
          { key: "load", status: "ok", label: "İşlemci yükü", value: "%16 (0.64 / 4 çekirdek)" },
          { key: "memory", status: "ok", label: "Bellek", value: "%48 kullanımda" },
          { key: "disk", status: "ok", label: "Disk", value: "%26 dolu (72G boş)" },
          { key: "updates", status: "warn", label: "Güncellemeler", value: "1 güvenlik güncellemesi bekliyor (toplam 1)" },
        ],
      });
      const bad = m.historyPoint({ created_at: "2026-11-30T05:30:00Z", status: "x", checks: null });
      const ok = p.cpu === 16 && p.mem === 48 && p.disk === 26 && p.status === "warn" && p.issues.length === 1 && /^Güncellemeler: 1 güvenlik/.test(p.issues[0])
        && bad.cpu === null && bad.status === "ok" && bad.issues.length === 0 && m.pctOf("%200 (8.1 / 4 çekirdek)") === 200;
      t.add(ok ? "ok" : "fail", "15 dakikalık ölçümden işlemci / bellek / disk yüzdesi ve uyarılar okunuyor (bozuk kayıt kartı çökertmez)", JSON.stringify({ p, bad }));
    });

    await t.part("Ekran", async () => {
      const lib = rd("src/lib/server-health.ts");
      t.add(/export async function getServerHistory/.test(lib) && /from\("server_health_runs"\)\.select\("created_at, status, checks"\)\.gte\("created_at", since\)/.test(lib)
        && /from\("client_errors"\)/.test(lib) && /REGRESYON/.test(lib) ? "ok" : "fail",
        "Son 24 saatin ölçümleri + müşterinin gördüğü site hataları okunuyor (regresyonun ürettiği hatalar sayılmaz)");
      const api = rd("src/app/api/admin/server-health/route.ts");
      t.add(/getServerHistory\(sb\)\.catch\(\(\) => null\)/.test(api) && /\.\.\.health, history/.test(api) ? "ok" : "fail",
        "Kart verisi geçmişi de getiriyor (geçmiş okunamazsa kart yine çalışır)");
      const card = rd("src/components/admin/ServerHealthCard.tsx");
      t.add(/data-server-history/.test(card) && /<Bars points=\{h\.points\} pick=\{\(p\) => p\.cpu\} label="İşlemci"/.test(card) && /label="Bellek"/.test(card)
        && /issueSpans\(h\.points\)/.test(card) && /data-history-copy/.test(card) && /historyText\(h\)/.test(card) ? "ok" : "fail",
        "Kartta “Son 24 saat”: işlemci + bellek grafiği, uyarılar (art arda olanlar tek satır), site hataları, “Analiz için kopyala”");
    });

    await t.part("Veri", async () => {
      const n = Number(t.one("SELECT count(*) FROM public.server_health_runs WHERE created_at > now() - interval '24 hours'") || 0);
      t.add(n >= 40 ? "ok" : "warn", "Son 24 saatte sunucu ölçümü var (15 dk'da bir ≈ 96)", `${n} ölçüm`);
    });
  },
};
