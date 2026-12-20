import { anonServerClient } from "@/lib/supabase-server";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, ArrowRightLeft } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SizeFilterGrid from "@/components/SizeFilterGrid";
import FeedbackForm from "@/components/FeedbackForm";
import { getFreeShippingOver, qualifiesFreeShipping } from "@/lib/free-shipping-rule";
import { getMinPrice } from "@/lib/product-price";
import TrustStrip from "@/components/TrustStrip";
import { SEGMENTS, isSegment, otherSegment, type Segment } from "@/config/segments";
import { resolveStoreAlias, brandSegments, type StoreTarget } from "@/lib/store-alias";
import { splitTitle } from "@/lib/product-title";

// SEGMENT MAĞAZASI: /magaza/yetiskin, /magaza/ilkadim (kullanıcı kararları 2026-10-18). Önce numara, sonra kategori;
// marka süzgeci yalnız segmentte iki marka varsa görünür. Kategori → segment: categories.segment (Ayarlar › Kategoriler).
// Reklam linkleri doğrudan buraya verilir (araya giriş ekranı girmez).
export const revalidate = 300;
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";

export function generateStaticParams() {
  return [{ segment: "yetiskin" }, { segment: "ilkadim" }];
}

// Kısa adres (/magaza/yetiskin-ayakkabi, /magaza/dodura — src/lib/store-alias.ts) → mağaza + önseçili süzgeç
async function storeTarget(slug: string): Promise<StoreTarget | null> {
  if (isSegment(slug)) return { seg: slug, cat: null, brand: null };
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return null;
  const sb = anonServerClient() as any;
  const [{ data: cats }, { data: rows }] = await Promise.all([
    sb.from("categories").select("slug, segment"),
    sb.from("products").select("brands(slug, name), categories(segment)").eq("is_active", true),
  ]);
  return resolveStoreAlias(slug, cats ?? [], brandSegments(rows ?? []));
}

export async function generateMetadata({ params }: { params: Promise<{ segment: string }> }): Promise<Metadata> {
  const { segment } = await params;
  const t = await storeTarget(segment);
  if (!t) return {};
  const S = SEGMENTS[t.seg];
  // Kısa adres Google'a ayrı sayfa olarak verilmez: asıl sayfa mağaza (kategori / marka için /kategori, /marka sayfaları var)
  const alias = segment !== t.seg;
  return { title: S.title, description: S.intro, alternates: { canonical: `${SITE}${S.path}` }, ...(alias ? { robots: { index: false, follow: true } } : {}) };
}

// Yıldız MODEL bazında: aynı marka + model adının bütün renkleri (ör. Dodura Barefoot Bot siyah / kahve / yeşil) aynı puanı
// paylaşır — dodura.com ile aynı gruplama; tek renkteki yorum modelin bütün kartlarında görünür. Yalnız puanlı (yorumsuz)
// değerlendirme de ortalamaya girer. Yorumu olmayan modelde yıldız gösterilmez.
function attachRatings(list: any[], reviews: any[]) {
  const key = (p: any) => `${p.brands?.slug || ""}|${splitTitle(p.title, p.brands?.name).model.toLocaleLowerCase("tr-TR")}`;
  const keyById = new Map(list.map((p) => [p.id, key(p)]));
  const agg = new Map<string, { sum: number; n: number }>();
  for (const r of reviews) {
    const k = keyById.get(r.product_id);
    if (!k) continue;
    const parts = [r.rating_shipping, r.rating_quality, r.rating_communication].filter((x) => typeof x === "number") as number[];
    const v = typeof r.rating_overall === "number" ? r.rating_overall : parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
    if (v == null) continue;
    const a = agg.get(k) || { sum: 0, n: 0 };
    a.sum += Math.min(5, Math.max(1, v)); a.n += 1;
    agg.set(k, a);
  }
  for (const p of list) {
    const a = agg.get(keyById.get(p.id)!);
    if (a?.n) p.rating = { avg: a.sum / a.n, count: a.n };
  }
}

