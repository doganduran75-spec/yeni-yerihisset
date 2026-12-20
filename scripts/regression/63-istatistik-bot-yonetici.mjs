// İSTATİSTİKTE BOT + YÖNETİCİ AYIKLAMA (kullanıcı 2026-12-12: iş listesi c-analiz-bot-ayikla + "istatistiklerde admin'i de
// ayıklamak ne kadar doğru düşün"). Gmail'in bağlantı denetimi / görsel vekili (Google adresleri) ve Tor çıkış bloklarından
// gelen ziyaretler bot ("1 dk'da 12 sayfa" kuralı kullanıcı isteğiyle kaldırıldı: hızlı gezen insan). Yönetici ziyareti silinmez, işaretlenir (is_staff):
// istatistik varsayılan olarak ayıklar ("Yöneticiyi göster"), panel (/admin) sayfaları hiç kaydedilmez.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "İstatistik: Gmail / Tor botları + yönetici ayıklama",
  async run(t) {
    await t.part("Kural", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/traffic-source.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!m) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const ipCases = [["66.102.8.1", true], ["172.253.5.9", true], ["173.194.3.3", true], ["185.220.101.4", true], ["192.178.11.5", true], ["31.13.127.9", true], ["57.141.20.3", true], ["173.252.70.1", true], ["88.230.1.1", false], ["176.216.8.1", false], ["78.180.10.10", false], [null, false]];
      const badIp = ipCases.filter(([ip, want]) => m.isBotIp(ip) !== want).map(([ip, want]) => `${ip} → ${!want}`);
      t.add(badIp.length ? "fail" : "ok", "Gmail denetimi / Google / Meta önizleme / Tor çıkışı adresleri bot, Türk ev / mobil adresleri değil", badIp.join(" · "));
      const ev = (n, gap) => Array.from({ length: n }, (_, i) => ({ event_type: "page_view", created_at: new Date(1e12 + i * gap).toISOString() }));
      const cart = [...ev(14, 500), { event_type: "add_to_cart", created_at: new Date(1e12).toISOString() }];
      t.add(!m.isCrawlerSession(ev(14, 4000)) && !m.isCrawlerSession(ev(20, 2500)) && m.isCrawlerSession(ev(14, 500)) && !m.isCrawlerSession(cart) ? "ok" : "fail",
        "Hızlı gezen insan bot değil (1 dk'da 14–20 sayfa); yalnız insan dışı hız (sayfa başı <1,2 sn) bot; sepete ekleyen hiç bot değil");
      t.add(m.isBotSession({ ip: "66.102.1.1" }, []) && m.isBotSession({ is_bot: true }, []) && !m.isBotSession({ ip: "88.230.1.1" }, ev(5, 20000)) ? "ok" : "fail",
        "Oturum bot kuralı tek yerde (tarayıcı kimliği + adres + hızlı gezinti)");
    });
    await t.part("Kod", async () => {
      const track = rd("src/lib/track.ts"), api = rd("src/app/api/track/route.ts"), an = rd("src/app/admin/analytics/page.tsx"), pack = rd("src/app/api/admin/analysis-pack/route.ts");
      t.add(/if \(isAdminPath\(location\.pathname\)\) return;/.test(track) && /e\.path\.startsWith\("\/admin\/"\)/.test(api) ? "ok" : "fail",
        "Yönetici paneli sayfaları ziyaret olarak kaydedilmez");
      t.add(/staff: isStaff\(\) \|\| undefined/.test(track) && /markStaffIfAdmin/.test(rd("src/components/VisitTracker.tsx"))
        && /is_staff: body\?\.staff === true \|\| await isAdminUser\(supabase, userId\)/.test(api) ? "ok" : "fail",
        "Yönetici girişi olan tarayıcının ziyaretleri işaretlenir (çıkış yapınca da)");
      t.add(/showStaff \|\| !isStaffS\(s\)/.test(an) && /Yöneticiyi göster/.test(an) && /admin: !!s\.is_staff/.test(pack) ? "ok" : "fail",
        "İstatistik + analiz paketi yöneticiyi varsayılan olarak ayıklar");
      t.add(/isBotIp\(clientIp\(req\)\)/.test(api) ? "ok" : "fail", "Kayıtta bot adresi işaretlenir");
      // Sistem analizi (2026-12-12, analiz paketi 7 gün): deploy testi verisi istatistiğe karışıyordu + ürün sayfası çökmesi
      t.add(/testIds\.has\(o\.user_id\)/.test(pack) && /ilike\("email", "%@yerihisset\.test"\)/.test(pack) ? "ok" : "fail",
        "Analiz paketi deploy testinin siparişlerini saymaz (test sürerken indirilse de)");
      t.add(/\^\(10\\\.\|127/.test(rd("src/lib/bot-guard.ts")) ? "ok" : "fail", "Deploy testinin bot tuzağı denemeleri \"form bot engeli\" sayılmaz (iç ağ adresi)");
      const rc = rd("src/lib/report-crash.ts"), re = /const STALE_RE = (\/.*\/i);/.exec(rc);
      let stale = false; try { const R = eval(re[1]); stale = R.test("(0 , G.needsSizeUp) is not a function") && !R.test("x.map is not a function"); } catch { /* */ }
      t.add(stale ? "ok" : "fail", "Eski / yeni sürüm parçası karışımı (\"(0, X.y) is not a function\") sayfayı bir kez yeniler, çökme sayılmaz");
      // 2026-12-19 23:03 attipas-marine "Failed to load chunk" (dosya sunucuda vardı, müşterinin bağlantısı): sessionStorage kapalıyken
      // de bir kez yenilenir; yenilemeye rağmen inmezse ekranda "Tekrar dene" sayfayı baştan yükler, panoda ayrı adla görünür
      const er = rd("src/app/error.tsx"), ge = rd("src/app/global-error.tsx");
      t.add(/window\.name/.test(rc) && /Sayfa yüklenemedi \(bağlantı/.test(rc) && /isStale \? window\.location\.reload\(\)/.test(er) && /isStale \? window\.location\.reload\(\)/.test(ge) ? "ok" : "fail",
        "Parça inmedi: depolama kapalıyken de bir kez yenilenir, \"Tekrar dene\" sayfayı baştan yükler, panoda \"Sayfa yüklenemedi\"");
    });
  },
};
