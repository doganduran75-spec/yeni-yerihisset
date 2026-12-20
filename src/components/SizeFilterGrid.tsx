"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { qualifiesFreeShipping } from "@/lib/free-shipping-rule";
import { giftBadgeCategories } from "@/lib/gift-stock";
import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, PackageX, Bell, ShoppingBag, ChevronDown, X, Star } from "lucide-react";
import { formatPriceDisplay, getMinPrice } from "@/lib/product-price";
import { compareVariantValues } from "@/lib/variant-sort";
import StockNotifyModal from "@/components/products/StockNotifyModal";
import { useCartStore } from "@/store/useCartStore";
import { supabase } from "@/lib/supabase";
import { track } from "@/lib/track";
import { fetchLiveStocks, fetchItemStock } from "@/lib/live-stock";
import { LAST_SEGMENT_KEY, type Segment } from "@/config/segments";
import { splitTitle, colorHex } from "@/lib/product-title";

const FALLBACK_IMG = "https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?q=80&w=400";

// Bir varyant "numara" mı? Grup adı Numara/Beden ise ya da değer sayısal ise.
function isSizeVariant(v: any): boolean {
  const gn = (v.variant_options?.variant_groups?.name ?? "").toLocaleLowerCase("tr-TR");
  const val = (v.variant_options?.value ?? "").trim();
  if (/numara|beden|no\b/.test(gn)) return true;
  return /^\d{2}([.,]\d)?$/.test(val); // 36, 38, 39.5 gibi
}
function sizeValue(v: any): string {
  return (v.variant_options?.value ?? "").trim();
}

