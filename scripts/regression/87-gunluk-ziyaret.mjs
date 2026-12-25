// GÜNLÜK ZİYARET GRAFİĞİ (kullanıcı 2026-12-25: "30 günü gösterelim … amaç basitçe günlük ziyaretçi sayısına erişmek"):
// /admin/analytics üstünde son 30 günün günlük ziyareti. "Oturum" kutusuyla aynı kural: bot + yönetici sayılmaz, gün Türkiye saatiyle.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "İstatistik: 30 günlük ziyaret grafiği",
  async run(t) {
    await t.part("Günlük sayım", async () => {
      const { dailyVisits, dailyAverage, windowStart } = await import(new URL("../../src/lib/daily-visits.ts", import.meta.url).href);
      const now = Date.parse("2026-12-25T09:00:00Z");
      const v = (at, o = {}) => ({ at, bot: false, staff: false, ...o });
      const rows = [
        v("2026-12-24T20:59:59Z"), v("2026-12-24T21:00:00Z"), // TR 23:59 → 24 Aralık, 00:00 → 25 Aralık
        v("2026-12-25T08:00:00Z", { bot: true }), v("2026-12-25T08:00:00Z", { staff: true }),
        v("2026-11-25T21:00:00Z"), v("2026-11-25T20:59:59Z"), // ilk gün (26 Kasım) içeride, öncesi dışarıda
      ];
      const d = dailyVisits(rows, now);
      const at = (day, list = d) => list.find((x) => x.day === day)?.count;
      t.add(d.length === 30 && d[0].day === "2026-11-26" && d[29].day === "2026-12-25" && windowStart(now, 30).toISOString() === "2026-11-25T21:00:00.000Z" ? "ok" : "fail",
        "30 gün, eskiden yeniye, son gün bugün");
      t.add(at("2026-12-24") === 1 && at("2026-12-25") === 1 && at("2026-11-26") === 1 && at("2026-12-10") === 0 ? "ok" : "fail",
        "Gün Türkiye saatiyle; boş gün 0; bot ve yönetici sayılmaz", JSON.stringify(d.filter((x) => x.count)));
      t.add(at("2026-12-25", dailyVisits(rows, now, 30, { bots: true, staff: true })) === 3 ? "ok" : "fail", "Botu / yöneticiyi göster açılınca grafiğe de girer");
      t.add(dailyAverage([{ day: "a", count: 10 }, { day: "b", count: 20 }, { day: "c", count: 1 }]) === 15 ? "ok" : "fail", "Ortalamaya bugün katılmaz (gün bitmedi)");
    });
    await t.part("Sayfada", async () => {
      const page = rd("src/app/admin/analytics/page.tsx"), c = rd("src/components/admin/DailyVisits.tsx");
      t.add(page.indexOf("<DailyVisits showBots={showBots} showStaff={showStaff}") > 0 && page.indexOf("<DailyVisits ") < page.indexOf("{loading ? (") ? "ok" : "fail",
        "Grafik sayfanın üstünde, dönem seçiminden ve ağır yüklemeden bağımsız");
      t.add(/isBotSession\(s, evs/.test(c) && /if \(error\) throw/.test(c) ? "ok" : "fail", "Bot kuralı ortak; veri eksik gelirse yanlış sayı yerine hata yazar");
    });
    await t.part("Veritabanı", async () => {
      if (typeof t.one !== "function") return;
      let n = null;
      try {
        n = t.one(`SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND (
          (table_name = 'analytics_sessions' AND column_name IN ('session_id','started_at','ip','is_bot','is_staff','user_id','event_count'))
          OR (table_name = 'analytics_events' AND column_name IN ('id','session_id','event_type','created_at')))`);
      } catch { return; } // yerel çalıştırma (veritabanı yok)
      t.add(Number(n) === 11 ? "ok" : "fail", "Grafiğin okuduğu kolonlar veritabanında var", String(n));
    });
  },
};
