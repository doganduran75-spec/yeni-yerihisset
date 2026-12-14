import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Next.js 16'da `middleware` konvansiyonu `proxy` olarak yeniden adlandırıldı.
 *
 * BAKIM MODU:
 *   .env içinde MAINTENANCE_MODE=1 yapınca tüm ziyaretçilere /maintenance
 *   sayfası gösterilir. Kapatmak için değeri kaldırın veya 0 yapın.
 *
 * ÖNİZLEME (sen siteyi bakımdayken görebilesin diye):
 *   MAINTENANCE_BYPASS_TOKEN=gizli-bir-anahtar tanımla, sonra siteyi
 *   https://site.com/?bypass=gizli-bir-anahtar ile aç → çerez kurulur,
 *   bakım modunda bile siteyi normal görürsün.
 */

const MAINTENANCE = process.env.MAINTENANCE_MODE === "1" || process.env.MAINTENANCE_MODE === "true";
const BYPASS_TOKEN = process.env.MAINTENANCE_BYPASS_TOKEN || "";
const BYPASS_COOKIE = "mnt_bypass";

// ATTIPAS VİTRİN SİTESİ (kullanıcı 2026-12-14): attipas.com.tr aynı uygulamadan, kendi tasarımıyla açılır. O alan adına gelen
// her istek içeride /attipas-site/... adresine çevrilir (src/app/attipas-site — sayfa düzeni olmayan, kendi HTML'ini veren uç;
// yerihisset menüsü / çerez kutusu / analitik oraya girmez). yerihisset.com'da /attipas-site kapalı (kopya içerik olmasın).
// www.attipas.com.tr → attipas.com.tr (eski sitenin asıl adresi). Yerel deneme: http://attipas.localhost:3000
const ATTIPAS_APEX = "attipas.com.tr";
const ATTIPAS_HOSTS = new Set(
  (process.env.ATTIPAS_HOSTS || `${ATTIPAS_APEX},www.${ATTIPAS_APEX},attipas.localhost`).split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
);
const ATTIPAS_PASS = /^\/(fonts\/|favicon\.ico$)/; // sitenin ortak dosyaları (yazı tipi) olduğu gibi

function attipas(request: NextRequest): NextResponse | null {
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
  const { pathname, search } = request.nextUrl;
  if (!ATTIPAS_HOSTS.has(host)) {
    // Ana sitede vitrin sayfaları görünmez
    return pathname === "/attipas-site" || pathname.startsWith("/attipas-site/") ? new NextResponse("Not found", { status: 404 }) : null;
  }
  if (host === `www.${ATTIPAS_APEX}`) return NextResponse.redirect(`https://${ATTIPAS_APEX}${pathname}${search}`, 301);
  if (ATTIPAS_PASS.test(pathname)) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = `/attipas-site${pathname === "/" ? "" : pathname}`;
  return NextResponse.rewrite(url);
}

export function proxy(request: NextRequest) {
  const site = attipas(request);
  if (site) return site;
  if (!MAINTENANCE) return NextResponse.next();

  const { pathname, searchParams } = request.nextUrl;

  // Bakım sayfasının kendisi her zaman erişilebilir
  if (pathname === "/maintenance") return NextResponse.next();

  // Bypass anahtarıyla gelen istek → çerez kur ve geç
  if (BYPASS_TOKEN && searchParams.get("bypass") === BYPASS_TOKEN) {
    const res = NextResponse.next();
    res.cookies.set(BYPASS_COOKIE, BYPASS_TOKEN, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 7 gün
    });
    return res;
  }

  // Geçerli bypass çerezi olan (sen) → normal siteyi gör
  if (BYPASS_TOKEN && request.cookies.get(BYPASS_COOKIE)?.value === BYPASS_TOKEN) {
    return NextResponse.next();
  }

  // Diğer herkes → bakım sayfası (URL değişmeden içerik gösterilir)
  const url = request.nextUrl.clone();
  url.pathname = "/maintenance";
  return NextResponse.rewrite(url, { status: 503 });
}

export const config = {
  // Statik dosyalar, görsel optimizasyonu ve metadata dosyaları hariç her yol.
  // robots.txt / sitemap.xml artık DAHİL: attipas.com.tr kendi robots / site haritasını verir (ana sitede proxy dokunmaz).
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|opengraph-image).*)",
  ],
};
