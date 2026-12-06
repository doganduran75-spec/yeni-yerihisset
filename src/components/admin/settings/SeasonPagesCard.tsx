"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

// SEZON SAYFASI (kullanıcı 2026-12-06, MIG 20261221): reklamların gittiği /sezon adresinde hangi sezon açık, o sezonda
// hangi kategoriler var. Kışın bot + ayakkabı, yazın babet + ayakkabı… Sezon değişince yalnız buradan "Aç" denir;
// reklam adresi (/sezon) değişmez.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Sun, ExternalLink } from "lucide-react";
import type { SeasonPage } from "@/lib/season";
import { SEASON_PATH } from "@/lib/season";

type Cat = { id: string; name: string; segment: string | null; sort_order: number | null };

export default function SeasonPagesCard() {
  const [rows, setRows] = useState<SeasonPage[] | null>(null);
  const [cats, setCats] = useState<Cat[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    const [{ data: s, error }, { data: c }] = await Promise.all([
      (supabase as any).from("season_pages").select("*").order("sort_order"),
      (supabase as any).from("categories").select("id, name, segment, sort_order").order("sort_order"),
    ]);
    if (error) { setMsg("Sezon tablosu okunamadı (migration 20261221 çalıştırıldı mı?)"); setRows([]); return; }
    setRows((s || []) as SeasonPage[]);
    setCats(((c || []) as Cat[]).filter((x) => (x.segment || "yetiskin") === "yetiskin"));
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/set-state-in-effect

  const patch = (key: string, p: Partial<SeasonPage>) => setRows((r) => (r || []).map((x) => (x.key === key ? { ...x, ...p } : x)));
  const toggleCat = (row: SeasonPage, id: string) => {
    const has = row.category_ids.includes(id);
    // Sıra = sayfadaki sıra: yeni eklenen sona
    patch(row.key, { category_ids: has ? row.category_ids.filter((x) => x !== id) : [...row.category_ids, id] });
  };

  async function save(row: SeasonPage) {
    if (!row.category_ids.length) { setMsg(`${row.name}: en az bir kategori seç`); return; }
    setBusy(row.key); setMsg(null);
    const { error } = await (supabase as any).from("season_pages")
      .update({ name: row.name.trim(), title: row.title.trim(), intro: row.intro.trim(), category_ids: row.category_ids, updated_at: new Date().toISOString() })
      .eq("key", row.key);
    setBusy(null);
    setMsg(error ? `Kaydedilemedi: ${error.message}` : `${row.name} kaydedildi — sayfa en geç 5 dk içinde güncellenir`);
  }

  async function activate(row: SeasonPage) {
    if (!row.category_ids.length) { setMsg(`${row.name}: önce kategori seçip kaydet`); return; }
    setBusy(row.key); setMsg(null);
    // Aynı anda tek sezon açık (veritabanı kuralı): önce açık olan kapanır
    const off = await (supabase as any).from("season_pages").update({ is_active: false }).eq("is_active", true);
    const on = off.error ? off : await (supabase as any).from("season_pages").update({ is_active: true, updated_at: new Date().toISOString() }).eq("key", row.key);
    setBusy(null);
    if (on.error) { setMsg(`Açılamadı: ${on.error.message}`); load(); return; }
    setRows((r) => (r || []).map((x) => ({ ...x, is_active: x.key === row.key })));
    setMsg(`${row.name} açıldı — ${SEASON_PATH} en geç 5 dk içinde bu sezonu gösterir`);
  }

  return (
    <Card className="shadow-sm border-muted" data-season-card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2"><Sun size={18} className="text-olive-600" /> Sezon sayfası (reklamlar için)</CardTitle>
        <CardDescription>
          Reklamlar hep <a href={SEASON_PATH} target="_blank" rel="noreferrer" className="font-semibold text-olive-700 inline-flex items-center gap-1">yerihisset.com{SEASON_PATH} <ExternalLink size={12} /></a> adresine
          gider. Hangi sezon açıksa o sezonun kategorileri görünür (kışın bot + ayakkabı, yazın babet + ayakkabı). Sezon
          değişince yalnız buradan &quot;Aç&quot; de; reklamı değiştirmen gerekmez. Kategoriler seçtiğin sırayla dizilir.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rows === null && <Loader2 className="h-5 w-5 animate-spin text-slate-400" />}
        {msg && <p className="text-sm font-medium text-olive-700">{msg}</p>}
        {(rows || []).map((row) => (
          <div key={row.key} className={`rounded-xl border p-4 space-y-3 ${row.is_active ? "border-olive-500 bg-olive-50/40" : "bg-white"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Input value={row.name} onChange={(e) => patch(row.key, { name: e.target.value })} className="h-9 w-48 font-semibold" aria-label="Sezon adı" />
                {row.is_active && <span className="rounded-full bg-olive-600 text-white text-xs font-bold px-2.5 py-1">AÇIK</span>}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={busy === row.key} onClick={() => save(row)}>Kaydet</Button>
                {!row.is_active && <Button size="sm" disabled={busy === row.key} onClick={() => activate(row)}>Bu sezonu aç</Button>}
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Sayfa başlığı (Google&apos;da da görünür)</label>
              <Input value={row.title} onChange={(e) => patch(row.key, { title: e.target.value })} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Kısa yazı</label>
              <textarea value={row.intro} onChange={(e) => patch(row.key, { intro: e.target.value })} rows={2}
                className="w-full rounded-md border px-3 py-2 text-sm" />
            </div>
            <div className="flex flex-wrap gap-2">
              {cats.map((c) => {
                const i = row.category_ids.indexOf(c.id);
                return (
                  <button key={c.id} type="button" onClick={() => toggleCat(row, c.id)}
                    className={`rounded-full border px-3 h-8 text-sm font-semibold ${i >= 0 ? "border-olive-600 bg-olive-600 text-white" : "border-slate-200 text-slate-600"}`}>
                    {i >= 0 ? `${i + 1}. ` : ""}{c.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
