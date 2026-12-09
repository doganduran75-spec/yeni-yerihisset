"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  Star,
  Shield,
  Truck,
  RefreshCcw,
  Plus,
  Minus,
  Check,
  Share2,
  ExternalLink,
  User,
  Bell,
  BellRing,
  X,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { sortByVariantValue } from "@/lib/variant-sort";
import ProductReviews from "@/components/products/ProductReviews";
import ReadMore from "@/components/ReadMore";
import { faqAccordion } from "@/lib/description-faq";
import StockNotifyModal from "@/components/products/StockNotifyModal";
import GiftPromo from "@/components/products/GiftPromo";
import { useCartStore } from "@/store/useCartStore";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { supabase } from "@/lib/supabase";
import { trackViewItem, trackAddToCart } from "@/lib/analytics";
import { fetchLiveStocks, fetchItemStock } from "@/lib/live-stock";
import SizeGuide from "@/components/products/SizeGuide";
import { needsSizeUp } from "@/lib/size-chart";
import { sortedRows, type SizeChart } from "@/lib/size-chart";
import { productSpecs } from "@/config/product-specs";
import { safeHtml, isPlainText } from "@/lib/safe-html";
import { SEGMENTS, type Segment } from "@/config/segments";

type Variant = {
  id: string;
  sku: string | null;
  price: number;
  compare_at_price: number | null;
  stock: number | null;
  is_active: boolean | null;
  variant_option_id: string | null;
  image_url: string | null;
  variant_options: {
    value: string;
    variant_groups: { name: string } | null;
  } | null;
};

type Product = {
  id: string;
  title: string;
  description: string | null;
  short_description: string | null;
  model_code?: string | null;
  slug: string;
  price: number;
  stock: number;
  images: string[] | null;
  image_url: string | null;
  has_variants: boolean | null;
  category_id: string | null;
  brands: { name: string; slug: string } | null;
  categories: { name: string; slug: string } | null;
  product_variants: Variant[] | null;
};

