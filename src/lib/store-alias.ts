// MAĞAZA KISA ADRESLERİ (kullanıcı 2026-12-01: "yetişkin ayakkabısı görüp gelen bebek ayakkabısı görünce müşteri kaybediyorum,
// müşteriyi doğru noktaya çekmek istiyorum … /magaza/yetiskin-ayakkabi, /magaza/dodura"). Reklam / paylaşım için:
//   /magaza/<segment>-<kategori-adresi>  → o mağaza, kategori seçili   (/magaza/yetiskin-ayakkabi, /magaza/yetiskin-bot)
//   /magaza/<marka-adresi>               → markanın mağazası, marka seçili (/magaza/dodura → Yetişkin, /magaza/attipas → İlkadım)
// Sayfa mağazanın kendisi (önce numara, kartlar, şerit); yalnız süzgeç önseçili. Google'a ayrı sayfa olarak verilmez (noindex,
// canonical = mağaza) — kategori / marka için ayrıca /kategori/… ve /marka/… sayfaları var.
import type { Segment } from "../config/segments"; // yalnız tip: regresyon Node'da doğrudan yükleyebilsin

// Mağaza segmentleri (src/config/segments.ts SEGMENTS ile aynı; yeni segment eklenirse buraya da)
const SEGMENT_KEYS: Segment[] = ["yetiskin", "ilkadim"];
const isSegment = (s: unknown): s is Segment => SEGMENT_KEYS.includes(s as Segment);

export type StoreTarget = { seg: Segment; cat: string | null; brand: string | null };
export type AliasCat = { slug: string; segment: string | null; name?: string };
export type AliasBrand = { slug: string; segment: Segment | null; name?: string };

/** Saf çözümleme (regresyon): adres parçası → mağaza + önseçili süzgeç; tanınmazsa null */
export function resolveStoreAlias(slug: string, cats: AliasCat[], brands: AliasBrand[]): StoreTarget | null {
  const s = String(slug || "").toLowerCase();
  if (isSegment(s)) return { seg: s, cat: null, brand: null };
  for (const seg of SEGMENT_KEYS) {
    if (!s.startsWith(`${seg}-`)) continue;
    const c = s.slice(seg.length + 1);
    if (cats.some((x) => x.slug === c && (x.segment || "yetiskin") === seg)) return { seg, cat: c, brand: null };
  }
  const b = brands.find((x) => x.slug === s && x.segment);
  return b ? { seg: b.segment as Segment, cat: null, brand: b.slug } : null;
}

/** Markanın mağazası: ürünlerinin çoğu hangi segmentteyse */
export function brandSegments(rows: { brands: { slug: string; name?: string } | null; categories: { segment: string | null } | null }[]): AliasBrand[] {
  const m = new Map<string, { name?: string; n: Record<string, number> }>();
  for (const r of rows) {
    const slug = r.brands?.slug; if (!slug) continue;
    const seg = r.categories?.segment || "yetiskin";
    const e = m.get(slug) ?? { name: r.brands?.name, n: {} };
    e.n[seg] = (e.n[seg] ?? 0) + 1;
    m.set(slug, e);
  }
  return [...m.entries()].map(([slug, e]) => {
    const best = Object.entries(e.n).sort((a, b) => b[1] - a[1])[0]?.[0];
    return { slug, name: e.name, segment: isSegment(best) ? best : null };
  });
}
