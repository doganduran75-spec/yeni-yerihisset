import type { Metadata } from "next";
import { TooltipProvider } from "@/components/ui/tooltip";
import PopupBanner from "@/components/PopupBanner";
import ScrollToTop from "@/components/ScrollToTop";
import VisitTracker from "@/components/VisitTracker";
import GlobalStructuredData from "@/components/GlobalStructuredData";
import GoogleAnalytics from "@/components/GoogleAnalytics";
import MarketingSetup from "@/components/MarketingSetup";
import MobileTabBar from "@/components/MobileTabBar";
import CampaignClaimBar from "@/components/CampaignClaim";
import CookieBanner from "@/components/CookieBanner";
import FormValidationMessages from "@/components/FormValidationMessages";
import AffiliateRefCapture from "@/components/AffiliateRefCapture";
import { SiteDialogHost } from "@/components/ui/site-dialog";
import "./fonts.css";
import "./globals.css";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "YeriHisset | Barefoot Ayakkabı — Yetişkin ve Çocuk",
    template: "%s | YeriHisset",
  },
  description:
    "Barefoot ayakkabı: geniş burun, sıfır topuk farkı, esnek ince taban. Yetişkinler için Dodura, ilk adımlar için Attipas. 14 gün içinde ücretsiz değişim ve iade.",
  keywords: ["barefoot ayakkabı", "çıplak ayak ayakkabı", "minimalist ayakkabı", "ilk adım ayakkabısı", "Attipas", "Dodura", "YeriHisset"],
  authors: [{ name: "YeriHisset" }],
  creator: "YeriHisset",
  publisher: "YeriHisset",
  openGraph: {
    type: "website",
    locale: "tr_TR",
    url: SITE_URL,
    siteName: "YeriHisset",
    title: "YeriHisset | Barefoot Ayakkabı — Yetişkin ve Çocuk",
    description:
      "Barefoot ayakkabı: geniş burun, sıfır topuk farkı, esnek ince taban. 14 gün içinde ücretsiz değişim ve iade.",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "YeriHisset",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "YeriHisset | Barefoot Ayakkabı — Yetişkin ve Çocuk",
    description:
      "Barefoot ayakkabı: geniş burun, sıfır topuk farkı, esnek ince taban. 14 gün içinde ücretsiz değişim ve iade.",
    images: ["/opengraph-image"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  // canonical burada YOK: kök düzende tanımlanınca kendi canonical'ı olmayan her alt sayfaya miras kalıp
  // "asıl sayfam ana sayfa" diyordu (ör. /barefoot-nedir dizinden düşerdi). Her sayfa kendi canonical'ını verir.
  // Google Search Console doğrulaması — token'ı env'e koy (NEXT_PUBLIC_GSC_VERIFICATION).
  // Yoksa hiçbir şey render edilmez.
  ...(process.env.NEXT_PUBLIC_GSC_VERIFICATION
    ? { verification: { google: process.env.NEXT_PUBLIC_GSC_VERIFICATION } }
    : {}),
  // Staging'i arama motorlarından gizle: sunucuda NEXT_PUBLIC_NOINDEX=true iken
  // tüm site noindex olur. Canlıda bu env KALDIRILIR → normal indekslenir.
  ...(process.env.NEXT_PUBLIC_NOINDEX === "true"
    ? { robots: { index: false, follow: false } }
    : {}),
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr" className="antialiased" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        {/* Dönen kapak görseli: her açılışta 0–5 arası sıra (src/components/RotatingCover.tsx) — boyamadan önce yazılır */}
        <script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.setAttribute('data-cv',String(Math.floor(Math.random()*6)))}catch(e){}" }} />
        {/* ÇEVİRİ / EKLENTİ ÇÖKMESİ (kullanıcı 2026-12-14, Hata alan müşteriler: "Failed to execute 'removeChild' / 'insertBefore' on
            'Node'" — ödeme + ürün sayfası). Tarayıcı çevirisi (Google Çeviri) ya da eklenti metni kendi etiketine sarınca React'in
            bildiği düğüm yerinden çıkar → sayfa çöker. Bilinen önlem (facebook/react#11538): düğüm artık o ebeveynin çocuğu değilse
            işlemi sessizce atla. React'in kendi akışını değiştirmez; yalnız çökecek durumda devreye girer.
            KAPALI BLOK ŞART (2026-12-14, "i.apply is not a function" — /, /sezon, site tamamen çöktü): ilk sürüm `var r / var i`
            ile window.i / window.r yaratıyordu; başka bir script aynı adı ezince her insertBefore çöktü. Asıl fonksiyonlar kapanışta. */}
        <script dangerouslySetInnerHTML={{ __html: "(function(){try{var P=window.Node&&Node.prototype;if(!P||P.__yhGuard)return;P.__yhGuard=1;var rc=P.removeChild,ib=P.insertBefore;if(typeof rc!=='function'||typeof ib!=='function')return;P.removeChild=function(c){if(c&&c.parentNode!==this)return c;return rc.apply(this,arguments)};P.insertBefore=function(n,ref){if(ref&&ref.parentNode!==this)return n;return ib.apply(this,arguments)}}catch(e){}})()" }} />
        <GlobalStructuredData />
        <GoogleAnalytics />
        <MarketingSetup />
      </head>
      <body className="font-sans bg-background text-foreground selection:bg-olive-100 selection:text-olive-800 pb-16 md:pb-0" suppressHydrationWarning>
        <TooltipProvider>
          <FormValidationMessages />
          <AffiliateRefCapture />
          {children}
          <PopupBanner />
          <ScrollToTop />
          <VisitTracker />
          <CampaignClaimBar />
          <MobileTabBar />
          <CookieBanner />
          <SiteDialogHost />
        </TooltipProvider>
      </body>
    </html>
  );
}
