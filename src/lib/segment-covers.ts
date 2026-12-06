/* eslint-disable @typescript-eslint/no-explicit-any */
// MAĞAZA KARTI GÖRSELLERİ (Yetişkin / 0–4 Yaş İlkadım) — /magaza sayfası ve alt menüdeki "Hangi mağaza?" paneli ortak.
// Panelde seçilen kapaklar (Ayarlar › Kategoriler › Mağaza kartları, en çok 3, ziyarette biri; settings.segment_covers,
// MIG 20261195 — anon'a kapalı kolon, yönetici istemcisiyle okunur); seçilmemişse o mağazada stoktaki son AYAKKABININ görseli
// (aksesuar kategorisi atlanır — Yetişkin kartında Denge Barı çıkıyordu, 2026-12-06).
import { createClient } from "@supabase/supabase-js";
import type { Segment } from "@/config/segments";
import { createAdminClient } from "@/lib/supabase-admin";

export type SegmentCovers = Partial<Record<Segment, string | string[] | null>>;

export async function segmentImages(): Promise<SegmentCovers> {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  const out: SegmentCovers = {};
  let chosen: any = {};
  try {
    const { data: st } = await (createAdminClient() as any).from("settings").select("segment_covers").order("id").limit(1).maybeSingle();
    chosen = st?.segment_covers || {};
  } catch { chosen = {}; }
  for (const seg of ["yetiskin", "ilkadim"] as Segment[]) {
    const picked = (Array.isArray(chosen?.[seg]) ? chosen[seg] : []).filter((s: unknown) => typeof s === "string" && s).slice(0, 3);
    if (picked.length) { out[seg] = picked; continue; }
    const { data } = await (sb as any).from("products")
      .select("images, image_url, stock, categories!inner(segment, slug), product_variants(stock, is_active)")
      .eq("is_active", true).eq("categories.segment", seg).order("created_at", { ascending: false }).limit(20);
    const all = (data as any[]) || [];
    const shoes = all.filter((p) => !/aksesuar/i.test(String(p.categories?.slug || "")));
    const rows = shoes.length ? shoes : all;
    const inStock = (p: any) => Number(p.stock || 0) > 0 || (p.product_variants || []).some((v: any) => v.is_active !== false && Number(v.stock || 0) > 0);
    const pick = rows.find((p) => inStock(p) && (p.images?.[0] || p.image_url)) || rows.find((p) => p.images?.[0] || p.image_url);
    out[seg] = pick ? (pick.images?.[0] || pick.image_url) : null;
  }
  return out;
}
