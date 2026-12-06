"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

// REKLAM LİNKLERİ (kullanıcı kararları 2026-10-18): reklam doğrudan doğru mağazaya gitsin — araya hikâye /
// seçim ekranı girmez (ana sayfa hikâyesi gclid / fbclid / utm_… görünce açılmaz). Kampanya adı yazılır,
// kanal seçilir, hazır adres kopyalanır.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { brandSegments } from "@/lib/store-alias";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Copy, Check, Link2 } from "lucide-react";
import { SEGMENTS, type Segment } from "@/config/segments";
import { SEASON_PATH } from "@/lib/season";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
const CHANNELS = {
  meta: { label: "Meta (Instagram / Facebook)", q: "utm_source=meta&utm_medium=paid_social" },
  google: { label: "Google Ads", q: "utm_source=google&utm_medium=cpc" },
  whatsapp: { label: "WhatsApp / mesaj", q: "utm_source=whatsapp&utm_medium=message" },
} as const;
type Channel = keyof typeof CHANNELS;

const slug = (s: string) => s.toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ş/g, "s")
  .replace(/ö/g, "o").replace(/ç/g, "c").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export default function AdLinksCard() {
  const [ch, setCh] = useState<Channel>("meta");
  const [camp, setCamp] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  // Kısa adresler (kullanıcı 2026-12-01): /magaza/yetiskin-ayakkabi (kategori seçili), /magaza/dodura (marka seçili)
  const [extra, setExtra] = useState<{ label: string; path: string }[]>([]);
  useEffect(() => {
    (async () => {
      const [{ data: cats }, { data: rows }] = await Promise.all([
        (supabase as any).from("categories").select("name, slug, segment, sort_order").order("sort_order"),
        (supabase as any).from("products").select("brands(slug, name), categories(segment)").eq("is_active", true),
      ]);
      const out: { label: string; path: string }[] = [];
      for (const seg of Object.keys(SEGMENTS) as Segment[]) {
        const list = ((cats ?? []) as any[]).filter((c) => (c.segment || "yetiskin") === seg && c.slug);
        if (list.length < 2) continue; // tek kategorili mağaza zaten o kategori
        for (const c of list) out.push({ label: `${SEGMENTS[seg].label} › ${c.name}`, path: `/magaza/${seg}-${c.slug}` });
      }
      for (const b of brandSegments((rows ?? []) as any[])) if (b.segment) out.push({ label: `Marka: ${b.name || b.slug}`, path: `/magaza/${b.slug}` });
      setExtra(out);
    })().catch(() => { /* liste yalnız kolaylık */ });
  }, []);
  const c = slug(camp);
  const url = (path: string) => `${SITE}${path}?${CHANNELS[ch].q}${c ? `&utm_campaign=${c}` : ""}`;
  const copy = async (u: string) => {
    try { await navigator.clipboard.writeText(u); setCopied(u); setTimeout(() => setCopied(null), 1500); } catch { /* yok */ }
  };
  return (
    <Card className="shadow-sm border-muted">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Link2 size={20} className="text-olive-600" /> Reklam linkleri</CardTitle>
        <CardDescription>
          Reklamı doğrudan ilgili mağazaya bağla: ziyaretçi araya giriş ekranı görmeden numarasını seçer. Kampanya adı
          analitikte (Ziyaretçi yolculuğu, Google Analytics) bu reklamdan gelenleri ayırır.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(CHANNELS) as Channel[]).map((k) => (
            <button key={k} type="button" onClick={() => setCh(k)}
              className={`rounded-full border px-3 h-8 text-sm font-semibold ${ch === k ? "border-olive-600 bg-olive-50 text-olive-800" : "border-slate-200 text-slate-600"}`}>
              {CHANNELS[k].label}
            </button>
          ))}
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Kampanya adı</label>
          <Input value={camp} onChange={(e) => setCamp(e.target.value)} placeholder="ör. Ekim ilkadım" className="max-w-sm" />
        </div>
        <div className="space-y-2">
          {/* Sezon sayfası (2026-12-06): reklamların asıl adresi — açık sezonun kategorileri (Ayarlar › Kategoriler › Sezon sayfası) */}
          {[{ label: "Sezon sayfası (önerilen)", path: SEASON_PATH }, ...(Object.keys(SEGMENTS) as Segment[]).map((seg) => ({ label: SEGMENTS[seg].label, path: SEGMENTS[seg].path })), ...extra].map(({ label, path }) => {
            const u = url(path);
            return (
              <div key={path} data-ad-link className="flex items-center gap-2 rounded-lg border bg-slate-50 px-3 py-2">
                <span className="text-sm font-bold text-slate-700 w-44 shrink-0">{label}</span>
                <code className="flex-1 min-w-0 truncate text-xs text-slate-600">{u}</code>
                <button type="button" onClick={() => copy(u)} className="shrink-0 p-1.5 text-slate-500 hover:text-slate-900" title="Kopyala">
                  {copied === u ? <Check size={16} className="text-green-600" /> : <Copy size={16} />}
                </button>
              </div>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          Kategori ya da marka adresi mağazayı o süzgeç seçili açar (müşteri yine diğerlerine geçebilir). Belirli numara için adrese <code>&amp;numara=40</code> ekleyebilirsin.
        </p>
      </CardContent>
    </Card>
  );
}
