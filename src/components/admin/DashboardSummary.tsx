"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// Dashboard üst özeti: satış (bu yıl / bu ay / geçen ay) + rollere göre kişi sayıları (toplam + son 6 hafta yeni katılan).
// Veri: /api/admin/dashboard-summary. Geniş ekranda solda Satış, altında aynı genişlikte Kişiler (kullanıcı 2026-12-23);
// sağda children (Bugünün işleri).
import { useEffect, useState, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/lib/supabase";
import { BarChart3, Users, Loader2 } from "lucide-react";

const tl = (n: number) => "₺" + Number(n || 0).toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const num = (n: number) => Number(n || 0).toLocaleString("tr-TR");

export default function DashboardSummary({ children }: { children?: ReactNode }) {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const r = await fetch("/api/admin/dashboard-summary", {
          headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
          cache: "no-store",
        });
        const j = await r.json();
        if (!r.ok || !j.ok) throw new Error(j.error || "Özet alınamadı");
        setD(j);
      } catch (e: any) { setErr(e?.message || "Özet alınamadı"); }
    })();
  }, []);

  if (err || !d) {
    return (
      <div className="grid gap-3 lg:grid-cols-2 items-start">
        <div className="text-sm py-4">
          {err
            ? <p className="text-red-600">Özet yüklenemedi: {err}</p>
            : <p className="flex items-center gap-2 text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Özet yükleniyor…</p>}
        </div>
        {children}
      </div>
    );
  }

  const cols = [
    { key: "year", label: `Bu yıl (${d.labels.year})` },
    { key: "month", label: `Bu ay (${d.labels.month})` },
    { key: "lastMonth", label: `Geçen ay (${d.labels.lastMonth})` },
  ] as const;
  // Birden fazla kanaldan satış varsa ciroyu kanala göre de göster (sıra/ad: sales_channels)
  const channels = [...new Set(cols.flatMap((c) => Object.keys(d.sales[c.key]?.byChannel ?? {})))];
  const chList: { code: string; label: string }[] = d.channels?.length ? d.channels : [
    { code: "site", label: "YeriHisset" }, { code: "trendyol", label: "Trendyol" }, { code: "hepsiburada", label: "Hepsiburada" },
  ];
  // Sıra (kullanıcı 2026-11-01): YeriHisset → Trendyol → Hepsiburada → diğerleri (Attipas…) sales_channels sırasıyla
  const FIRST = ["site", "trendyol", "hepsiburada"];
  const chOrder = [...FIRST, ...chList.map((c) => c.code).filter((k) => !FIRST.includes(k))];
  const sortCh = (ks: string[]) => [...chOrder.filter((k) => ks.includes(k)), ...ks.filter((k) => !chOrder.includes(k))];
  const ordered = sortCh(channels);
  const channelRows = channels.length > 1 || (channels.length === 1 && channels[0] !== "site")
    ? ordered.map((k) => ({
        label: `↳ ${chList.find((c) => c.code === k)?.label ?? k}`, fmt: (b: any) => tl(b.byChannel?.[k] ?? 0), sub: true,
      }))
    : [];
  // İade olan satış (ciroya dahil değil) + iadesi olan kanallar
  const retChannels = [...new Set(cols.flatMap((c) => Object.keys(d.sales[c.key]?.returnsByChannel ?? {})))];
  const retOrdered = sortCh(retChannels);
  const returnRows = cols.some((c) => Number(d.sales[c.key]?.returns || 0) > 0)
    ? [
        { label: "İade olan satış", fmt: (b: any) => tl(b.returns ?? 0) },
        ...retOrdered.map((k) => ({ label: `↳ ${chList.find((c) => c.code === k)?.label ?? k}`, fmt: (b: any) => tl(b.returnsByChannel?.[k] ?? 0), sub: true })),
      ]
    : [];
  const rows: { label: string; fmt: (b: any) => string; strong?: boolean; sub?: boolean }[] = [
    { label: "Toplam ciro", fmt: (b: any) => tl(b.revenue), strong: true },
    ...channelRows,
    ...returnRows,
    // "Sipariş" / "Satılan adet" satırları kaldırıldı (kullanıcı 2026-10-31) — veri API'de duruyor, gerekirse geri eklenir
  ];

  const weeks: { label: string; range: string }[] = d.weeks || [];

  return (
    <div className="grid gap-3 lg:grid-cols-2 items-start">
      <div className="space-y-3 min-w-0">
      {/* Satış özeti */}
      <Card className="shadow-sm border-l-4 border-l-olive-600 gap-1 py-3">
        <CardHeader className="pb-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <BarChart3 size={18} className="text-olive-600" /> Satış Özeti
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400 border-b">
                <th className="py-1 pr-3 font-bold" />
                {cols.map((c) => <th key={c.key} className="py-1 px-2 text-right font-bold whitespace-nowrap">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-b last:border-0">
                  <td className={`pr-3 whitespace-nowrap ${r.sub ? "py-0.5 pl-3 text-xs font-semibold text-slate-400" : "py-1.5 font-bold text-slate-600"}`}>{r.label}</td>
                  {cols.map((c) => (
                    <td key={c.key} className={`px-2 text-right whitespace-nowrap ${r.sub ? "py-0.5 text-xs font-semibold text-slate-500" : "py-1.5"} ${r.strong ? "font-black text-slate-900 text-base" : r.sub ? "" : "font-bold text-slate-700"}`}>
                      {r.fmt(d.sales[c.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[10px] text-slate-400 mt-1">
            Ödemesi alınmış, iptal edilmemiş siparişler · ciro kargo dahil, iadeler düşülmüş (iade olan satış ayrıca gösterilir)
          </p>
        </CardContent>
      </Card>

      {/* Rollere göre kişi: toplam + son 6 hafta yeni katılan (soldan sağa, en sağda bu hafta) */}
      <Card className="shadow-sm border-l-4 border-l-teal-600 gap-1 py-3">
        <CardHeader className="pb-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users size={18} className="text-teal-600" /> Kişiler
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm" data-people-weekly>
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400 border-b">
                <th className="py-1 pr-2 font-bold">Rol</th>
                <th className="py-1 px-2 text-right font-bold">Toplam</th>
                {weeks.map((w, i) => (
                  <th key={w.range} title={w.range} className={`py-1 px-2 text-right font-bold whitespace-nowrap ${i === weeks.length - 1 ? "text-teal-700" : ""}`}>{w.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* Her kişi tek grupta (Yönetici › Guru › Satış Ortağı › Tutkun › Meraklı › Üye › Kişi); fonksiyon yoksa eski rol sayımı */}
              {/* Satıra tıklayınca Üyeler aynı grupla açılır — sayılar birebir (kullanıcı 2026-12-01) */}
              {(d.tiers || d.roles).map((r: any) => (
                <tr key={r.slug} className="border-b last:border-0">
                  <td className="py-1 pr-2 font-bold text-slate-600 whitespace-nowrap">
                    {d.tiers ? <a href={`/admin/members?grup=${r.slug}`} data-tier-link className="hover:text-olive-700 hover:underline">{r.name}</a> : r.name}
                  </td>
                  <td className="py-1 px-2 text-right font-bold text-slate-900">{num(r.total)}</td>
                  {weeks.map((w, i) => {
                    const n = r.weeks?.[i];
                    return <td key={w.range} className={`py-1 px-2 text-right ${n ? "font-bold text-teal-700" : "text-slate-300"}`}>{n == null ? "—" : n ? `+${num(n)}` : "0"}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[10px] text-slate-400 mt-1">Haftalar Pazartesi başlar, sayılar o hafta gruba yeni katılanlar; bu hafta henüz bitmedi.</p>
          {d.tiers && <p className="text-[10px] text-slate-400">Her kişi tek grupta: en üstteki geçerli olan · Kişi = üye olmamış (stok bildirimi / kampanya), şifre belirleyip doğrulayınca Üye</p>}
        </CardContent>
      </Card>
      </div>

      {children}
    </div>
  );
}
