"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// DEĞİŞİMDE STOK ALANI (kullanıcı 2026-12-20: "siyah bot 38 aldı ama ufak dedi, olmadı bilgisinin altında 39 no stok bilgisi
// görsem iyi olur. şuanda 2 ekranlı bir kullanımım yok … bot siyah 39 yazarak var mı yok mu bakabileyim").
// Sipariş ekranındaki değişim kutusunda: aynı ürünün bütün numaraları (aldığı işaretli, küçük/büyük dediyse önerilen öne
// çıkar, stokta olmayan soluk + üretimdeki adet), aynı modelin diğer renkleri, hızlı arama. Numaraya tıklayınca seçilir;
// "Olmadı — müşteriyle konuş" aşamasında seçilen numarayla "Değişim başlat".
import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";

type Pick = { variant_id: string; label: string; stock: number };

async function api(payload: Record<string, unknown>) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch("/api/admin/orders/case", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: JSON.stringify(payload),
  });
  return r.ok ? r.json().catch(() => null) : null;
}

function Chip({ size, stock, prod, picked, mark, onClick }: { size: string; stock: number; prod?: number; picked: boolean; mark?: "current" | "target"; onClick?: () => void }) {
  const base = "inline-flex items-center gap-1 h-7 px-2 rounded-md border text-[11px] font-bold";
  const tone = picked ? "border-olive-600 bg-olive-600 text-white"
    : mark === "current" ? "border-slate-400 border-dashed bg-slate-50 text-slate-500"
    : mark === "target" ? (stock > 0 ? "border-olive-500 bg-olive-50 text-olive-800 ring-1 ring-olive-300" : "border-amber-300 bg-amber-50 text-amber-800")
    : stock > 0 ? "border-slate-300 text-slate-700 hover:border-olive-400" : "border-slate-100 text-slate-300";
  return (
    <button type="button" disabled={!onClick} onClick={onClick} className={`${base} ${tone}`} title={mark === "current" ? "Müşterinin aldığı" : undefined}>
      {size}<span className="font-black">·{stock}</span>
      {mark === "current" && <span className="font-normal">aldığı</span>}
      {stock < 1 && !!prod && <span className="font-normal text-amber-700">üretimde {prod}</span>}
    </button>
  );
}

