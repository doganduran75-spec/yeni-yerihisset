// ANALİZ PAKETİ (kullanıcı 2026-12-01): "ziyaretçi artışı olduğunda sitenin nasıl reaksiyon verdiğini ve anomalileri tespit
// etmek … 3 günlük ziyaretçi verisi ve 3 günlük sistem verisini bir kerede çek". Pano › Sunucu Sağlığı › "Analiz paketi":
// ziyaret + sunucu (işlemci 15 dk / 1 dk, bellek, takas, site süreç belleği, yeniden başlama, site açılma süresi) + site
// hataları + kuyruk e-postaları + siparişler + form bot engelleri, saat saat tek düz metin. İsim / e-posta yok, IP maskeli.
// src/lib/analysis-pack.ts (saf), /api/admin/analysis-pack, scripts/server-health.sh (yeni ölçümler).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Analiz paketi (ziyaretçi + sunucu)",
  async run(t) {
    await t.part("Metin kuralı", async () => {
      let m = null, sh = null;
      try {
        m = await import(new URL("../../src/lib/analysis-pack.ts", import.meta.url));
        sh = await import(new URL("../../src/lib/server-health.ts", import.meta.url));
      } catch { /* eski Node */ }
      if (!m || !sh) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const run = (iso, mem, restarts, extra = []) => sh.historyPoint({ created_at: iso, status: "ok", checks: [
        { key: "load", status: "ok", label: "İşlemci yükü", value: "%12 (0.48 / 4 çekirdek) · 1 dk %30" },
        { key: "memory", status: "ok", label: "Bellek", value: `%${mem} kullanımda · takas 64 MB` },
        { key: "disk", status: "ok", label: "Disk", value: "%26 dolu (72G boş)" },
        { key: "app", status: "ok", label: "Site uygulaması", value: `4/4 süreç çalışıyor · 1450 MB · ${restarts} yeniden başlama` },
        { key: "site:yerihisset.com", status: "ok", label: "Site (yerihisset.com)", value: "yanıt veriyor (HTTP 200, 0.42 sn)" },
        ...extra,
      ] });
      const p = run("2026-12-01T09:00:00Z", 44, 8);
      const old = sh.historyPoint({ created_at: "2026-11-30T05:15:00Z", status: "ok", checks: [{ key: "memory", status: "ok", label: "Bellek", value: "%48 kullanımda" }] });
      t.add(p.cpu === 12 && p.cpu1 === 30 && p.mem === 44 && p.swapMb === 64 && p.appMb === 1450 && p.restarts === 8 && p.respSec === 0.42 && !p.deploying
        && old.mem === 48 && old.appMb === null && old.respSec === null ? "ok" : "fail",
        "Yeni ölçümler okunuyor: 1 dk yük, takas, site süreç belleği, yeniden başlama, site açılma süresi (eski kayıtta boş, bozulmaz)", JSON.stringify(p));

      const pts = [run("2026-12-01T09:00:00Z", 44, 8), run("2026-12-01T09:15:00Z", 30, 12), run("2026-12-01T09:30:00Z", 31, 12), run("2026-12-01T09:43:00Z", 31, 12)];
      const rs = m.detectRestarts(pts);
      t.add(rs.length === 2 && /bellek %44→%30/.test(rs[0].why) && /yeniden başlama 8→12/.test(rs[0].why) && /ara ölçüm/.test(rs[1].why) ? "ok" : "fail",
        "Dağıtım / yeniden başlama anı bulunuyor (bellek düşüşü, yeniden başlama sayısı, deploy sonrası ara ölçüm)", JSON.stringify(rs));

      const ev = (iso, type, path, meta) => ({ t: iso, type, path, meta });
      const txt = m.buildAnalysisPack({
        from: "2026-11-30T21:00:00Z", to: "2026-12-01T21:00:00Z", days: 1, points: pts,
        sessions: [
          { start: "2026-12-01T09:05:00Z", source: "Google reklam", campaign: null, device: "mobile", ip: "88.228.182.197", landing: "/", member: "üye-7a2c", admin: false, bot: false,
            events: [ev("2026-12-01T09:05:00Z", "page_view", "/"), ev("2026-12-01T09:06:00Z", "page_view", "/products/dodura-barefoot-ayakkabi-premium-deri-siyah-siyah"),
              ev("2026-12-01T09:06:10Z", "view_item", null, { name: "Dodura Barefoot Ayakkabı - Premium Deri (Siyah-Siyah)" }),
              ev("2026-12-01T09:07:00Z", "add_to_cart", null, { name: "Dodura Barefoot Ayakkabı - Premium Deri (Siyah-Siyah)", size: 42 })] },
          { start: "2026-12-01T09:10:00Z", source: "Instagram", campaign: "ig-reklam", device: "mobile", ip: null, landing: "/", member: null, admin: false, bot: false,
            events: [ev("2026-12-01T09:10:00Z", "page_view", "/")] },
          { start: "2026-12-01T09:20:00Z", source: "doğrudan", campaign: null, device: "desktop", ip: "204.8.96.147", landing: "/account", member: null, admin: false, bot: true, events: [] },
          { start: "2026-12-01T09:25:00Z", source: "doğrudan", campaign: null, device: "desktop", ip: "176.234.218.183", landing: "/admin", member: "üye-aaaa", admin: true, bot: false, events: [] },
        ],
        errors: [{ t: "2026-12-01T09:30:00Z", kind: "checkout", path: "/checkout", message: "deneme" }],
        emails: [{ t: "2026-12-01T09:12:00Z", kind: "welcome_legacy", status: "sent" }],
        orders: [{ t: "2026-12-01T09:40:00Z", number: "YH1", channel: "site", status: "pending", payment: "pending", total: 3650 }],
        botBlocks: [{ t: "2026-12-01T09:00:00Z", endpoint: "contact" }],
      });
      const day = txt.split("\n").find((l) => l.startsWith("01.12 |")) || "";
      const hour = txt.split("\n").find((l) => l.startsWith("01.12 12:00 |")) || "";
      const ok = /^01\.12 \| 2 \| 1 \| 1 \| 1 \| 0 \| 0 \| ₺0 \| 1 \| 1 \| 1 \| 1 \| 1 \| 1\/0 \|/.test(day)
        && /^01\.12 12:00 \| 2 \| 3 \| 1 \| 0 \| 1 \| 1 \| 12\/12 \(30\) \| 34\/44 \| 1450 \| 0\.42 \|.*yeniden başlama\/dağıtım 12:15/.test(hour)
        && /ü:ayakkabi-siyah-siyah/.test(txt) && /\[SEPET\]/.test(txt) && /88\.228\.182\.x/.test(txt) && !/88\.228\.182\.197/.test(txt)
        && /204\.8\.96\.x ×1/.test(txt) && !/176\.234\.218/.test(txt) && /welcome_legacy → sent 1/.test(txt) && /YH1 · site/.test(txt)
        && /Ayakkabı - Premium Deri \(Siyah-Siyah\) #42 ×1/.test(txt) && /Instagram · ig-reklam \| 1 \| 1/.test(txt);
      t.add(ok ? "ok" : "fail", "Paket: günlük özet, kaynaklar, saat saat ziyaret + sunucu yan yana (saat TR), olaylar, ilgi, oturum yolu; bot / yönetici ayrı, IP maskeli",
        ok ? "" : `${day}\n${hour}`);
    });

    await t.part("Uç + kart + sunucu betiği", async () => {
      const api = rd("src/app/api/admin/analysis-pack/route.ts");
      t.add(/me\?\.role !== "admin"/.test(api) && /Math\.min\(7, Math\.max\(1,/.test(api) && /from\("analytics_sessions"\)/.test(api) && /from\("server_health_runs"\)/.test(api)
        && /from\("email_queue"\)/.test(api) && /from\("orders"\)/.test(api) && /REGRESYON/.test(api) && /üye-\$\{String\(s\.user_id\)\.slice\(0, 4\)\}/.test(api)
        && !/first_name|email"\)|recipient_email/.test(api) ? "ok" : "fail",
        "/api/admin/analysis-pack: yalnız yönetici, 1–7 gün; isim / e-posta adresi pakete girmez");
      const card = rd("src/components/admin/ServerHealthCard.tsx");
      t.add(/data-analysis-pack/.test(card) && /useState\("3"\)/.test(card) && /data-pack-copy/.test(card) && /data-pack-download/.test(card) && /<AnalysisPack \/>/.test(card) ? "ok" : "fail",
        "Sunucu Sağlığı kartında “Analiz paketi” (varsayılan 3 gün; Kopyala / İndir .txt)");
      const s = rd("scripts/server-health.sh");
      t.add(/LOAD1PCT=/.test(s) && /· 1 dk %\$LOAD1PCT/.test(s) && /takas \$\{SWAP_MB\} MB/.test(s) && /PM_MB PM_RESTARTS/.test(s) && /yeniden başlama" ""/.test(s)
        && /%\{http_code\} %\{time_total\}/.test(s) && /HTTP \$CODE, \$SECS sn/.test(s) ? "ok" : "fail",
        "Sunucu kontrolü yeni ölçümleri yazar: 1 dk yük, takas, site süreç belleği + yeniden başlama, site açılma süresi");
    });

    await t.part("Veri", async () => {
      const v = t.one("SELECT checks::text FROM public.server_health_runs ORDER BY created_at DESC LIMIT 1") || "";
      t.add(/yeniden başlama/.test(v) && / sn\)/.test(v) ? "ok" : "warn", "Son sunucu ölçümünde yeni değerler var (deploy sonrası ilk 15 dakikada dolar)");
    });
  },
};
