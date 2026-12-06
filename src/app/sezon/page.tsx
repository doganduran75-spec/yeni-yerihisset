/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient } from "@supabase/supabase-js";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SizeFilterGrid from "@/components/SizeFilterGrid";
import FeedbackForm from "@/components/FeedbackForm";
import TrustStrip from "@/components/TrustStrip";
import { getFreeShippingOver, qualifiesFreeShipping } from "@/lib/free-shipping-rule";
import { getMinPrice } from "@/lib/product-price";
import { SEGMENTS } from "@/config/segments";
import { getActiveSeason, SEASON_PATH } from "@/lib/season";

// SEZON SAYFASI (kullanıcı 2026-12-06): reklamların gittiği mevsime uygun ürün grubu — kışın bot + ayakkabı (babet yok),
// yazın babet + ayakkabı (bot yok). Hangi sezon açık, hangi kategoriler var: Ayarlar › Kategoriler › Sezon sayfası
// (season_pages, MIG 20261221). Açık sezon yoksa Yetişkin mağazasının tamamı gösterilir (reklam boş sayfaya düşmesin).
// Mağazayla aynı düzen (önce numara, sonra kategori); kategoriler sezondaki sırayla.
export const revalidate = 300;
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
const anon = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!) as any;

export async function generateMetadata(): Promise<Metadata> {
  const season = await getActiveSeason(anon());
  const S = SEGMENTS.yetiskin;
  return {
    title: season?.title || S.title,
    description: season?.intro || S.intro,
    alternates: { canonical: `${SITE}${SEASON_PATH}` },
  };
}

export default async function SeasonPage() {
  const sb = anon();
  const season = await getActiveSeason(sb);
  const S = SEGMENTS.yetiskin;
  let q = sb.from("products")
    .select(`
      id, title, slug, price, stock, images, image_url, has_variants, category_id,
      categories!inner(id, name, slug, segment, sort_order),
      brands(name, slug),
      saya:variant_options!products_saya_option_id_fkey(value), taban:variant_options!products_taban_option_id_fkey(value),
      product_variants(id, price, is_active, stock, variant_options(value, variant_groups(name)))
    `)
    .eq("is_active", true);
  q = season ? q.in("category_id", season.category_ids) : q.eq("categories.segment", "yetiskin");
  const [freeOver, { data: products }] = await Promise.all([getFreeShippingOver(), q.order("created_at", { ascending: false })]);
  // Kategori sırası = sezondaki sıra (kışın önce bot); SizeFilterGrid "Hepsi" listesini categories.sort_order'a göre dizer
  const order = new Map((season?.category_ids || []).map((id, i) => [id, i] as const));
  const list = ((products ?? []) as any[]).filter((p) => p.categories?.id)
    .map((p) => (order.has(p.categories.id) ? { ...p, categories: { ...p.categories, sort_order: order.get(p.categories.id) } } : p));

  const title = season?.title || S.h1;
  const intro = season?.intro || S.intro;
  const allFree = list.length > 0 && list.every((p) => qualifiesFreeShipping(getMinPrice(p), freeOver));
  const freeLabel = allFree || freeOver === 0 ? "Ücretsiz Kargo"
    : freeOver != null ? `${freeOver.toLocaleString("tr-TR")} TL üzeri ücretsiz kargo` : "Hızlı Kargo";

  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Ana Sayfa", item: `${SITE}/` },
    { "@type": "ListItem", position: 2, name: "Mağaza", item: `${SITE}/magaza` },
    { "@type": "ListItem", position: 3, name: S.label, item: `${SITE}${S.path}` },
    { "@type": "ListItem", position: 4, name: title, item: `${SITE}${SEASON_PATH}` },
  ] };
  const crumbNav = (
    <nav className="flex flex-wrap items-center gap-1.5 text-sm text-slate-500">
      <Link href="/" className="hover:text-olive-600">Ana Sayfa</Link>
      <ChevronRight size={14} />
      <Link href={S.path} className="hover:text-olive-600">{S.label}</Link>
      <ChevronRight size={14} />
      <span className="text-slate-900 font-medium">{season?.name || "Tümü"}</span>
    </nav>
  );

  return (
    <>
      <Navbar />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(crumbs).replace(/</g, "\\u003c") }} />
      <main className="min-h-screen bg-background" data-season={season?.key || ""}>
        <div className="container mx-auto px-4 py-6 md:py-8 max-w-7xl">
          <div className="hidden md:flex mb-4">{crumbNav}</div>
          <header className="mb-4 md:mb-6">
            <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">{title}</h1>
            <p className="hidden md:block text-sm text-slate-500 mt-1 max-w-2xl">{intro}</p>
          </header>
          <TrustStrip freeLabel={freeLabel} />
          <SizeFilterGrid products={list} freeOver={freeOver} segment="yetiskin" hideFreeBadge={allFree} />
          <div className="mt-8 text-center">
            <Link href={S.path} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-4 h-10 text-sm font-semibold text-olive-700 hover:border-olive-300">
              Tüm yetişkin modelleri gör <ChevronRight size={16} />
            </Link>
          </div>
          <div className="md:hidden mt-10 space-y-3">
            <p className="text-sm text-slate-500">{intro}</p>
            {crumbNav}
          </div>
          <FeedbackForm source="sezon" />
        </div>
      </main>
      <Footer />
    </>
  );
}
