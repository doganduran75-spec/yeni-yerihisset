import { NextRequest } from "next/server";
import { getAttipasData, type AttipasData } from "@/lib/attipas-site/data";
import { ARTICLE_BY_SLUG } from "@/lib/attipas-site/content";
import { resolveAttipasLegacy } from "@/lib/attipas-site/legacy";
import {
  FAVICON, aboutPage, articlePage, carePage, collectionPage, contactPage, faqPage, homePage, modelPage, notFoundPage,
  robotsTxt, sitemapXml, sizePage, type Company,
} from "@/lib/attipas-site/render";
import { getCompany, waNumber } from "@/lib/static-pages";

// ATTIPAS VİTRİN SİTESİ — attipas.com.tr'nin bütün sayfaları bu uçtan (kullanıcı 2026-12-14). src/proxy.ts o alan adına gelen
// isteği içeriden /attipas-site/<yol> olarak buraya verir; yerihisset.com'da bu yol kapalı. Sayfa düzeni (layout) YOK: route
// handler kendi HTML'ini döner → yerihisset menüsü, çerez kutusu, analitik / reklam kodları attipas.com.tr'ye girmez.
// Veri 5 dk sunucu belleğinde (data.ts); tarayıcı / ara katman 5 dk tutar, arka planda tazeler.
export const dynamic = "force-dynamic";

const HTML = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=86400" };

let companyCache: { at: number; c: Company } | null = null;
async function company(): Promise<Company> {
  if (companyCache && Date.now() - companyCache.at < 10 * 60 * 1000) return companyCache.c;
  const c = await getCompany();
  const out: Company = { title: c.title, address: c.address, email: c.email, whatsapp: c.whatsappButton ? waNumber(c.whatsapp) : null, whatsappHours: c.whatsappHours };
  companyCache = { at: Date.now(), c: out };
  return out;
}

const html = (body: string, status = 200) => new Response(body, { status, headers: status === 200 ? HTML : { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
const redirect = (to: string) => new Response(null, { status: 301, headers: { Location: to, "Cache-Control": "public, max-age=3600" } });

export async function GET(req: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  const parts = path.map((p) => { try { return decodeURIComponent(p); } catch { return p; } }).filter(Boolean);
  const first = (parts[0] || "").toLowerCase();

  // Veri gerektirmeyen dosyalar
  if (first === "robots.txt") return new Response(robotsTxt(), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
  if (first === "favicon.svg") return new Response(FAVICON, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=604800" } });

  const c = await company();
  if (parts.length === 1 && ["bakim", "iletisim"].includes(first)) return html(first === "bakim" ? carePage(c) : contactPage(c));
  if (parts.length === 1 && ARTICLE_BY_SLUG.has(first)) return html(articlePage(ARTICLE_BY_SLUG.get(first)!, c));

  let d: AttipasData;
  try {
    d = await getAttipasData();
  } catch {
    return html(notFoundPage(c).replace("Sayfa bulunamadı</h1>", "Kısa bir bakım arası</h1>"), 503);
  }

  if (!parts.length) return html(homePage(d, c));
  if (first === "sitemap.xml") return new Response(sitemapXml(d), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
  if (parts.length === 1) {
    if (first === "modeller") return html(collectionPage(d, c));
    if (first === "attipas-hakkinda") return html(aboutPage(d, c));
    if (first === "olcu-rehberi") return html(sizePage(d, c));
    if (first === "sss") return html(faqPage(d, c));
  }
  if (first === "model" && parts.length === 2) {
    const p = d.products.find((x) => x.slug === parts[1]);
    if (p) return html(modelPage(d, p, c));
  }

  // Eski WordPress adresleri (Google'daki ürün / yazı bağlantıları) → kalıcı yönlendirme
  const target = resolveAttipasLegacy(parts, d, req.nextUrl.searchParams);
  if (target) return redirect(target);

  return html(notFoundPage(c), 404);
}