export default async function SegmentPage({ params }: { params: Promise<{ segment: string }> }) {
  const { segment } = await params;
  const target = await storeTarget(segment);
  if (!target) notFound();
  const seg: Segment = target.seg;
  const S = SEGMENTS[seg];
  const other = SEGMENTS[otherSegment(seg)];
  const sb = anonServerClient();
  const [freeOver, { data: products }, { data: reviews }] = await Promise.all([
    getFreeShippingOver(),
    (sb as any).from("products")
      .select(`
        id, title, slug, price, stock, images, image_url, has_variants,
        categories!inner(id, name, slug, segment, sort_order),
        brands(name, slug),
        saya:variant_options!products_saya_option_id_fkey(value), taban:variant_options!products_taban_option_id_fkey(value),
        product_variants(id, price, is_active, stock, variant_options(value, variant_groups(name)))
      `)
      .eq("is_active", true)
      .eq("categories.segment", seg)
      .order("created_at", { ascending: false }),
    // Kart yıldızları (kullanıcı 2026-12-20: "ürünlere bağlı müşteri değerlendirmesi ya da alınan yıldız bilgisini göstersek")
    (sb as any).from("order_reviews").select("product_id, rating_overall, rating_shipping, rating_quality, rating_communication").eq("is_approved", true),
  ]);
  const list = ((products ?? []) as any[]).filter((p) => p.categories?.id);
  attachRatings(list, (reviews ?? []) as any[]);
  // Güven şeridi (kullanıcı 2026-12-01): her ürün ücretsiz kargolu ise kartlardaki etiket kalkar, şeritte "Ücretsiz Kargo";
  // değilse şerit eşiği söyler, kart etiketleri kalır (hangi ürünün ücretsiz olduğu görünsün)
  const allFree = list.length > 0 && list.every((p) => qualifiesFreeShipping(getMinPrice(p), freeOver));
  const freeLabel = allFree || freeOver === 0 ? "Ücretsiz Kargo"
    : freeOver != null ? `${freeOver.toLocaleString("tr-TR")} TL üzeri ücretsiz kargo` : "Hızlı Kargo";

  // Gezinti yolu (Google / yapay zekâ için de)
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Ana Sayfa", item: `${SITE}/` },
    { "@type": "ListItem", position: 2, name: "Mağaza", item: `${SITE}/magaza` },
    { "@type": "ListItem", position: 3, name: S.label, item: `${SITE}${S.path}` },
  ] };

  const crumbNav = (
    <nav className="flex items-center gap-1.5 text-sm text-slate-500">
      <Link href="/" className="hover:text-olive-600">Ana Sayfa</Link>
      <ChevronRight size={14} />
      <Link href="/magaza" className="hover:text-olive-600">Mağaza</Link>
      <ChevronRight size={14} />
      <span className="text-slate-900 font-medium">{S.label}</span>
    </nav>
  );

  return (
    <>
      <Navbar />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbs).replace(/</g, "\\u003c") }} />
      <main className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-6 md:py-8 max-w-7xl">
          {/* Mobil (kullanıcı 2026-11-16): ürün hemen görünsün — gezinti yolu sayfanın altına, mağaza değiştirme alt menüdeki
              "Mağaza" panelinde, açıklama ürünlerin altında; bilgisayarda düzen aynı */}
          <div className="hidden md:flex flex-wrap items-center justify-between gap-2 mb-4">
            {crumbNav}
            {/* Diğer segmente geçiş (herkes alt menüyü düşünmez) */}
            <Link href={other.path} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 h-8 text-sm font-semibold text-olive-700 hover:border-olive-300">
              <ArrowRightLeft size={14} /> {other.goTo}
            </Link>
          </div>
          <header className="mb-4 md:mb-6">
            <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">{S.h1}</h1>
            <p className="hidden md:block text-sm text-slate-500 mt-1 max-w-2xl">{S.intro}</p>
          </header>
          <TrustStrip freeLabel={freeLabel} />
          <SizeFilterGrid products={list} freeOver={freeOver} segment={seg} hideFreeBadge={allFree} initialCat={target.cat} initialBrand={target.brand} />
          <div className="md:hidden mt-12 space-y-3">
            <p className="text-sm text-slate-500">{S.intro}</p>
            {crumbNav}
          </div>
          <FeedbackForm source={`magaza_${seg}`} />
        </div>
      </main>
      <Footer />
    </>
  );
}