export default function ProductPageClient({ product, initialSize = null, initialVariantId = null, sizeChart = null, ratingSummary = null, brandAbout = null, segment = "yetiskin" }: {
  product: Product;
  initialSize?: string | null;
  initialVariantId?: string | null;
  sizeChart?: SizeChart | null;
  brandAbout?: string | null; // Marka hakkında (HTML, Ayarlar › Markalar)
  segment?: Segment;          // gezinti yolu: Mağaza › Yetişkin › Kategori
  ratingSummary?: { avg: number; count: number } | null; // gerçek yorumlardan; yoksa yıldız gösterilmez
}) {
  const images =
    product.images && product.images.length > 0
      ? product.images
      : [product.image_url || "https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?q=80&w=800"];

  const activeVariants = sortByVariantValue(
    product.product_variants?.filter((v) => v.is_active) ?? [],
    (v) => v.variant_options?.value
  );

  // Listeden numara filtresiyle gelindiyse (?beden=40) o numarayı önseç — stokta
  // olmasa da; müşteri doğru numaranın "haber ver" butonunu görür. Eşleşme yoksa
  // STOKTA OLAN ilk (en küçük) numaraya düşer — sayfa stokta olmayan 36 seçili, "stokta yok" uyarısıyla açılıyordu
  // (ziyaretçi videosu 2026-11-29); hiç stok yoksa ilk numara.
  // Katalog/reklam bağlantısı (?variant=<id>) önce gelir: reklamdaki numara seçili açılır.
  const initialVariant =
    (initialVariantId && activeVariants.find((v) => v.id === initialVariantId))
    || (initialSize && activeVariants.find((v) => (v.variant_options?.value ?? "").trim() === initialSize.trim()))
    || activeVariants.find((v) => (v.stock ?? 0) > 0)
    || (activeVariants.length > 0 ? activeVariants[0] : null);

  const [selectedImage, setSelectedImage] = useState<string>(images[0]);
  // Görseller SIRAYLA (kullanıcı 2026-11-21: büyük foto + 4 küçük + gizli ön-yüklemeler aynı anda isteniyordu, sunucu
  // hepsini birlikte hazırlayınca 2-3 sn sonra hepsi birden geliyordu): 1) büyük foto, 2) o gelince küçükler,
  // 3) biraz sonra diğer fotoların büyük hâli (foto değiştirince anlık gelsin diye). Büyük foto takılırsa 3 sn'de devam.
  const [imgStage, setImgStage] = useState(0); // 0: büyük foto bekleniyor · 1: küçükler · 2: ön-yükleme
  useEffect(() => {
    const t = setTimeout(() => setImgStage((s) => Math.max(s, imgStage === 0 ? 1 : 2)), imgStage === 0 ? 3000 : 800);
    return () => clearTimeout(t);
  }, [imgStage]);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(1);

  // Ok/kaydırma ile görsel değiştir
  const goToImage = (dir: number) => {
    if (images.length < 2) return;
    const idx = images.indexOf(selectedImage);
    const cur = idx < 0 ? 0 : idx;
    setSelectedImage(images[(cur + dir + images.length) % images.length]);
  };
  const [selectedVariant, setSelectedVariant] = useState<Variant | null>(initialVariant);
  const [isAdding, setIsAdding] = useState(false);
  const [toast, setToast] = useState(false);
  const [notifyModalOpen, setNotifyModalOpen] = useState(false);
  // notifiedVariants: başarıyla bildirim kaydedilen variant ID'leri
  const [notifiedVariants, setNotifiedVariants] = useState<Set<string>>(new Set());
  // F9: stok 0 ise geçici havale rezervasyonu mu (yakında dönebilir)?
  const [holdInfo, setHoldInfo] = useState<{ held: boolean; free_at: string | null } | null>(null);
  const { addItem, items, checkGiftRules } = useCartStore();
  // Canlı stok (sayfa önbellekli olabilir → açılışta, sekmeye dönüşte ve sepete
  // eklerken DB'den okunur). Yoksa sayfadaki değer kullanılır.
  const [liveStock, setLiveStock] = useState<{ variants: Map<string, number>; products: Map<string, number> } | null>(null);
  const [stockMsg, setStockMsg] = useState<string | null>(null);
  const [checking, setChecking] = useState(false); // sepete eklerken stok sorgusu sürüyor
  const vStock = (v: Variant) => liveStock?.variants.get(v.id) ?? (v.stock ?? 0);

  useEffect(() => {
    let active = true;
    const refresh = () => fetchLiveStocks([product.id]).then((s) => { if (active) setLiveStock(s); }).catch(() => {});
    refresh();
    const onShow = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pageshow", onShow);
    return () => { active = false; document.removeEventListener("visibilitychange", onShow); window.removeEventListener("pageshow", onShow); };
  }, [product.id]);

  // GA4: view_item — ürün sayfası yüklenince
  useEffect(() => {
    trackViewItem({
      productId: product.id,
      productName: product.title,
      category: product.categories?.name,
      brand: product.brands?.name,
      price: product.price,
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  // OAuth yönlendirmesinden geri döndükten sonra bekleyen bildirimi otomatik gönder
  useEffect(() => {
    async function checkPendingNotify() {
      const raw = localStorage.getItem("pendingStockNotify");
      if (!raw) return;
      let pending: { productId: string; variantId?: string } | null = null;
      try { pending = JSON.parse(raw); } catch {
        localStorage.removeItem("pendingStockNotify");
        return;
      }
      if (!pending || pending.productId !== product.id) return;

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      localStorage.removeItem("pendingStockNotify");
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/stock-notify", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ productId: pending.productId, variantId: pending.variantId }),
      });
      if (res.ok && pending.variantId) {
        setNotifiedVariants((prev) => new Set(prev).add(pending!.variantId!));
      }
    }
    checkPendingNotify();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  // Varyasyon değişince — kendi görseli varsa o görseli göster
  useEffect(() => {
    if (selectedVariant?.image_url) {
      setSelectedImage(selectedVariant.image_url);
    }
  }, [selectedVariant]);

  const currentPrice =
    product.has_variants && selectedVariant ? selectedVariant.price : product.price;
  const currentCompareAt =
    product.has_variants && selectedVariant
      ? (selectedVariant.compare_at_price ?? null)
      : null;
  const currentStock =
    product.has_variants && selectedVariant ? vStock(selectedVariant) : (liveStock?.products.get(product.id) ?? product.stock);
  const isOutOfStock = currentStock <= 0;
  const inCartQty = items.find((i) => i.id === (product.has_variants && selectedVariant ? `var_${selectedVariant.id}` : `prod_${product.id}`))?.quantity ?? 0;

  // Seçenek/stok değişince adet stoğu aşmasın; eski uyarı temizlensin
  useEffect(() => {
    if (currentStock > 0 && quantity > currentStock) setQuantity(currentStock);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStock]);
  useEffect(() => { setStockMsg(null); }, [selectedVariant?.id]);

  // F9: stok yoksa, bunun sebebi ödenmemiş bir havale siparişi mi (yakında dönebilir)?
  useEffect(() => {
    if (!isOutOfStock) { setHoldInfo(null); return; }
    let active = true;
    (async () => {
      const { data } = await (supabase as any).rpc("product_hold_info", {
        p_product_id: product.id,
        p_variant_id: selectedVariant?.id ?? null,
      });
      if (active) setHoldInfo((data as any) ?? null);
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOutOfStock, selectedVariant?.id, product.id]);

  async function handleAddToCart() {
    const cartId =
      product.has_variants && selectedVariant
        ? `var_${selectedVariant.id}`
        : `prod_${product.id}`;

    // Sepete eklemeden önce GÜNCEL stoğu sor (sayfa önbellekli olabilir)
    setStockMsg(null);
    const variantId = product.has_variants && selectedVariant ? selectedVariant.id : null;
    const live = await fetchItemStock(product.id, variantId);
    if (live !== null) {
      // Ekrandaki stoğu da tazele (tükendiyse "stokta yok" bandı hemen çıksın)
      setLiveStock((prev) => {
        const next = { variants: new Map(prev?.variants ?? []), products: new Map(prev?.products ?? []) };
        if (variantId) next.variants.set(variantId, live); else next.products.set(product.id, live);
        return next;
      });
      const available = live - inCartQty;
      if (live <= 0) { setStockMsg("Üzgünüz, bu seçenek az önce tükendi."); return; }
      if (available <= 0) { setStockMsg(`Stoktaki son ${live} adet zaten sepetinde.`); return; }
      if (quantity > available) {
        setQuantity(available);
        setStockMsg(`Stokta ${inCartQty > 0 ? `sepetindekilere ek olarak ` : ""}yalnızca ${available} adet kaldı; adedi güncelledik, tekrar ekleyebilirsin.`);
        return;
      }
    }
    const stockForCart = live ?? currentStock;

    addItem({
      id: cartId,
      product_id: product.id,
      variant_id: selectedVariant?.id,
      title: product.title,
      image: selectedImage,
      price: currentPrice,
      quantity,
      stock: stockForCart,
      variant_name: selectedVariant?.variant_options?.value,
      category_id: product.category_id ?? undefined,
    });

    // GA4: add_to_cart
    trackAddToCart({
      productId: product.id,
      productName: product.title,
      variantName: selectedVariant?.variant_options?.value,
      category: product.categories?.name,
      brand: product.brands?.name,
      price: currentPrice,
      quantity,
    });

    // Bedelsiz ürün kurallarını kontrol et
    if (product.category_id) {
      const { data: { user } } = await supabase.auth.getUser();
      await checkGiftRules(product.category_id, cartId, user?.id);
    }

    setIsAdding(true);
    setToast(true);
    setTimeout(() => setIsAdding(false), 1000);
    setTimeout(() => setToast(false), 2800);
  }

  return (
    <div className="min-h-screen bg-white">
      {/* ── Sepete Eklendi Toast ─────────────────────────────── */}
      <div
        className={cn(
          // Telefon: ekran genişliğinde (taşıp sayfayı yana kaydırmasın); masaüstü: sağ üstte dar kutu
          "fixed top-4 left-3 right-3 md:top-6 md:left-auto md:right-6 z-[200] flex items-center gap-3 md:gap-4 bg-white rounded-2xl shadow-2xl shadow-slate-200 border border-slate-100 px-3 py-3 md:px-5 md:py-4 md:max-w-sm transition-all duration-300",
          toast
            ? "opacity-100 translate-y-0 pointer-events-auto"
            : "opacity-0 -translate-y-4 pointer-events-none"
        )}
      >
        {/* Ürün küçük görseli */}
        <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-50 flex-shrink-0 border border-slate-100">
          <Image src={selectedImage} alt={product.title} width={64} height={64} className="w-full h-full object-cover" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <div className="w-5 h-5 rounded-full bg-green-500 flex items-center justify-center flex-shrink-0">
              <Check size={13} className="text-white" strokeWidth={3} />
            </div>
            <span className="text-sm font-bold text-green-600 uppercase tracking-wide">Sepete eklendi</span>
          </div>
          <p className="text-[15px] font-semibold text-slate-800 truncate">{product.title}</p>
          {selectedVariant?.variant_options?.value && (
            <p className="text-sm text-slate-400">{selectedVariant.variant_options.value}</p>
          )}
        </div>
        <Link
          href="/sepet"
          className="flex-shrink-0 text-sm font-bold text-olive-600 hover:text-olive-800 whitespace-nowrap border border-olive-200 rounded-full px-3 md:px-4 py-2 hover:bg-olive-50 transition-colors"
        >
          Sepete Git →
        </Link>
        <button
          onClick={() => setToast(false)}
          className="absolute -top-2 -right-2 w-7 h-7 md:w-5 md:h-5 bg-slate-200 hover:bg-slate-300 rounded-full flex items-center justify-center transition-colors"
          aria-label="Kapat"
        >
          <X size={10} />
        </button>
      </div>

      <Navbar />

      <main className="container mx-auto px-4 py-8 md:py-12">
        <div className="grid md:grid-cols-2 gap-12 lg:gap-20 items-start">
          {/* Gallery — sayfa aşağı kaydırılınca sabit kalır */}
          <div className="space-y-4 md:sticky md:top-6 md:self-start">
            <div
              className="aspect-[4/5] rounded-3xl overflow-hidden bg-slate-50 border relative group select-none"
              onTouchStart={(e) => setTouchStartX(e.touches[0].clientX)}
              onTouchEnd={(e) => {
                if (touchStartX === null) return;
                const dx = e.changedTouches[0].clientX - touchStartX;
                if (Math.abs(dx) > 40) goToImage(dx > 0 ? -1 : 1);
                setTouchStartX(null);
              }}
            >
              <Image
                src={selectedImage}
                alt={product.title}
                width={800}
                height={1000}
                priority
                onLoad={() => setImgStage((s) => Math.max(s, 1))}
                sizes="(max-width: 768px) 100vw, 50vw"
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <Badge className="absolute top-6 left-6 bg-white/90 text-slate-900 border-none px-3 py-1 font-bold shadow-sm">
                {product.brands?.name || "Premium"}
              </Badge>

              {/* Sağ/sol oklar — birden fazla görsel varsa */}
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => goToImage(-1)}
                    aria-label="Önceki görsel"
                    className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-white/85 backdrop-blur hover:bg-white shadow-lg flex items-center justify-center text-slate-800 opacity-80 hover:opacity-100 transition-all active:scale-90"
                  >
                    <ChevronLeft size={22} />
                  </button>
                  <button
                    type="button"
                    onClick={() => goToImage(1)}
                    aria-label="Sonraki görsel"
                    className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-white/85 backdrop-blur hover:bg-white shadow-lg flex items-center justify-center text-slate-800 opacity-80 hover:opacity-100 transition-all active:scale-90"
                  >
                    <ChevronRight size={22} />
                  </button>
                </>
              )}
            </div>
            {images.length > 1 && (
              // Küçük fotoğraflar tek satır: 4'ü görünür, fazlası yana kayar (kullanıcı 2026-11-29: 5. foto tek başına alt satırdaydı)
              <div className="flex gap-3 overflow-x-auto snap-x pb-1 [scrollbar-width:thin]" data-gallery-thumbs>
                {images.map((img, idx) => (
                  <button
                    key={idx}
                    onClick={() => setSelectedImage(img)}
                    className={`shrink-0 snap-start w-[calc((100%-2.25rem)/4)] aspect-square rounded-xl overflow-hidden border-2 transition-all bg-slate-100 ${
                      selectedImage === img
                        ? "border-olive-600 ring-2 ring-olive-100"
                        : "border-transparent hover:border-slate-200"
                    }`}
                  >
                    {imgStage >= 1 && (
                      <Image
                        src={img}
                        alt={`${product.title} ${idx + 1}`}
                        width={96}
                        height={96}
                        loading="eager"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </button>
                ))}
              </div>
            )}

            {/* Görsel ön-yükleme: galeri + varyant fotoları mount'ta ANA görselle
                aynı boyut/sizes ile optimize edilip önbelleğe alınır → foto/varyant
                değiştirince anlık gelir (soğuk optimizasyon beklemesi olmaz).
                Ekranda görünmez. */}
            <div aria-hidden className="absolute w-0 h-0 overflow-hidden opacity-0 pointer-events-none">
              {imgStage >= 2 && [...new Set([
                ...images,
                ...activeVariants.map((v) => v.image_url).filter((u): u is string => !!u),
              ])]
                .filter((src) => src && src !== selectedImage)
                .slice(0, 8) /* aşırı görselli üründe upfront yükü sınırla */
                .map((src) => (
                  <Image
                    key={src}
                    src={src}
                    alt=""
                    width={800}
                    height={1000}
                    loading="eager"
                    sizes="(max-width: 768px) 100vw, 50vw"
                  />
                ))}
            </div>
          </div>

          {/* Product Info */}
          <div className="space-y-8 animate-in fade-in slide-in-from-right duration-700">
            <div className="space-y-4">
              {/* Gezinti yolu: Mağaza › Yetişkin / 0–4 Yaş İlkadım › Kategori */}
              <nav className="flex flex-wrap items-center gap-1 text-xs font-semibold text-slate-400" aria-label="Gezinti yolu">
                <Link href="/magaza" className="hover:text-olive-600">Mağaza</Link>
                <ChevronRight size={12} />
                <Link href={SEGMENTS[segment].path} className="hover:text-olive-600">{SEGMENTS[segment].label}</Link>
                {product.categories?.slug && (<>
                  <ChevronRight size={12} />
                  <Link href={`/kategori/${product.categories.slug}`} className="text-olive-600 hover:underline">{product.categories.name}</Link>
                </>)}
              </nav>
              <div className="flex items-center gap-4">
                {ratingSummary && ratingSummary.count > 0 && (
                  <a href="#yorumlar" className="flex items-center text-yellow-500 text-sm font-bold">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star key={i} size={16} fill="currentColor" className={i <= Math.round(ratingSummary.avg) ? "" : "text-slate-200"} />
                    ))}
                    <span className="ml-2 text-slate-500">{ratingSummary.avg.toLocaleString("tr-TR", { minimumFractionDigits: 1 })} ({ratingSummary.count} Değerlendirme)</span>
                  </a>
                )}
              </div>
              <h1 className="text-4xl md:text-5xl font-black text-slate-900 leading-tight">
                {product.title}
              </h1>
              {product.model_code && <p className="text-xs text-slate-400 -mt-2">Ürün kodu: {product.model_code}</p>}
              <div className="flex items-baseline gap-4">
                <span className="text-3xl font-black text-olive-600">
                  ₺{currentPrice.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}
                </span>
                {currentCompareAt && currentCompareAt > currentPrice && (
                  <span className="text-lg text-slate-400 line-through">
                    ₺{currentCompareAt.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}
                  </span>
                )}
              </div>
            </div>

            {/* Hediye tanıtımı (bu kategori bir bedelsiz ürün kuralını tetikliyorsa) */}
            <GiftPromo categoryId={product.category_id} />

            <Separator className="bg-slate-100" />

            {/* Kısa açıklama — başlığın altında, varyasyon/sepetten önce */}
            {product.short_description && (
              <div className="text-slate-600 leading-relaxed whitespace-pre-wrap">
                {product.short_description}
              </div>
            )}

            {/* Variants */}
            {product.has_variants && activeVariants.length > 0 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-slate-900">
                    {activeVariants[0]?.variant_options?.variant_groups?.name || "Seçenekler"}
                  </h3>
                  {sizeChart && (
                    <SizeGuide
                      chart={sizeChart}
                      variants={activeVariants.map((v) => ({ id: v.id, value: v.variant_options?.value ?? "", stock: vStock(v) }))}
                      onPick={(id) => { const v = activeVariants.find((x) => x.id === id); if (v) setSelectedVariant(v); }}
                      sizeUp={needsSizeUp(product.categories?.slug)}
                    />
                  )}
                </div>
                {/* Bot: kalın çorapla giyilir → bir büyük numara (kullanıcı 2026-12-09) */}
                {needsSizeUp(product.categories?.slug) && (
                  <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2" data-boot-size-note>
                    🧦 Botlar kalın çorapla giyilir: alıştığın numaranın <b>bir büyüğünü</b> seçmeni öneririz.
                  </p>
                )}
                <div className="flex flex-wrap gap-3">
                  {activeVariants.map((v) => {
                    const hasStock = vStock(v) > 0;
                    const isSelected = selectedVariant?.id === v.id;
                    const isNotified = notifiedVariants.has(v.id);
                    return (
                      <button
                        key={v.id}
                        onClick={() => setSelectedVariant(v)}
                        className={cn(
                          "relative min-w-[56px] px-4 py-3 rounded-xl border-2 font-bold transition-all text-sm text-center",
                          isSelected
                            ? hasStock
                              ? "border-olive-600 bg-olive-50 text-olive-700 ring-2 ring-olive-100"
                              : "border-amber-400 bg-amber-50 text-amber-700 ring-2 ring-amber-100"
                            : hasStock
                              ? "border-slate-200 hover:border-slate-400 text-slate-700 bg-white"
                              : "border-slate-200 text-slate-500 bg-slate-50 hover:border-slate-300"
                        )}
                      >
                        {v.variant_options?.value ?? v.sku ?? "?"}
                        {isSelected && hasStock && (
                          <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-olive-600 rounded-full flex items-center justify-center">
                            <Check size={8} className="text-white" />
                          </span>
                        )}
                        {isNotified && (
                          <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-green-500 rounded-full flex items-center justify-center">
                            <Check size={8} className="text-white" />
                          </span>
                        )}
                        {!hasStock && !isNotified && (
                          <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-400 rounded-full flex items-center justify-center">
                            <X size={8} className="text-white" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Add to Cart */}
            <div className="space-y-4 pt-4">
              {/* Stokta var → adet seçici */}
              {!isOutOfStock && (
                <div className="flex items-center gap-4">
                  <div className="flex items-center border-2 border-slate-100 rounded-xl p-1 bg-slate-50">
                    <button
                      onClick={() => setQuantity(Math.max(1, quantity - 1))}
                      className="p-3 hover:bg-white rounded-lg transition-colors"
                    >
                      <Minus size={18} />
                    </button>
                    <span className="w-12 text-center font-bold text-lg">{quantity}</span>
                    <button
                      onClick={() => setQuantity(Math.min(quantity + 1, Math.max(1, currentStock)))}
                      disabled={quantity >= currentStock}
                      className="p-3 hover:bg-white rounded-lg transition-colors disabled:opacity-30"
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                  {/* Stok adedi gösterilmez (kullanıcı 2026-11-10): 1 → "Son 1 adet", 2 → "Hızla tükeniyor", fazlası → "Stokta" */}
                  {currentStock <= 2 ? (
                    <span className="text-sm font-bold text-amber-600 flex items-center gap-1.5">
                      <span className="w-2 h-2 bg-amber-500 rounded-full inline-block animate-pulse" />
                      {currentStock === 1 ? "Son 1 adet" : "Hızla tükeniyor"}
                    </span>
                  ) : (
                    <span className="text-sm font-medium text-green-600 flex items-center gap-1.5">
                      <span className="w-2 h-2 bg-green-500 rounded-full inline-block" />
                      Stokta
                    </span>
                  )}
                </div>
              )}

              {/* Stokta yok → bilgilendirme bandı */}
              {isOutOfStock && (
                holdInfo?.held ? (
                  /* Geçici havale rezervasyonu → yakında dönebilir */
                  <div className="flex items-start gap-3 p-4 bg-teal-50 border border-teal-100 rounded-2xl">
                    <BellRing size={18} className="text-teal-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-teal-800">
                        Bu ürün şu an geçici olarak ayrılmış.
                      </p>
                      <p className="text-xs text-teal-700 mt-0.5">
                        {holdInfo.free_at
                          ? <>{new Date(holdInfo.free_at).toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} gününe kadar tekrar stokta olma ihtimali var. </>
                          : "Yakında tekrar stokta olma ihtimali var. "}
                        E-postanı bırak, uygun olduğunda ilk sana haber verelim.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-100 rounded-2xl">
                    <BellRing size={18} className="text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-amber-800">
                        Bu seçenek şu an stokta yok.
                      </p>
                      <p className="text-xs text-amber-600 mt-0.5">
                        Stok girişinde sizi haberdar edebiliriz.
                      </p>
                    </div>
                  </div>
                )
              )}

              <div className="flex gap-4">
                {!isOutOfStock ? (
                  <>
                    <Button
                      size="lg"
                      className={cn(
                        "flex-1 h-16 rounded-2xl text-lg font-bold shadow-xl gap-3 transition-all duration-300",
                        isAdding
                          ? "bg-green-600 hover:bg-green-700"
                          : "bg-olive-600 hover:bg-olive-700 shadow-olive-100"
                      )}
                      disabled={isAdding || checking}
                      onClick={async () => { setChecking(true); try { await handleAddToCart(); } finally { setChecking(false); } }}
                    >
                      {isAdding ? <Check size={22} className="animate-in zoom-in" /> : <ShoppingBag size={22} />}
                      {isAdding ? "Sepete Eklendi!" : "Sepete Ekle"}
                    </Button>
                  </>
                ) : selectedVariant && notifiedVariants.has(selectedVariant.id) ? (
                  /* Bildirim zaten kaydedildi */
                  <div className="flex-1 h-16 rounded-2xl bg-green-50 border border-green-200 flex items-center justify-center gap-2 text-green-700 font-bold text-sm">
                    <Check size={18} /> Bildirim Kaydedildi
                  </div>
                ) : (
                  /* Bildirim kaydet butonu */
                  <Button
                    size="lg"
                    variant="outline"
                    className="flex-1 h-16 rounded-2xl border-2 border-amber-300 text-amber-700 bg-amber-50 hover:bg-amber-100 font-bold gap-3 transition-all"
                    onClick={() => setNotifyModalOpen(true)}
                  >
                    <Bell size={20} />
                    Stoka Girince Haber Ver
                  </Button>
                )}
              </div>
              {stockMsg && (
                <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-100 rounded-xl text-sm font-bold text-red-700">
                  <X size={16} className="shrink-0 mt-0.5" /> {stockMsg}
                </div>
              )}
            </div>

            {/* Benefits */}
            {/* Yazılar kutuya göre küçüktü (kullanıcı 2026-12-01): hepsi sığacak, aynı puntoda büyütüldü */}
            <div className="grid grid-cols-3 gap-3 md:gap-4 pt-4" data-benefits>
              {[
                { icon: Truck, label: "Hızlı Kargo" },
                { icon: RefreshCcw, label: "Kolay İade" },
                { icon: Shield, label: "Güvenli" },
              ].map(({ icon: Icon, label }) => (
                <Card key={label} className="border-none bg-slate-50 shadow-none">
                  <CardContent className="p-3 md:p-4 flex flex-col items-center text-center space-y-2">
                    <Icon className="text-olive-600" size={26} />
                    <span className="text-sm leading-tight font-bold text-slate-900 uppercase whitespace-nowrap">{label}</span>
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* Müşteri yorumları — sağ sütunda (sol foto sabit kalsın diye) */}
            <div id="yorumlar" className="scroll-mt-24"><ProductReviews productId={product.id} categoryId={product.category_id} /></div>

            {/* Detaylı açıklama — yorumların altında */}
            {product.description && (
              <section className="border-t border-slate-100 pt-8">
                <h2 className="text-2xl font-black text-slate-900 mb-4">Ürün Açıklaması</h2>
                {/* Uzun açıklama kısa görünür, "Devamını oku" ile açılır — metnin tamamı sayfada (arama motoru / yapay zekâ okur) */}
                <ReadMore maxHeight={340}>
                  {isPlainText(product.description) ? (
                    <div className="text-slate-600 leading-relaxed whitespace-pre-wrap">{product.description}</div>
                  ) : (
                    /* Görselli / biçimli açıklama (yönetici yazar; safeHtml ikinci emniyet katmanı) */
                    <div className="rich-text" dangerouslySetInnerHTML={{ __html: faqAccordion(safeHtml(product.description)) }} />
                  )}
                </ReadMore>
              </section>
            )}

            {/* Marka hakkında — markanın bütün ürünlerinde aynı (Ayarlar › Markalar › Sayfa metni) */}
            {brandAbout && (
              <section className="border-t border-slate-100 pt-8">
                <h2 className="text-2xl font-black text-slate-900 mb-4">{(product as any).brands?.name ? `${(product as any).brands.name} hakkında` : "Marka hakkında"}</h2>
                <div className="rich-text" dangerouslySetInnerHTML={{ __html: safeHtml(brandAbout) }} />
              </section>
            )}

            {/* Teknik bilgiler (src/config/product-specs.ts) + numara → ayak uzunluğu (ölçü tablosundan) — metin olarak,
                yapay zekâ ve arama motorlarının alıntılayacağı sayısal bilgi */}
            {(() => {
              const specs = productSpecs(product.brands?.name, product.title);
              const rows = sizeChart && !sizeChart.kids ? sortedRows(sizeChart) : [];
              if (!specs && !rows.length) return null;
              const cm = (mm: number) => (mm / 10).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
              return (
                <section className="border-t border-slate-100 pt-8">
                  <h2 className="text-2xl font-black text-slate-900 mb-4">Teknik bilgiler</h2>
                  {specs && (
                    <table className="w-full text-sm">
                      <tbody>
                        {specs.map(([k, v]) => (
                          <tr key={k} className="border-b border-slate-100 last:border-0">
                            <th className="py-2 pr-4 text-left font-semibold text-slate-500 align-top w-44">{k}</th>
                            <td className="py-2 text-slate-800">{v}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {rows.length > 0 && (
                    <div className="mt-6">
                      <h3 className="font-black text-slate-900 mb-2">Numara — ayak uzunluğu</h3>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-sm">
                        {rows.map((r) => (
                          <div key={r.label} className="rounded-lg bg-slate-50 px-3 py-1.5"><b>{r.label}</b> · {cm(r.max_mm)} cm</div>
                        ))}
                      </div>
                      <p className="text-xs text-slate-500 mt-2">Ayağınızı topuktan en uzun parmağa kadar ölçün; ölçünüze karşılık gelen numarayı seçin. Alıştığınız numarayı almanız genelde doğrudur.</p>
                    </div>
                  )}
                </section>
              );
            })()}
          </div>
        </div>
      </main>

      <Footer />

      {/* Stok bildirimi modalı */}
      <StockNotifyModal
        open={notifyModalOpen}
        onClose={() => setNotifyModalOpen(false)}
        onSuccess={(vid) => {
          setNotifyModalOpen(false);
          if (vid) setNotifiedVariants((prev) => new Set(prev).add(vid));
        }}
        productId={product.id}
        productTitle={product.title}
        variantId={selectedVariant?.id}
        variantName={selectedVariant?.variant_options?.value}
      />
    </div>
  );
}