export default function ExchangeStockPanel({ orderId, itemId, reason, canStart, busy, onStart }: {
  orderId: string; itemId: string; reason?: string | null; canStart: boolean; busy?: boolean;
  onStart?: (variantId: string, wait: boolean, label: string) => void;
}) {
  const [opts, setOpts] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [pick, setPick] = useState<Pick | null>(null);
  const [q, setQ] = useState("");
  const [res, setRes] = useState<any[] | null>(null);
  const [searching, setSearching] = useState(false);
  const dir = reason === "small" ? "up" : reason === "big" ? "down" : "same";

  useEffect(() => {
    let off = false;
    api({ orderId, op: "options", item: itemId, dir }).then((d) => { if (!off) { setOpts(d); setLoading(false); } });
    return () => { off = true; };
  }, [orderId, itemId, dir]);

  // Hızlı arama (yazmayı bırakınca)
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) return; // kısa sorguda sonuç onChange'de temizlenir
    const h = setTimeout(async () => {
      setSearching(true);
      const d = await api({ orderId, op: "stock_search", q: t });
      setRes(d?.results || []); setSearching(false);
    }, 350);
    return () => clearTimeout(h);
  }, [q, orderId]);

  if (loading) return <div className="py-2 text-muted-foreground flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> Stok yükleniyor…</div>;
  if (!opts) return null;
  const title = opts.same?.[0]?.title || "";
  const sizeNum = (v: string) => Number(String(v || "").replace(",", ".").match(/\d+(\.\d+)?/)?.[0] ?? NaN);
  // Aynı ürün: aldığı numara da sırasına girer (seçilemez)
  const row = [...(opts.same || []).map((s: any) => ({ ...s, cur: false })), ...(opts.current ? [{ variant_id: "cur", size: opts.current, stock: -1, cur: true }] : [])]
    .sort((a: any, b: any) => sizeNum(a.size) - sizeNum(b.size));
  const choose = (variant_id: string, label: string, stock: number) => setPick(pick?.variant_id === variant_id ? null : { variant_id, label, stock });

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50/60 p-2 space-y-2" data-exchange-stock>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-slate-700">Stok</span>
        {opts.target && dir !== "same" && <span className="text-muted-foreground">öneri: {opts.target} numara</span>}
        {opts.prior > 0 && <span className="ml-auto rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 font-bold" data-prior-exchanges>Önceki değişim: {opts.prior}</span>}
      </div>
      <div className="flex flex-wrap gap-1">
        {row.map((s: any) => s.cur
          ? <Chip key="cur" size={s.size} stock={0} picked={false} mark="current" />
          : <Chip key={s.variant_id} size={s.size} stock={s.stock} prod={s.in_production} picked={pick?.variant_id === s.variant_id}
              mark={opts.suggested?.variant_id === s.variant_id ? "target" : undefined}
              onClick={() => choose(s.variant_id, `${title} (${s.size})`, s.stock)} />)}
      </div>
      {(opts.colors || []).length > 0 && (
        <div className="space-y-1">
          <p className="text-muted-foreground">Diğer renkler (stokta olanlar):</p>
          {(opts.colors as any[]).slice(0, 6).map((c) => {
            const sizes = c.target_variant_id && dir !== "same" ? c.sizes.filter((s: any) => s.variant_id === c.target_variant_id) : c.sizes;
            return (
              <div key={c.product_id} className="flex flex-wrap items-center gap-1">
                <span className="w-24 truncate font-semibold text-slate-600">{c.color}</span>
                {sizes.slice(0, 10).map((s: any) => (
                  <Chip key={s.variant_id} size={s.size} stock={s.stock} picked={pick?.variant_id === s.variant_id}
                    mark={s.variant_id === c.target_variant_id ? "target" : undefined} onClick={() => choose(s.variant_id, `${c.title} (${s.size})`, s.stock)} />
                ))}
              </div>
            );
          })}
        </div>
      )}
      <div className="relative">
        <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={q} onChange={(e) => { setQ(e.target.value); if (e.target.value.trim().length < 2) setRes(null); }} placeholder="Stokta ara: bot siyah 39" className="h-8 w-full rounded-md border bg-white pl-7 pr-2" data-stock-search />
        {searching && <Loader2 size={12} className="absolute right-2 top-1/2 -translate-y-1/2 animate-spin text-slate-400" />}
      </div>
      {res && (
        <div className="space-y-1" data-stock-results>
          {!res.length && <p className="text-muted-foreground">Eşleşen ürün yok.</p>}
          {res.map((p: any) => (
            <div key={p.id} className="flex flex-wrap items-center gap-1">
              <span className="w-full sm:w-44 truncate font-semibold text-slate-600">{p.title}</span>
              {p.sizes.slice(0, 12).map((s: any) => (
                <Chip key={s.variant_id} size={s.size} stock={s.stock} prod={s.in_production} picked={pick?.variant_id === s.variant_id}
                  onClick={() => choose(s.variant_id, `${p.title} (${s.size})`, s.stock)} />
              ))}
            </div>
          ))}
        </div>
      )}
      {pick && (
        <div className="flex flex-wrap items-center gap-2 border-t pt-2">
          <span>Seçilen: <b>{pick.label}</b> · stok {pick.stock}</span>
          {canStart && onStart && (pick.stock > 0
            ? <Button size="sm" disabled={busy} onClick={() => onStart(pick.variant_id, false, pick.label)} data-start-exchange>Değişim başlat</Button>
            : <Button size="sm" variant="outline" disabled={busy} onClick={() => onStart(pick.variant_id, true, pick.label)}>Stoğa girince gönder</Button>)}
        </div>
      )}
    </div>
  );
}
