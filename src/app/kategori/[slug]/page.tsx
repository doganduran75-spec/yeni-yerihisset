import { ListIntro, ListFaq, introDescription } from "@/components/ListPageContent";
import { createClient } from "@supabase/supabase-js";
import { getFreeShippingOver } from "@/lib/free-shipping-rule";
import { notFound, permanentRedirect } from "next/navigation";
import { SEGMENTS, isSegment } from "@/config/segments";
import type { Metadata } from "next";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SizeFilterGrid from "@/components/SizeFilterGrid";
import { ChevronRight } from "lucide-react";

export const revalidate = 300;

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const sb = getSupabase();
  const { data: cat } = await sb.from("categories").select("name, intro").eq("slug", slug).single();
  return {
    title: cat?.name ? `Barefoot ${cat.name}` : "Kategori",
    description: introDescription(cat?.intro, `Barefoot ${(cat?.name ?? "").toLocaleLowerCase("tr-TR")} modelleri: geniş burun, sıfır topuk farkı, esnek taban. Numaranı seç, stoktakileri gör.`),
    alternates: { canonical: `${process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com"}/kategori/${slug}` },
  };
}

export default async function KategoriPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const freeOver = await getFreeShippingOver();
  const { slug } = await params;
  const sb = getSupabase();

  const { data: category } = await sb
    .from("categories")
    .select("id, name, slug, intro, faq, segment")
    .eq("slug", slug)
    .single();

  if (!category) notFound();
  // İlkadım segmentinin tek kategorisi = 0–4 Yaş İlkadım mağazasıyla aynı içerik → tek asıl sayfa (çift içerik olmasın)
  const seg = isSegment((category as any).segment) ? (category as any).segment : "yetiskin";
  if (seg === "ilkadim") {
    const { count } = await sb.from("categories").select("id", { count: "exact", head: true }).eq("segment", "ilkadim");
    if ((count ?? 0) <= 1) permanentRedirect(SEGMENTS.ilkadim.path);
  }

  const { data: products } = await sb
    .from("products")
    .select(`
      id, title, slug, price, images, image_url, has_variants,
      brands(name, slug),
      saya:variant_options!products_saya_option_id_fkey(value), taban:variant_options!products_taban_option_id_fkey(value),
      product_variants(id, price, is_active, stock, variant_options(value, variant_groups(name)))
    `)
    .eq("category_id", category.id)
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  const list = (products ?? []) as any[];

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8 max-w-7xl">
          {/* Breadcrumb */}
          <nav className="flex items-center gap-2 text-sm text-slate-500 mb-8">
            <Link href="/" className="hover:text-olive-600">Ana Sayfa</Link>
            <ChevronRight size={14} />
            <Link href="/magaza" className="hover:text-olive-600">Mağaza</Link>
            <ChevronRight size={14} />
            <Link href={SEGMENTS[seg as "yetiskin" | "ilkadim"].path} className="hover:text-olive-600">{SEGMENTS[seg as "yetiskin" | "ilkadim"].label}</Link>
            <ChevronRight size={14} />
            <span className="text-slate-900 font-medium">{category.name}</span>
          </nav>

          {/* Başlık */}
          <div className="mb-10">
            <h1 className="text-4xl font-black tracking-tight text-slate-900 uppercase italic">
              {category.name}
            </h1>
            <p className="text-slate-400 mt-1 text-sm">{list.length} ürün</p>
            <ListIntro intro={category.intro} />
          </div>

          {/* Ürün grid + numara filtresi */}
          <SizeFilterGrid products={list} categoryName={category.name} freeOver={freeOver} />

          {/* Sık sorulan sorular (Ayarlar › Kategoriler › Sayfa metni) */}
          <ListFaq faq={category.faq} />
        </div>
      </main>
      <Footer />
    </>
  );
}