function ProductCard({ product, categoryName, size, outOfStock, onNotify, canQuickBuy, onQuickBuy, priority, freeOver, hasGift, hideFreeBadge }: {
  product: any;
  categoryName?: string;
  size?: string | null;          // aktif numara filtresi (varsa linke eklenir)
  outOfStock?: boolean;          // bu numara stokta değil → "Haber Ver" göster
  onNotify?: (product: any) => void;
  canQuickBuy?: boolean;         // bu numara stokta → "Hemen Sipariş Ver" göster
  onQuickBuy?: (product: any) => void;
  priority?: boolean;            // üst sıra kartları → görsel öncelikli yüklensin
  freeOver?: number | null;      // ücretsiz kargo eşiği (kargo ayarından)
  hasGift?: boolean;             // kategorisi bir hediye kuralını tetikliyor
  hideFreeBadge?: boolean;       // sayfadaki her ürün ücretsiz kargolu → etiket kartta değil, üstteki şeritte
}) {
  const img = product.images?.[0] ?? product.image_url ?? FALLBACK_IMG;
  const minPrice = getMinPrice(product);
  const priceText = formatPriceDisplay(product);
  const brand = product.brands as any;
  const tp = splitTitle(product.title, brand?.name);
  // Renk noktaları: önce üründeki Saya + Taban verisi (Ürün › Yapı), yoksa addaki renkler (kullanıcı 2026-12-01: "Siyah-Turuncu =
  // üstü siyah deri, tabanı turuncu"; adda da önce saya, sonra taban). 1. nokta saya, 2. nokta taban.
  const saya = String(product.saya?.value || "").trim(), taban = String(product.taban?.value || "").trim();
  const dots = saya && taban ? [saya, taban] : tp.colors;
  const dotTitle = saya && taban ? `Saya: ${saya} · Taban: ${taban}` : tp.color ?? "";
  // Numara filtresi aktifse ürün sayfası o numarayı önseçsin
  const href = size ? `/products/${product.slug}?beden=${encodeURIComponent(size)}` : `/products/${product.slug}`;
  return (
    <div className="group cursor-pointer">
      <div className="relative aspect-[3/4] overflow-hidden rounded-2xl md:rounded-[2.5rem] bg-olive-50 mb-3 md:mb-6 border border-slate-100 shadow-sm transition-all duration-700 hover:shadow-2xl hover:shadow-slate-200">
        <Link href={href} className="block w-full h-full relative">
          <Image src={img} alt={product.title} fill priority={priority} loading={priority ? undefined : "eager"} sizes="(max-width: 768px) 50vw, 25vw" className={`object-cover group-hover:scale-110 transition-transform duration-1000${outOfStock ? " opacity-70" : ""}`} />
        </Link>
        {outOfStock && onNotify ? (
          /* Stokta olmayan (numara filtresi) — kalıcı aksiyonlar: Haber Ver + İncele. Yalnız bilgisayarda:
             mobilde fotoğraf kapanmasın, düğme fotoğrafın altında (kullanıcı 2026-11-16). Haber Ver düğmesi yeşil DEĞİL:
             yeşil = satın al; stokta olmayanın da yeşil olması kafa karıştırıyordu (kullanıcı 2026-11-21) */
          <div className="absolute bottom-2.5 md:bottom-5 left-1/2 -translate-x-1/2 w-[92%] md:w-[88%] hidden md:flex flex-col gap-1.5 md:gap-2">
            <button
              onClick={(e) => { e.preventDefault(); onNotify(product); }}
              className="h-10 md:h-12 rounded-xl md:rounded-2xl bg-white/95 border border-slate-300 text-slate-700 font-black text-[10px] md:text-xs uppercase tracking-wide md:tracking-widest flex items-center justify-center gap-1.5 md:gap-2 text-center leading-tight px-1 hover:bg-white active:scale-95 shadow-xl shadow-slate-900/10"
            >
              <Bell size={16} /> Stoğa Girince Haber Ver
            </button>
            <Link href={href}
              className="h-8 md:h-10 rounded-xl md:rounded-2xl glass text-slate-700 font-black text-[10px] md:text-[11px] uppercase tracking-wide md:tracking-widest flex items-center justify-center gap-1.5 md:gap-2 hover:bg-white active:scale-95">
              <Search size={14} /> İncele
            </Link>
          </div>
        ) : canQuickBuy && onQuickBuy ? (
          /* Stokta (numara filtresi) — Hemen Sipariş Ver (birincil) + İncele (ikincil) — yalnız bilgisayarda */
          <div className="absolute bottom-2.5 md:bottom-5 left-1/2 -translate-x-1/2 w-[92%] md:w-[88%] hidden md:flex flex-col gap-1.5 md:gap-2">
            <button
              onClick={(e) => { e.preventDefault(); onQuickBuy(product); }}
              className="h-10 md:h-12 rounded-xl md:rounded-2xl bg-olive-600 text-white font-black text-[10px] md:text-xs uppercase tracking-wide md:tracking-widest flex items-center justify-center gap-1.5 md:gap-2 text-center leading-tight px-1 hover:bg-olive-700 active:scale-95 shadow-xl shadow-olive-900/10"
            >
              <ShoppingBag size={16} /> Hemen Sipariş Ver
            </button>
            <Link href={href}
              className="h-8 md:h-10 rounded-xl md:rounded-2xl glass text-slate-700 font-black text-[10px] md:text-[11px] uppercase tracking-wide md:tracking-widest flex items-center justify-center gap-1.5 md:gap-2 hover:bg-white active:scale-95">
              <Search size={14} /> İncele
            </Link>
          </div>
        ) : (
          <Link href={href}
            className="absolute bottom-2.5 md:bottom-6 left-1/2 -translate-x-1/2 w-[90%] md:w-[85%] h-10 md:h-14 glass rounded-xl md:rounded-2xl text-slate-900 font-black text-[11px] md:text-xs uppercase tracking-wide md:tracking-widest transition-all hidden md:flex items-center justify-center gap-2 hover:bg-olive-600 hover:text-white hover:border-olive-600 active:scale-95 shadow-xl opacity-100 translate-y-0 md:opacity-0 md:translate-y-4 md:group-hover:opacity-100 md:group-hover:translate-y-0">
            <Search size={18} /> İNCELE
          </Link>
        )}
        <div className="absolute top-2.5 left-2.5 md:top-6 md:left-6 flex flex-col items-start gap-1 md:gap-2">
          {/* Marka etiketi kalktı: marka başlıkta yeşil yazıyor (kullanıcı 2026-12-01) */}
          {hasGift && (
            <span className="px-2 md:px-3 py-0.5 md:py-1 bg-amber-400 text-slate-900 text-[9px] font-black uppercase tracking-widest rounded-full shadow-lg">🎁 Hediyeli</span>
          )}
          {!hideFreeBadge && qualifiesFreeShipping(minPrice, freeOver) && (
            <span className="px-2 md:px-3 py-0.5 md:py-1 bg-olive-600 text-white text-[9px] font-black uppercase tracking-widest rounded-full shadow-lg shadow-olive-100">Ücretsiz Kargo</span>
          )}
        </div>
      </div>
      {/* Mobil: düğme fotoğrafın hemen altında (fotoğrafa dokunmak ürünü açar; "İncele" yok) — kullanıcı 2026-11-16 */}
      {outOfStock && onNotify ? (
        <button onClick={() => onNotify(product)}
          className="md:hidden w-full h-10 mb-3 rounded-xl bg-white border border-slate-300 text-slate-600 font-black text-[11px] uppercase tracking-wide flex items-center justify-center gap-1.5 active:scale-95">
          <Bell size={15} /> Gelince haber ver
        </button>
      ) : canQuickBuy && onQuickBuy ? (
        <button onClick={() => onQuickBuy(product)}
          className="md:hidden w-full h-10 mb-3 rounded-xl bg-olive-600 text-white font-black text-[11px] uppercase tracking-wide flex items-center justify-center gap-1.5 active:scale-95">
          <ShoppingBag size={15} /> Sipariş ver
        </button>
      ) : null}
      <div className="space-y-1 px-1 md:px-2">
        <p className="text-[10px] text-slate-400 font-black uppercase tracking-[0.1em]">{categoryName ?? ""}</p>
        <Link href={href} title={product.title}>
          <h3 data-card-title className="text-[14px] leading-snug md:text-lg md:leading-normal font-extrabold text-slate-900 group-hover:text-olive-600 transition-colors tracking-tight">
            {tp.brand && <span className="text-olive-600 uppercase">{tp.brand} </span>}{tp.model}
          </h3>
        </Link>
        {tp.color && (
          <p data-card-color title={dotTitle} className="flex items-center gap-1.5 text-xs md:text-sm text-slate-600">
            {dots.map((c, i) => { const h = colorHex(c); return h ? <span key={i} aria-hidden className="w-3 h-3 rounded-full border border-slate-300 shrink-0" style={{ background: h }} /> : null; })}
            <span>{tp.color}</span>
          </p>
        )}
        {product.rating?.count > 0 && (
          // Model puanı (mağaza sayfası attachRatings: aynı modelin bütün renkleri)
          <p data-card-rating className="flex items-center gap-1 text-xs md:text-sm text-slate-600" title={`${product.rating.count} değerlendirme`}>
            <span className="flex" aria-hidden>
              {[1, 2, 3, 4, 5].map((i) => (
                <Star key={i} size={13} className={i <= Math.round(product.rating.avg) ? "fill-amber-400 text-amber-400" : "fill-slate-200 text-slate-200"} />
              ))}
            </span>
            <span className="font-bold text-slate-800">{product.rating.avg.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>
            <span className="text-slate-500">({product.rating.count})</span>
            <span className="sr-only">{product.rating.count} değerlendirme</span>
          </p>
        )}
        <p className="font-black text-lg md:text-2xl text-olive-600 italic tracking-tighter">{priceText}</p>
      </div>
    </div>
  );
}


export default function SizeFilterGrid({ products: cachedProducts, categoryName, freeOver = null, segment, hideFreeBadge = false, initialCat = null, initialBrand = null }: {
  products: any[]; categoryName?: string; freeOver?: number | null;
  hideFreeBadge?: boolean; // üstte "Ücretsiz Kargo" şeridi var (her ürün ücretsiz kargolu)
  initialCat?: string | null;   // kısa adres /magaza/yetiskin-ayakkabi → bu kategori (adresi) seçili açılır (src/lib/store-alias.ts)
  initialBrand?: string | null; // kısa adres /magaza/dodura → bu marka seçili açılır
  segment?: Segment; // segment mağazası: önce numara, sonra kategori; numara segment başına hatırlanır
}) {
  // Sayfa ISR ile önbellekli → stok birkaç dk eski olabilir. Açılışta ve sekmeye
  // dönüşte varyant stokları DB'den okunup ürünlerin üstüne yazılır; böylece numara
  // filtresi "stokta" / "stokta değil" ayrımını güncel stokla yapar.
  const [liveVariants, setLiveVariants] = useState<Map<string, number> | null>(null);
  // Hediye kuralı tetikleyen kategoriler → kartta "Hediyeli" rozeti — YALNIZ hediye stoktaysa (ürün sayfasındaki
  // hediye kutusuyla aynı kural, src/lib/gift-stock.ts; rozet vardı ama sayfada hediye yoktu — kullanıcı 2026-11-29)
  const [giftCats, setGiftCats] = useState<Set<string>>(new Set());
  useEffect(() => {
    (supabase as any).from("free_gift_rules")
      .select("trigger_category_id, gift_product:products!gift_product_id(has_variants, stock, product_variants(stock))")
      .eq("is_active", true)
      .or(`valid_until.is.null,valid_until.gte.${new Date().toISOString().slice(0, 10)}`) // sepetteki kuralla aynı (süresi geçen kural)
      .then(({ data }: any) => setGiftCats(giftBadgeCategories((data as any[]) ?? [])));
  }, []);
  const [stockMsg, setStockMsg] = useState<string | null>(null);
  const productIdsKey = cachedProducts.map((p) => p.id).join(",");
  useEffect(() => {
    let active = true;
    const refresh = () =>
      fetchLiveStocks(cachedProducts.map((p) => p.id))
        .then((s) => { if (active) setLiveVariants(s.variants); })
        .catch(() => {});
    refresh();
    const onShow = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("pageshow", onShow);
    return () => { active = false; document.removeEventListener("visibilitychange", onShow); window.removeEventListener("pageshow", onShow); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productIdsKey]);
  // Satışa kapalı numaralar (varyantın "Aktif"i) mağazada hiç yok sayılır: numara süzgeci, stok ayrımı,
  // hızlı sipariş ve en düşük fiyat yalnız açık numaralardan (ürün sayfası da aynı kuralı uygular)
  const products = useMemo(() => cachedProducts.map((p) => ({
    ...p,
    product_variants: (p.product_variants ?? [])
      .filter((v: any) => v.is_active !== false)
      .map((v: any) => (liveVariants?.has(v.id) ? { ...v, stock: liveVariants.get(v.id) } : v)),
  }))
    // Segment mağazası: "Hepsi" listesi kategori sırasıyla (kışın önce botlar — kullanıcı 2026-11-16); kategori içinde sıra aynı
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (segment ? Number(a.p.categories?.sort_order ?? 100) - Number(b.p.categories?.sort_order ?? 100) : 0) || a.i - b.i)
    .map(({ p }) => p), [cachedProducts, liveVariants, segment]);

  const [size, setSize] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | "size" | "brand">(null); // mobil süzgeç paneli (segment mağazası)
  // Kategoriler çoklu seçim (kullanıcı 2026-12-01: "Ayakkabı-Bot-Babet seçili gelsin, müşteri tıklayarak değiştirsin").
  // null = hepsi seçili. Hepsi seçiliyken dokunulan kategori TEK başına seçilir (müşteri "Bot"a dokununca bot görmek ister);
  // sonra dokunuşlar ekler / çıkarır; hepsi seçilince ya da hiçbiri kalmayınca yine "hepsi".
  const [catSel, setCatSel] = useState<string[] | null>(() => {
    if (!initialCat) return null;
    const ids = [...new Set(cachedProducts.filter((p: any) => p.categories?.slug === initialCat).map((p: any) => p.categories.id as string))];
    return ids.length ? ids : null;
  });
  const [brand, setBrand] = useState<string | null>(initialBrand ?? null); // seçili marka slug'ı
  // "Haber Ver" modalı hedefi (stokta olmayan kart tıklanınca)
  const [notifyTarget, setNotifyTarget] = useState<{ productId: string; productTitle: string; variantId?: string; variantName?: string } | null>(null);

  const router = useRouter();
  const { addItem, checkGiftRules } = useCartStore();

  // "Hemen Sipariş Ver" — seçili numaranın stoktaki varyantını sepete at, /sepet'e git
  async function quickBuy(product: any) {
    const v = (product.product_variants ?? []).find((x: any) => isSizeVariant(x) && sizeValue(x) === size && Number(x.stock ?? 0) > 0);
    if (!v) { router.push(`/products/${product.slug}?beden=${encodeURIComponent(size ?? "")}`); return; }
    // Sepete atmadan önce güncel stok: tükendiyse kartı "stokta değil"e taşı + uyar
    setStockMsg(null);
    const live = await fetchItemStock(product.id, v.id);
    const inCart = useCartStore.getState().items.find((i) => i.id === `var_${v.id}`)?.quantity ?? 0;
    if (live !== null) {
      setLiveVariants((prev) => new Map(prev ?? []).set(v.id, live));
      if (live - inCart <= 0) {
        setStockMsg(live <= 0
          ? `${product.title} — ${sizeValue(v)} numara az önce tükendi. Stoğa girince haber verebiliriz.`
          : `${product.title} — ${sizeValue(v)} numaranın stoktaki son ${live} adedi zaten sepetinde.`);
        return;
      }
    }
    const price = Number(v.price) || getMinPrice(product) || product.price || 0;
    addItem({
      id: `var_${v.id}`,
      product_id: product.id,
      variant_id: v.id,
      title: product.title,
      image: product.images?.[0] ?? product.image_url ?? FALLBACK_IMG,
      price,
      quantity: 1,
      stock: live ?? Number(v.stock ?? 0),
      variant_name: sizeValue(v),
      category_id: product.categories?.id,
    });
    track("quick_buy", { product_id: product.id, variant_id: v.id, size: sizeValue(v), price });
    // Ödül/bedelsiz ürün kuralları — ürün sayfasıyla aynı tetikleme
    if (product.categories?.id) {
      try { const { data: { user } } = await supabase.auth.getUser(); await checkGiftRules(product.categories.id, `var_${v.id}`, user?.id); } catch { /* kritik değil */ }
    }
    router.push("/sepet");
  }

  // Stokta olmayan bir kart için "Haber Ver" — o numaranın varyantını bulup modalı aç
  function openNotify(product: any) {
    const v = (product.product_variants ?? []).find((x: any) => isSizeVariant(x) && sizeValue(x) === size);
    setNotifyTarget({
      productId: product.id,
      productTitle: product.title,
      variantId: v?.id,
      variantName: v ? sizeValue(v) : (size ?? undefined),
    });
  }

  // URL'de ?kategori=<slug> varsa (ör. funnel'dan gelen) o kategori önseçili
  // açılır — kullanıcı yine tüm kategoriler arasında gezebilir. Hydration
  // uyuşmazlığı olmasın diye mount sonrası uygulanır.
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("kategori");
    if (!slug) return;
    const match = products.find((p: any) => p.categories?.slug === slug);
    if (match?.categories?.id) setCatSel([match.categories.id]);
  }, [products]);

  // ?marka=<slug> varsa o marka önseçili açılır (kategori ile aynı mantık)
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("marka");
    if (slug && products.some((p: any) => p.brands?.slug === slug)) setBrand(slug);
  }, [products]);

  // BAĞIMLI SÜZGEÇLER (sıra: Kategori → Marka → Numara). Her satır yalnız ürünü olan seçenekleri gösterir:
  // Attipas seçiliyken yalnız İlkadım kategorisi, Ayakkabı seçiliyken yalnız Dodura… Geçersiz kalan seçim
  // (ör. 40 numara İlkadım'da yok) "Hepsi" sayılır — durum sıfırlamak yerine etkin değer türetilir.
  // Kategoriler panelde verilen sırayla (categories.sort_order — kullanıcı 2026-11-16, mevsime göre), sonra ada göre
  const listOf = (ps: any[], key: "categories" | "brands") => {
    const m = new Map<string, { name: string; sort: number }>();
    for (const p of ps) {
      const x = p[key];
      const k = key === "categories" ? x?.id : x?.slug;
      if (k && x?.name) m.set(k, { name: x.name, sort: Number(x.sort_order ?? 100) });
    }
    return [...m.entries()].map(([id, v]) => ({ id, name: v.name, sort: v.sort }))
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, "tr"));
  };
  // Segment mağazasında sıra Numara → Kategori: numara listesi kategoriden bağımsız, kategoriler seçili numarası
  // olan ürünlerden (numarasız aksesuar numara seçiliyken yok — kullanıcı 2026-11-21). Genel listede eski sıra.
  const sizeFirst = !!segment;
  const sizeValues = (ps: any[]) => {
    const set = new Set<string>();
    for (const p of ps) for (const v of p.product_variants ?? []) if (isSizeVariant(v)) { const s = sizeValue(v); if (s) set.add(s); }
    return [...set].sort(compareVariantValues);
  };
  const sizesFirst = useMemo(() => (sizeFirst ? sizeValues(products.filter((p) => !brand || p.brands?.slug === brand)) : []), [products, brand, sizeFirst]);
  const sizeFirstEff = sizeFirst && size && sizesFirst.includes(size) ? size : null;
  const cats = useMemo(() => listOf(products.filter((p) => (!brand || p.brands?.slug === brand)
    && (!sizeFirstEff || (p.product_variants ?? []).some((v: any) => isSizeVariant(v) && sizeValue(v) === sizeFirstEff))), "categories"),
  [products, brand, sizeFirstEff]);
  const effSel = useMemo(() => { const v = (catSel ?? []).filter((id) => cats.some((c) => c.id === id)); return v.length && v.length < cats.length ? v : null; }, [catSel, cats]);
  const inCat = (p: any) => !effSel || effSel.includes(p.categories?.id);
  function toggleCat(id: string, name: string) {
    const cur = effSel;
    let next: string[] | null;
    if (!cur) next = [id];
    else if (cur.includes(id)) next = cur.filter((x) => x !== id);
    else next = [...cur, id];
    setCatSel(next && next.length && next.length < cats.length ? next : null);
    track("category_click", { category_id: id, category: name });
  }
  // Numara seçiliyken markalar yalnız o numarası olan ürünlerden (kullanıcı 2026-12-01: 42 seçince "YeriHisset" markası çıkıyordu;
  // numarasız aksesuar numara seçiliyken listelenmiyor — 2026-11-21 kararı, marka da aynı)
  const brands = useMemo(() => listOf(products.filter((p) => inCat(p) && (!sizeFirstEff || (p.product_variants ?? []).some((v: any) => isSizeVariant(v) && sizeValue(v) === sizeFirstEff))), "brands"),
    [products, effSel, sizeFirstEff]); // eslint-disable-line react-hooks/exhaustive-deps
  const effBrand = brand && brands.some((b) => b.id === brand) ? brand : null;
  const showCatFilter = cats.length >= 2;
  const showBrandFilter = brands.length >= 2 || !!effBrand;

  const base = useMemo(
    () => products.filter((p) =>
      (!effBrand || p.brands?.slug === effBrand) && inCat(p)),
    [products, effSel, effBrand] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Mevcut numaralar (genel listede kategori + marka süzgecinden sonra; segmentte kategoriden bağımsız)
  const sizes = useMemo(() => (sizeFirst ? sizesFirst : sizeValues(base)), [base, sizeFirst, sizesFirst]);
  const effSize = size && sizes.includes(size) ? size : null;

  // Segment: son seçilen segmenti ve bu segmentte seçilen numarayı hatırla (yetişkin 40, çocuk 21,5 ayrı)
  useEffect(() => {
    if (!segment) return;
    try {
      localStorage.setItem(LAST_SEGMENT_KEY, segment);
      const sp = new URLSearchParams(window.location.search);
      // "Doğru numarayı bul" numara + tablodaki ikinci adını (numara_alt) gönderir: ürün numaralarında hangisi yazıyorsa o seçilir
      const nz = (s: unknown) => String(s ?? "").trim().replace(",", ".").toLocaleUpperCase("tr-TR");
      const want = [sp.get("numara"), sp.get("numara_alt")].filter(Boolean) as string[];
      const q = want.length ? (sizesFirst.find((s) => want.some((w) => nz(w) === nz(s))) ?? want[0]) : null;
      const saved = q || localStorage.getItem(`yh-size-${segment}`);
      if (saved) setSize(saved); // eslint-disable-line react-hooks/set-state-in-effect
    } catch { /* tarayıcı depolaması kapalı */ }
  }, [segment]); // eslint-disable-line react-hooks/exhaustive-deps -- adresteki numara sayfa açılışında bir kez okunur
  function pickSize(s: string | null) {
    setSize(s);
    if (segment) { try { if (s) localStorage.setItem(`yh-size-${segment}`, s); else localStorage.removeItem(`yh-size-${segment}`); } catch { /* yok */ } }
    if (s) track("size_filter", { size: s, category: categoryName, segment });
  }

  // Seçilen numaraya göre ayrım (kategori süzgecinden sonra)
  const { inStock, outStock } = useMemo(() => {
    if (!effSize) return { inStock: base, outStock: [] as any[] };
    const inS: any[] = [];
    const outS: any[] = [];
    for (const p of base) {
      const sizeVars = (p.product_variants ?? []).filter((v: any) => isSizeVariant(v) && sizeValue(v) === effSize);
      // Bu numarası olmayan ürün gizlenir — numarasız ürün (aksesuar, ör. Denge Barı) da: "40 numara" başlığı altında
      // görünmesi hata gibi duruyordu (kullanıcı 2026-11-21). Aksesuarlar "Tüm numaralar"da görünür.
      if (sizeVars.length === 0) continue;
      const hasStock = sizeVars.some((v: any) => Number(v.stock ?? 0) > 0);
      (hasStock ? inS : outS).push(p);
    }
    return { inStock: inS, outStock: outS };
  }, [base, effSize]);

  // Segment mağazasında mobil: üç satır yerine TEK satır düğme (Numara / Kategori / Marka) + alttan açılan panel
  // (kullanıcı 2026-11-16); satırlar yalnız bilgisayarda. Kategori / marka sayfalarında düzen aynı.
  const rowCls = `${sizeFirst ? "hidden md:flex" : "flex"} items-center gap-2 overflow-x-auto md:flex-wrap md:overflow-visible -mx-4 px-4 md:mx-0 md:px-0 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`;
  const brandName = brands.find((x) => x.id === effBrand)?.name;
  const optCls = (on: boolean) => `rounded-xl border-2 font-bold transition-all active:scale-95 ${on ? "border-olive-600 bg-olive-600 text-white" : "border-slate-200 text-slate-700"}`;
  const barBtn = (on: boolean) => `flex-1 min-w-0 h-11 px-2 rounded-xl text-[13px] font-bold flex items-center justify-center gap-1 border-2 bg-white ${on ? "border-olive-600 text-olive-700" : "border-slate-200 text-slate-700"}`;
  const catChip = (on: boolean) => `shrink-0 px-4 h-9 rounded-xl text-sm font-bold border-2 transition-all active:scale-95 ${on ? "border-olive-600 bg-olive-600 text-white" : "border-slate-200 bg-white text-slate-500 hover:border-olive-300"}`;
  const catChips = cats.map((c) => (
    <button key={c.id} type="button" data-cat-chip aria-pressed={!effSel || effSel.includes(c.id)}
      onClick={() => toggleCat(c.id, c.name)} className={catChip(!effSel || effSel.includes(c.id))}>{c.name}</button>
  ));
  const mobileBar = sizeFirst && (sizes.length > 0 || showCatFilter || showBrandFilter) ? (
    <div className="md:hidden space-y-2">
    <div className="md:hidden flex gap-2">
      {sizes.length > 0 && (
        // Numara en önemli seçim: seçilmemişken yeşil ve belirgin, seçilince "Numara: 42"
        <button type="button" onClick={() => setSheet("size")}
          className={`${effSize ? barBtn(true) : "h-11 px-2 rounded-xl text-[13px] font-bold flex items-center justify-center gap-1 border-2 border-olive-600 bg-olive-600 text-white"} !flex-none shrink-0`}>
          <span className="truncate">{effSize ? `Numara: ${effSize}` : "Numaranı seç"}</span><ChevronDown size={16} className="shrink-0" />
        </button>
      )}
      {showBrandFilter && (
        <button type="button" onClick={() => setSheet("brand")} className={barBtn(!!effBrand)}>
          <span className="truncate">{brandName || "Marka"}</span><ChevronDown size={16} className="shrink-0" />
        </button>
      )}
    </div>
    {showCatFilter && <div data-cat-chips className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{catChips}</div>}
    </div>
  ) : null;
  const mobileSheet = sheet ? (
    <div className="md:hidden fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={sheet === "size" ? "Numara seç" : "Marka seç"}>
      <button type="button" aria-label="Kapat" className="absolute inset-0 bg-black/40" onClick={() => setSheet(null)} />
      <div className="absolute inset-x-0 bottom-0 bg-white rounded-t-3xl px-5 pt-5 max-h-[80vh] overflow-y-auto" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 20px)" }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-black text-slate-900">{sheet === "size" ? "Numaranı seç" : "Marka"}</h2>
          <button type="button" aria-label="Kapat" onClick={() => setSheet(null)} className="p-1 text-slate-500"><X size={22} /></button>
        </div>
        {sheet === "size" ? (
          <>
            <div className="grid grid-cols-5 gap-2">
              {sizes.map((s) => (
                <button key={s} type="button" onClick={() => { pickSize(s); setSheet(null); }} className={`h-12 text-base ${optCls(effSize === s)}`}>{s}</button>
              ))}
            </div>
            <button type="button" onClick={() => { pickSize(null); setSheet(null); }} className={`mt-3 w-full h-12 text-sm ${optCls(effSize === null)}`}>Tüm numaralar</button>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => { setBrand(null); setSheet(null); }}
              className={`h-12 px-4 text-left text-sm ${optCls(effBrand === null)}`}>Hepsi</button>
            {brands.map((x) => (
              <button key={x.id} type="button"
                onClick={() => { setBrand(x.id); track("brand_click", { brand: x.id, source: "filter" }); setSheet(null); }}
                className={`h-12 px-4 text-left text-sm ${optCls(effBrand === x.id)}`}>{x.name}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  ) : null;

  // Numara satırı: segment mağazasında en üstte, genel listede marka satırından sonra
  const sizeRow = (
    <>
    {sizes.length > 0 && (
        <div className={rowCls}>
          <span className="text-xs font-black uppercase tracking-widest text-slate-400 mr-1 shrink-0">Numara:</span>
          <button
            onClick={() => pickSize(null)}
            className={`shrink-0 px-3 h-9 rounded-xl text-sm font-bold border-2 transition-all ${effSize === null ? "border-olive-600 bg-olive-600 text-white" : "border-slate-200 text-slate-600 hover:border-olive-300"}`}
          >
            Hepsi
          </button>
          {sizes.map((s) => (
            <button
              key={s}
              onClick={() => pickSize(s)}
              className={`shrink-0 min-w-[44px] h-9 px-2 rounded-xl text-sm font-bold border-2 transition-all ${effSize === s ? "border-olive-600 bg-olive-600 text-white" : "border-slate-200 text-slate-700 hover:border-olive-300"}`}
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </>
  );

  // Telefon: 2 sütun (ziyaretçilerin ~%94'ü mobil — ilk ekranda ürün görünsün)
  const gridCls = "grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-8 sm:gap-x-6 md:gap-x-8 md:gap-y-16";

  return (
    <div className="space-y-4 md:space-y-8">
      {mobileBar}
      {mobileSheet}
      {sizeFirst && sizeRow}
      {/* Kategori filtresi (en üstte) — seçili markada ürünü olan kategoriler */}
      {showCatFilter && (
        <div className={rowCls}>
          <span className="text-xs font-black uppercase tracking-widest text-slate-400 mr-1 shrink-0">Kategori:</span>
          {catChips}
        </div>
      )}

      {/* Marka filtresi (kategoriden sonra) — seçili kategoride tek marka varsa gizli */}
      {showBrandFilter && (
        <div className={rowCls}>
          <span className="text-xs font-black uppercase tracking-widest text-slate-400 mr-1 shrink-0">Marka:</span>
          <button
            onClick={() => setBrand(null)}
            className={`shrink-0 px-4 h-9 rounded-xl text-sm font-bold border-2 transition-all ${effBrand === null ? "border-olive-600 bg-olive-600 text-white" : "border-slate-200 text-slate-600 hover:border-olive-300"}`}
          >
            Hepsi
          </button>
          {brands.map((b) => (
            <button
              key={b.id}
              onClick={() => {
                setBrand((prev) => (prev === b.id ? null : b.id));
                track("brand_click", { brand: b.id, source: "filter" });
              }}
              className={`shrink-0 px-4 h-9 rounded-xl text-sm font-bold border-2 transition-all ${effBrand === b.id ? "border-olive-600 bg-olive-600 text-white" : "border-slate-200 text-slate-700 hover:border-olive-300"}`}
            >
              {b.name}
            </button>
          ))}
        </div>
      )}

      {!sizeFirst && sizeRow}


      {/* Sonuç */}
      {!effSize ? (
        base.length === 0 ? (
          <div className="text-center py-20 text-slate-400">Bu kategoride henüz ürün bulunmuyor.</div>
        ) : (
          <div className={gridCls}>
            {base.map((p, i) => <ProductCard key={p.id} hideFreeBadge={hideFreeBadge} freeOver={freeOver} hasGift={giftCats.has(p.categories?.id)} product={p} categoryName={categoryName} size={effSize} priority={i < 4} />)}
          </div>
        )
      ) : (
        <div className="space-y-12">
          {/* Stokta olanlar */}
          <div>
            <div className="flex items-center gap-2 mb-6">
              <span className="w-2.5 h-2.5 rounded-full bg-green-500" />
              <h2 className="text-lg font-black text-slate-900 uppercase italic">{effSize} Numara — Stokta ({inStock.length})</h2>
            </div>
            {inStock.length === 0 ? (
              <p className="text-slate-400 text-sm py-4">Bu numarada stokta ürün yok.</p>
            ) : (
              <div className={gridCls}>{inStock.map((p, i) => <ProductCard key={p.id} hideFreeBadge={hideFreeBadge} freeOver={freeOver} hasGift={giftCats.has(p.categories?.id)} product={p} categoryName={categoryName} size={effSize} canQuickBuy onQuickBuy={quickBuy} priority={i < 4} />)}</div>
            )}
          </div>

          {/* Stokta olmayanlar */}
          {outStock.length > 0 && (
            <div className="pt-4 border-t border-dashed border-slate-200">
              <div className="flex items-center gap-2 mb-6">
                <PackageX size={16} className="text-slate-400" />
                <h2 className="text-lg font-black text-slate-400 uppercase italic">{effSize} Numara — Şu An Stokta Değil ({outStock.length})</h2>
              </div>
              <div className={gridCls}>
                {outStock.map((p) => <ProductCard key={p.id} hideFreeBadge={hideFreeBadge} freeOver={freeOver} hasGift={giftCats.has(p.categories?.id)} product={p} categoryName={categoryName} size={effSize} outOfStock onNotify={openNotify} />)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stok uyarısı (hızlı satın almada ürün az önce tükendiyse) */}
      {stockMsg && (
        <div className="fixed bottom-24 md:bottom-8 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md flex items-start gap-3 p-4 bg-white border-2 border-red-200 rounded-2xl shadow-2xl text-sm font-bold text-red-700">
          <PackageX size={18} className="shrink-0 mt-0.5" />
          <span className="flex-1">{stockMsg}</span>
          <button onClick={() => setStockMsg(null)} className="text-slate-400 hover:text-slate-700 font-black" aria-label="Kapat">✕</button>
        </div>
      )}

      {/* Stoğa girince haber ver — kart üstünden açılır */}
      <StockNotifyModal
        open={!!notifyTarget}
        onClose={() => setNotifyTarget(null)}
        onSuccess={() => setNotifyTarget(null)}
        productId={notifyTarget?.productId ?? ""}
        productTitle={notifyTarget?.productTitle ?? ""}
        variantId={notifyTarget?.variantId}
        variantName={notifyTarget?.variantName}
      />
    </div>
  );
}
