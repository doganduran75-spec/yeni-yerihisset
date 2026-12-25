"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// Son 30 günün günlük ziyaret grafiği (kullanıcı 2026-12-25: "amaç basitçe günlük ziyaretçi sayısına erişmek").
// Sayfadaki dönem seçiminden bağımsız, her zaman 30 gün; kendi verisini çeker, alttaki ağır yüklemeyi beklemez.
import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/lib/supabase";
import { isBotSession } from "@/lib/traffic-source";
import { dailyVisits, dailyAverage, windowStart, type VisitDay, type VisitRow } from "@/lib/daily-visits";
import { BarChart3, Loader2 } from "lucide-react";

const N = 30;

// Sayfa sayfa hepsini çek; hata olursa eksik sayı göstermek yerine hata ver
async function allRows(make: (from: number, to: number) => any): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await make(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

async function loadVisits(now: number): Promise<VisitRow[]> {
  const db = supabase as any;
  const sess = await allRows((a, b) => db.from("analytics_sessions")
    .select("session_id, started_at, ip, is_bot, is_staff, user_id, event_count")
    .gte("started_at", windowStart(now, N).toISOString()).order("started_at").order("session_id").range(a, b));

  // Hız kuralı en az 8 sayfa ister → adımlar yalnız o kadar uzun ziyaretler için çekilir
  const long = sess.filter((s) => !s.is_bot && Number(s.event_count) >= 8).map((s) => s.session_id);
  const evs: Record<string, any[]> = {};
  for (let i = 0; i < long.length; i += 60) {
    const rows = await allRows((a, b) => db.from("analytics_events").select("id, session_id, event_type, created_at")
      .in("session_id", long.slice(i, i + 60)).order("id").range(a, b));
    for (const e of rows) (evs[e.session_id] ??= []).push(e);
  }

  const users = [...new Set(sess.map((s) => s.user_id).filter(Boolean))];
  const admins = new Set<string>();
  for (let i = 0; i < users.length; i += 100) {
    const { data, error } = await db.from("profiles").select("id").eq("role", "admin").in("id", users.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const p of data || []) admins.add(p.id);
  }
  return sess.map((s) => ({ at: s.started_at, bot: isBotSession(s, evs[s.session_id] || []), staff: !!s.is_staff || admins.has(s.user_id) }));
}

const noon = (day: string) => new Date(day + "T12:00:00Z");
const longDay = (day: string) => noon(day).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" });
const shortMonth = (day: string) => noon(day).toLocaleDateString("tr-TR", { month: "short", timeZone: "UTC" });

export function DailyVisitsChart({ days }: { days: VisitDay[] }) {
  const [active, setActive] = useState<VisitDay | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Dar ekranda grafik yana kayar; en yeni gün görünür başlar
  useEffect(() => { if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth; }, []);
  const max = Math.max(1, ...days.map((d) => d.count));
  const last = days.length - 1;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 text-xs text-slate-500">
        <p className="flex items-center gap-1.5 text-sm font-bold text-slate-800"><BarChart3 size={16} className="text-olive-600" /> Günlük ziyaret — son {days.length} gün</p>
        <p data-daily-readout>
          {active
            ? <>{longDay(active.day)}: <b className="text-slate-900">{active.count}</b> ziyaret</>
            : <>Bugün <b className="text-slate-900">{days[last]?.count ?? 0}</b> · Dün <b className="text-slate-900">{days[last - 1]?.count ?? 0}</b> · Günlük ortalama <b className="text-slate-900">{dailyAverage(days)}</b></>}
        </p>
      </div>
      <div ref={scroller} className="overflow-x-auto mt-1">
        <ol className="flex min-w-[780px]" onMouseLeave={() => setActive(null)} data-daily-visits>
          {days.map((d, i) => (
            <li key={d.day} aria-label={`${longDay(d.day)}: ${d.count} ziyaret`} onMouseEnter={() => setActive(d)} onClick={() => setActive(d)}
              className="flex-1 min-w-0 px-[2px] rounded hover:bg-slate-50 cursor-default text-center">
              <div className="h-[84px] flex flex-col justify-end items-center">
                <span className={`text-[11px] leading-4 tabular-nums ${i === last ? "font-black text-slate-900" : "font-semibold text-slate-600"}`}>{d.count}</span>
                <span className={`block w-full max-w-6 rounded-t ${i === last ? "bg-olive-400" : "bg-olive-600"}`} style={{ height: d.count ? Math.max(2, Math.round((d.count / max) * 66)) : 0 }} />
              </div>
              <div className="border-t border-slate-200 pt-0.5 text-[10px] leading-3 text-slate-500 whitespace-nowrap">
                {Number(d.day.slice(8))}
                <span className="block h-3">{i === last ? "bugün" : i === 0 || d.day.endsWith("-01") ? shortMonth(d.day) : ""}</span>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

export default function DailyVisits({ showBots, showStaff }: { showBots: boolean; showStaff: boolean }) {
  const [data, setData] = useState<{ rows: VisitRow[]; now: number } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    const now = Date.now();
    loadVisits(now).then((rows) => setData({ rows, now })).catch(() => setErr(true));
  }, []);
  const days = useMemo(() => (data ? dailyVisits(data.rows, data.now, N, { bots: showBots, staff: showStaff }) : null), [data, showBots, showStaff]);

  return (
    <Card className="py-3">
      <CardContent className="px-4 min-h-[134px]">
        {days ? <DailyVisitsChart days={days} />
          : err ? <p className="text-sm text-red-600">Günlük ziyaret yüklenemedi, sayfayı yenile.</p>
            : <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Günlük ziyaret yükleniyor…</p>}
      </CardContent>
    </Card>
  );
}
