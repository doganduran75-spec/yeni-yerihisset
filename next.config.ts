import type { NextConfig } from "next";
import { readFileSync } from "node:fs";

// SÜRÜM KİMLİĞİ (kullanıcı 2026-11-18: deploy'dan önce açık kalan sekme "Failed to load chunk" ile çöktü). Build ve çalışan
// süreçler AYNI kimliği görmeli: scripts/deploy.sh build'den önce .deployment-id dosyasına commit kimliğini yazar; hem
// "next build" hem pm2'nin başlattığı "next start" (yeniden başlatmalar dahil) bu dosyayı okur — pm2 ortam değişkenini
// süreçlere taşımadığı için yalnız NEXT_DEPLOYMENT_ID yetmedi. Kimlik varsa sayfa <html data-dpl-id> taşır; tarayıcıdaki
// eski sürüm gezinmede tam sayfa yenilenir.
const DEPLOYMENT_ID = (() => {
  if (process.env.NEXT_DEPLOYMENT_ID) return process.env.NEXT_DEPLOYMENT_ID;
  try { return readFileSync(".deployment-id", "utf8").trim() || undefined; } catch { return undefined; }
})();

// ─── Content-Security-Policy ───────────────────────────────────────────────
// Tarayıcıya "bu site yalnız şu kaynaklardan script/bağlantı/görsel yükler"
// der. Bir XSS açığı çıksa bile saldırganın kendi sunucusundan script
// çekmesini ve çalınan oturumu kendi sunucusuna GÖNDERMESİNİ (connect-src,
// img-src) engeller — oturum localStorage'da tutulduğu için önemli.
// Not: Next.js'in kendi satır içi script'leri için 'unsafe-inline' gerekir
// (nonce'lu CSP statik/ISR sayfaları dinamikleştirir). Yeni bir dış servis
// eklenirse (ör. harita, chat) buraya eklenmeli; yoksa tarayıcı engeller.
const SUPABASE_ORIGIN = (() => {
  try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").origin; } catch { return ""; }
})();
const SUPABASE_WS = SUPABASE_ORIGIN.replace(/^https:/, "wss:");
const IYZICO = "https://*.iyzipay.com";
// Meta Pixel (yalnız çerez onayıyla yüklenir — src/components/MarketingTags.tsx)
const META = "https://connect.facebook.net https://www.facebook.com";
// Google Ads satış ölçümü (kullanıcı 2026-12-04: AW-468636099 istekleri pagead2.googlesyndication.com'a gidiyor, CSP engelliyordu →
// dönüşüm Ads'e hiç ulaşmıyordu). Google'ın Ads CSP listesi; yalnız pazarlama izniyle yüklenir (src/components/GoogleAnalytics.tsx)
const GADS = "https://www.googleadservices.com https://googleads.g.doubleclick.net https://*.doubleclick.net https://pagead2.googlesyndication.com https://www.google.com https://www.google.com.tr";
const CSP = [
  "default-src 'self'",
  // Google Analytics 4: Google'ın önerdiği CSP listesi (support.google.com/tagmanager → CSP)
  `script-src 'self' 'unsafe-inline' https://*.googletagmanager.com ${GADS} https://connect.facebook.net ${IYZICO}`,
  `style-src 'self' 'unsafe-inline' ${IYZICO}`,
  `img-src 'self' data: blob: ${SUPABASE_ORIGIN} https://ewnuurgmxhksbjixbian.supabase.co https://images.unsplash.com https://img.youtube.com https://*.google-analytics.com https://*.googletagmanager.com ${GADS} https://www.facebook.com ${IYZICO}`,
  `font-src 'self' data: ${IYZICO}`,
  `connect-src 'self' ${SUPABASE_ORIGIN} ${SUPABASE_WS} https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com ${GADS} ${META} ${IYZICO}`,
  `media-src 'self' blob: ${SUPABASE_ORIGIN}`,
  `frame-src 'self' ${IYZICO} https://www.youtube.com https://www.youtube-nocookie.com https://*.doubleclick.net https://www.googletagmanager.com`,
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https:",
  "upgrade-insecure-requests",
].join("; ");

