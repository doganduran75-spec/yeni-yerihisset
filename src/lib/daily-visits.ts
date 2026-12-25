// GÜNLÜK ZİYARET SAYIMI (kullanıcı 2026-12-25): istatistik sayfasının üstündeki 30 günlük grafik.
// Sayım kuralı sayfadaki "Oturum" kutusuyla aynı: bot ve yönetici ziyareti sayılmaz (sayfadaki düğmelerle açılabilir).
// Saf fonksiyonlar (import yok; regresyon Node'da doğrudan yükler).

export type VisitRow = { at: string; bot: boolean; staff: boolean };
export type VisitDay = { day: string; count: number };

const TR_OFFSET = 3 * 3_600_000; // Türkiye saati yıl boyu UTC+3
const DAY = 86_400_000;

/** Bir anın Türkiye saatiyle günü (YYYY-AA-GG) */
export const trDay = (ms: number): string => new Date(ms + TR_OFFSET).toISOString().slice(0, 10);

/** Bugün dahil son n günün başlangıç anı (Türkiye saatiyle gece yarısı) */
export const windowStart = (now: number, n: number): Date =>
  new Date(Date.parse(trDay(now) + "T00:00:00Z") - TR_OFFSET - (n - 1) * DAY);

/** Son n gün, eskiden yeniye; ziyaret olmayan gün 0 ile yer alır, son eleman bugündür */
export function dailyVisits(rows: VisitRow[], now: number, n = 30, opt: { bots?: boolean; staff?: boolean } = {}): VisitDay[] {
  const start = windowStart(now, n).getTime();
  const days = Array.from({ length: n }, (_, i) => ({ day: trDay(start + i * DAY), count: 0 }));
  const byDay = new Map(days.map((d) => [d.day, d]));
  for (const r of rows) {
    if ((r.bot && !opt.bots) || (r.staff && !opt.staff)) continue;
    const d = byDay.get(trDay(Date.parse(r.at)));
    if (d) d.count++;
  }
  return days;
}

/** Tamamlanmış günlerin ortalaması (bugün sürdüğü için katılmaz) */
export function dailyAverage(days: VisitDay[]): number {
  const full = days.slice(0, -1);
  return full.length ? Math.round(full.reduce((a, d) => a + d.count, 0) / full.length) : 0;
}
