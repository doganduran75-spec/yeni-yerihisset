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

// İÇ YÖNLENDİRME İŞARETİ (kullanıcı 2026-12-14, deploy testi: attipas.com.tr'nin bütün sayfaları 404). Sunucuda uygulama
// "next start -H 127.0.0.1" ile çalışıyor; Next bu durumda rewrite'ı kendine YENİ bir istek olarak gönderiyor (adres
// http://localhost:3000/attipas-site/…, Host: localhost) → proxy ikinci kez çalışıyor, alan adını "ana site" sanıp
// /attipas-site'ı kapatıyordu (yerelde -H olmadan görünmedi). İlk geçişte isteğe işaret konur; ikinci geçişte işaretli
// /attipas-site isteği olduğu gibi geçer. İşaret sunucunun gizli değerinden türer (dışarıdan taklit edilip ana sitede vitrin açılmasın).
const ATTIPAS_MARK = "x-yh-attipas";
const ATTIPAS_TOKEN = `a1-${(process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "yh").slice(-12)}`;

function attipas(request: NextRequest): NextResponse | null {
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
  const { pathname, search } = request.nextUrl;
  const isSitePath = pathname === "/attipas-site" || pathname.startsWith("/attipas-site/");
  if (isSitePath && request.headers.get(ATTIPAS_MARK) === ATTIPAS_TOKEN) return NextResponse.next(); // ikinci geçiş (iç yönlendirme)
  if (!ATTIPAS_HOSTS.has(host)) {
    // Ana sitede vitrin sayfaları görünmez
    return isSitePath ? new NextResponse("Not found", { status: 404 }) : null;
  }
  if (host === `www.${ATTIPAS_APEX}`) return NextResponse.redirect(`https://${ATTIPAS_APEX}${pathname}${search}`, 301);
  if (ATTIPAS_PASS.test(pathname)) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = `/attipas-site${pathname === "/" ? "" : pathname}`;
  // CANLIYA GEÇİŞ (2026-12-19, DNS → yeni sunucu: attipas.com.tr'nin bütün sayfaları 500, "X-Middleware-Rewrite:
  // https://localhost:3000/attipas-site"). Caddy "X-Forwarded-Proto: https" gönderiyor → Next iç yönlendirme adresini https
  // kuruyor, uygulama içeride yalnız http dinliyor → kendine bağlanamıyor. İç adres her zaman http (dış adres https kalır).
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) url.protocol = "http:";
  const headers = new Headers(request.headers);
  headers.set(ATTIPAS_MARK, ATTIPAS_TOKEN);
  return NextResponse.rewrite(url, { request: { headers } });
}

// DODURA VİTRİN SİTESİ (kullanıcı 2026-12-20): dodura.com aynı uygulamadan, Türkçe / İngilizce portfolyo. Attipas ile aynı yol:
// alan adına gelen istek içeride /dodura-site/... adresine çevrilir (src/app/dodura-site), iç yönlendirme işareti + http kuralı
// aynı (yukarıdaki notlar). yerihisset.com'da /dodura-site kapalı. www.dodura.com → dodura.com. Yerel deneme: http://dodura.localhost:3000
const DODURA_APEX = "dodura.com";
const DODURA_HOSTS = new Set(
  (process.env.DODURA_HOSTS || `${DODURA_APEX},www.${DODURA_APEX},dodura.localhost`).split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
);

function dodura(request: NextRequest): NextResponse | null {
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
  const { pathname, search } = request.nextUrl;
  const isSitePath = pathname === "/dodura-site" || pathname.startsWith("/dodura-site/");
  if (isSitePath && request.headers.get(ATTIPAS_MARK) === ATTIPAS_TOKEN) return NextResponse.next(); // ikinci geçiş (iç yönlendirme)
  if (!DODURA_HOSTS.has(host)) return isSitePath ? new NextResponse("Not found", { status: 404 }) : null;
  if (host === `www.${DODURA_APEX}`) return NextResponse.redirect(`https://${DODURA_APEX}${pathname}${search}`, 301);
  if (ATTIPAS_PASS.test(pathname)) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = `/dodura-site${pathname === "/" ? "" : pathname}`;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) url.protocol = "http:";
  const headers = new Headers(request.headers);
  headers.set(ATTIPAS_MARK, ATTIPAS_TOKEN);
  return NextResponse.rewrite(url, { request: { headers } });
}

export function proxy(request: NextRequest) {
  const site = attipas(request) || dodura(request);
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