const nextConfig: NextConfig = {
  // SEO (kullanıcı 2026-12-03, Search Console: 96 ürün adresi ?variant=… "standart sayfa olmadan kopya"): ürün sayfasının
  // canonical / robots etiketleri generateMetadata ile AKIŞLA <body>'ye düşüyordu (Next varsayılanı Googlebot'a da akış verir).
  // Hepsi <head>'de gelsin: akış kapalı. Ürün / mağaza sayfaları ISR önbellekli olduğundan hız kaybı yok.
  htmlLimitedBots: /.*/,
  deploymentId: DEPLOYMENT_ID,
  // KESİNTİSİZ DEPLOY (2026-11-27): scripts/deploy.sh yeni sürümü site AÇIKKEN ayrı klasörde (NEXT_DIST_DIR=.next-build)
  // hazırlar, bitince .next ile yer değiştirir. Çalışan süreçlerde değişken yok → her zaman .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // ─── Sunucu-harici paketler ──────────────────────────────────────────────
  // iyzipay dinamik require() kullanıyor; Turbopack derleyemiyor.
  // Bunu bundle'a dahil etmeyip çalışma anında Node ile yükletiyoruz.
  serverExternalPackages: ["iyzipay"],

  // ─── Build: tip hataları derlemeyi DURDURUR ─────────────────────────────
  // (ignoreBuildErrors kaldırıldı; src/lib/database.types.ts self-host şemasından
  // üretildi). Migration ile tablo/kolon eklenince tipleri yenile:
  //   sunucu:  docker exec supabase-meta node -e "fetch('http://localhost:8080/generators/typescript?included_schemas=public').then(r=>r.text()).then(t=>process.stdout.write(t))" > /tmp/database.types.ts
  //   laptop:  scp root@SUNUCU:/tmp/database.types.ts src/lib/database.types.ts

  // ─── Görsel Optimizasyonu ────────────────────────────────────────────────
  // next/image bileşeni bu domain'lerden gelen görselleri optimize eder
  // (WebP/AVIF dönüşümü, srcset, lazy loading otomatik yapılır)
  images: {
    remotePatterns: [
      // Supabase Storage (self-host)
      {
        protocol: "https",
        hostname: "supabase.yerihisset.com",
        pathname: "/storage/v1/object/public/**",
      },
      // Supabase Storage (eski bulut — geçiş dönemi)
      {
        protocol: "https",
        hostname: "ewnuurgmxhksbjixbian.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      // Unsplash (placeholder görseller için)
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      // YouTube thumbnail (Bilgi Bankası video kapakları)
      {
        protocol: "https",
        hostname: "img.youtube.com",
      },
    ],
    // Yalnız WebP (kullanıcı 2026-11-23): AVIF ilk üretimde ~%50 daha yavaş — telefonda hikâye görseli gelmeden süre
    // doluyordu. Next de çoğu durumda WebP öneriyor; tüm güncel tarayıcılar destekler.
    formats: ["image/webp"],
    // Minimum TTL: 1 gün (optimize edilmiş görseller cache'lenir)
    minimumCacheTTL: 86400,
  },

  // ─── Yönlendirmeler ──────────────────────────────────────────────────────
  // Eski /cart adresi kalıcı olarak /sepet'e taşındı (eski link/bookmark bozulmasın)
  async redirects() {
    return [
      { source: "/cart", destination: "/sepet", permanent: true },
      // Mağaza /magaza'ya taşındı (eski WordPress'in Google'da dizinli adresi de /magaza/).
      // Yalnız liste sayfası; ürün detayları /products/<slug> olarak kalır.
      { source: "/products", destination: "/magaza", permanent: true },
      // "Barefoot nedir?" tek ana rehberde (Ayarlar › Sayfalar › barefoot-nedir): aynı soruyu cevaplayan eski yazı ve
      // eski WordPress adresleri buraya (birbirleriyle yarışmasınlar — docs/SEO-GEO-ANALIZ.md aşama 2)
      { source: "/bilgi-bankasi/barefoot-ayakkabi-nedir", destination: "/barefoot-nedir", permanent: true },
      { source: "/barefoot-ayakkabi-nedir", destination: "/barefoot-nedir", permanent: true },
      { source: "/neden-barefoot", destination: "/barefoot-nedir", permanent: true },
    ];
  },

  // ESKİ WORDPRESS ADRESLERİ (canlıya geçiş 2026-11-15): içeriden /eski-adres ucuna → orada hedef bulunup 301.
  // Liste ve kurallar: src/lib/legacy-redirect.ts (LEGACY_PAGES / LEGACY_POSTS ile AYNI tutulmalı — regresyon karşılaştırır).
  async rewrites() {
    const pages = "collection|hesabim|siparis-takibi|odeme-sayfasi|alisveris-sepeti|wishlist|affiliate-home|privacy-policy|gizlilik-politikasi|mesafeli-satis-sozlesmesi|terms-and-conditions|teslimat-ve-iade-sartlari|isbirligi-yapmak-ister-misiniz|lets-keep-in-touch|barefoot-toplulugu|sikca-sorulan-sorular|attipas-instagram|attipas-bakim-rehberi|attipas-markasi-hakkinda|attipas-olcu-rehberi-2|attipas-sikca-sorulan-sorular|category|tag";
    const posts = "neden-barefoot-ayakkabi-giymeliyiz|barefoot-ayakkabi-ozellikleri-zero-drop|cocuklarimizin-ayaklari-nasil-gelisiyor|dogru-is-icin-dogru-arac|postur-bozukluklari-ve-cozumleri|attipas-hakkinda-bilgi|barefoot-bir-ciplak-ayaklinin-ozgecmisi|blog-2-ciplak-ayakli-yurume-sebepleri|barefoot-ayakkabi-tabanlari-neden-ince|barefoot-ayakkabi-rehberi";
    return [
      { source: "/urun/:path*", destination: "/eski-adres/urun/:path*" },
      { source: "/urun-kategori/:path*", destination: "/eski-adres/urun-kategori/:path*" },
      { source: "/urun-etiketi/:path*", destination: "/eski-adres/urun-etiketi/:path*" },
      { source: `/:page(${pages})/:rest*`, destination: "/eski-adres/:page" },
      { source: `/:slug(${posts})`, destination: "/eski-adres/yazi/:slug" },
    ];
  },

  // ─── HTTP Güvenlik Başlıkları ────────────────────────────────────────────
  async headers() {
    return [
      {
        // Tüm sayfalara uygula
        source: "/(.*)",
        headers: [
          // Clickjacking koruması
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // Kaynak kısıtlaması (bkz. CSP açıklaması yukarıda)
          { key: "Content-Security-Policy", value: CSP },
          // Tarayıcı bu siteye 1 yıl boyunca YALNIZ HTTPS ile bağlansın
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          // Başka sitenin açtığı pencere bu sayfaya erişemesin (2026-12-03 site kontrolü); açılır pencereler (ödeme, giriş) çalışır.
          // COEP / CORP eklenmedi: Facebook / Google / iyzico kaynaklarını bozar.
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          // XSS koruması (modern tarayıcılar)
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Referrer bilgisi kontrolü
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // İzin politikası (gereksiz API'leri kapat)
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        // Public klasörü görselleri 1 gün cache
        source: "/(.*\\.(?:jpg|jpeg|png|gif|webp|avif|svg|ico))",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
    ];
  },

  // ─── X-Powered-By header'ını kaldır (güvenlik) ──────────────────────────
  poweredByHeader: false,
};

export default nextConfig;
