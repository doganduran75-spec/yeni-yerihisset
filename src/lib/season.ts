/* eslint-disable @typescript-eslint/no-explicit-any */
// SEZON SAYFASI (kullanıcı 2026-12-06, MIG 20261221): /sezon → panelde açık sezonun kategorileri (kışın bot + ayakkabı,
// yazın babet + ayakkabı). Reklamlar hep /sezon'a gider; sezon değişince reklam adresi değişmez.
export type SeasonPage = { key: string; name: string; title: string; intro: string; category_ids: string[]; is_active: boolean; sort_order: number };

export const SEASON_PATH = "/sezon";

/** Açık sezon (yoksa / tablo okunamazsa null) */
export async function getActiveSeason(sb: any): Promise<SeasonPage | null> {
  try {
    const { data } = await sb.from("season_pages").select("key, name, title, intro, category_ids, is_active, sort_order").eq("is_active", true).limit(1).maybeSingle();
    return data && Array.isArray(data.category_ids) && data.category_ids.length ? (data as SeasonPage) : null;
  } catch {
    return null;
  }
}
