"use client";

// Mağaza seçimi: Yetişkin / 0–4 Yaş İlkadım (kullanıcı kararları 2026-10-18). /magaza sayfasında ve alt menüdeki
// Mağaza panelinde aynı kartlar. Son seçilen segment vurgulanır ("Devam et").
import { useEffect, useState } from "react";
import Link from "next/link";
import RotatingCover from "@/components/RotatingCover";
import { ArrowRight } from "lucide-react";
import { SEGMENTS, LAST_SEGMENT_KEY, type Segment } from "@/config/segments";
import { track } from "@/lib/track";

export default function SegmentChooser({ images = {}, source, onPick, compact = false }: {
  images?: Partial<Record<Segment, string | string[] | null>>; // dizi: panelde seçilen kapaklar (ziyarette biri)
  source: string;            // ölçüm: magaza_sayfasi | alt_menu | ana_sayfa | hikaye
  onPick?: () => void;
  compact?: boolean;         // alt menü paneli: iki kart yan yana, kare görsel
}) {
  const [last, setLast] = useState<Segment | null>(null);
  useEffect(() => {
    try { const v = localStorage.getItem(LAST_SEGMENT_KEY); if (v === "yetiskin" || v === "ilkadim") setLast(v); } catch { /* yok */ } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);

  // compact = alt menüdeki "Hangi mağaza?" paneli: iki kart yan yana, kare görsel (kullanıcı 2026-12-06: seçim görselli olsun —
  // Yetişkin'de yetişkin ayakkabısı, İlkadım'da ilkadım ayakkabısı). Görsel yoksa (yükleniyor) düz zemin.
  return (
    <div className={compact ? "grid grid-cols-2 gap-3" : "grid grid-cols-1 sm:grid-cols-2 gap-4"}>
      {(Object.keys(SEGMENTS) as Segment[]).map((seg) => {
        const S = SEGMENTS[seg];
        const imgs = ([] as (string | null | undefined)[]).concat(images[seg] ?? []);
        const isLast = last === seg;
        return (
          <Link key={seg} href={S.path} data-segment-card={seg}
            onClick={() => { try { localStorage.setItem(LAST_SEGMENT_KEY, seg); } catch { /* yok */ } track("segment_select", { segment: seg, source }); onPick?.(); }}
            className={`group relative flex flex-col overflow-hidden bg-white transition-all active:scale-[0.99] border-2 ${isLast ? "border-olive-600" : "border-slate-200 hover:border-olive-300"} ${compact ? "rounded-2xl" : "rounded-3xl"}`}>
            <div className="relative w-full bg-[#F3EFEA]" style={{ aspectRatio: compact ? "1 / 1" : "16 / 10" }}>
              <RotatingCover images={imgs} alt={S.h1} sizes={compact ? "50vw" : "(max-width: 640px) 100vw, 50vw"} className="object-cover group-hover:scale-105 transition-transform duration-700" />
              {isLast && compact && <span className="absolute top-2 left-2 rounded-full bg-olive-600 text-white text-[11px] font-bold px-2.5 py-0.5">Devam et</span>}
            </div>
            <div className={compact ? "p-3 flex-1" : "p-5"}>
              {isLast && !compact && <span className="inline-block mb-1 rounded-full bg-olive-600 text-white text-[11px] font-bold px-2.5 py-0.5">Devam et</span>}
              <p className={compact ? "text-[17px] font-black text-slate-900 tracking-tight leading-tight" : "text-xl font-black text-slate-900 tracking-tight"}>{S.label}</p>
              <p className={compact ? "text-xs text-slate-500 mt-0.5 leading-snug" : "text-sm text-slate-500 mt-0.5"}>{S.card}</p>
            </div>
            {!compact && <ArrowRight size={22} className="shrink-0 text-olive-700 absolute right-5 bottom-5" />}
          </Link>
        );
      })}
    </div>
  );
}
