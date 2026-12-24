import type { Metadata } from "next";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import SegmentChooser from "@/components/SegmentChooser";
import { segmentImages } from "@/lib/segment-covers";

// MAĞAZA = SEÇİM EKRANI (kullanıcı kararları 2026-10-18): Yetişkin / 0–4 Yaş İlkadım. Ürünler segment
// mağazalarında (/magaza/yetiskin, /magaza/ilkadim). Eski sitenin Google'daki /magaza/ kaydı bu sayfaya gelir.
// 60 sn (kullanıcı 2026-11-18): panelde kart görseli değişince 5 dk boyunca eski görsel de çıkıyordu — site 4 süreçle
// çalışıyor (pm2 cluster), her sürecin önbelleği ayrı tazelenir; ana sayfa gibi ~1 dk içinde hepsi yeni görseli gösterir
export const revalidate = 60;

export const metadata: Metadata = {
  title: "Barefoot Ayakkabı Mağazası — Yetişkin ve 0–4 Yaş İlkadım",
  description: "Yetişkin barefoot ayakkabı, babet ve botlar ya da 0–4 yaş ilk adım ve bebek barefoot ayakkabıları. Geniş burun, sıfır topuk farkı, esnek taban; 14 gün içinde ücretsiz değişim ve iade.",
  alternates: { canonical: `${process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com"}/magaza` },
};

// Kart görselleri: lib/segment-covers.ts (alt menüdeki "Hangi mağaza?" paneliyle ortak)
export default async function MagazaPage() {
  const images = await segmentImages();
  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8 max-w-4xl">
          <header className="mb-6">
            <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">Barefoot Ayakkabı Mağazası</h1>
            <p className="text-sm text-slate-500 mt-1 max-w-2xl">Kimin için bakıyorsun? Yetişkinler için Dodura, ilk adımlar için Attipas. Numaranı seç, stoktakileri gör; 14 gün içinde ücretsiz değişim ve iade.</p>
          </header>
          <SegmentChooser images={images} source="magaza_sayfasi" />
        </div>
      </main>
      <Footer />
    </>
  );
}
