// KART DÖNÜŞÜ SAYFASI — iyzico ve Garanti dönüşleri müşteriyi buradan sonuca gönderir (ortak).
// Dönüş: yönlendirme yerine küçük bir sayfa. 3D Secure doğrulaması bir çerçevede (iframe) tamamlanırsa 303
// yönlendirmesi sonuç sayfasını o çerçevenin İÇİNDE açıyordu (beyaz ekran). Bu sayfa en üst pencereyi hedefe götürür;
// çerçeve yoksa aynı pencerede açar. Script çalışmazsa meta yenileme + bağlantı yedek.
// Başarısız dönüş adresi: neden = banka (banka reddetti) · teknik (bizim tarafta sorun; para çekilmiş olabilir) ·
// iptal (müşteri vazgeçti). Ödeme sayfası müşteriye net mesaj gösterir.
// Güvenlik 2026-11-16: adrese serbest metin (mesaj) KONMAZ — biri sahte bağlantıyla ödeme sayfasında istediği yazıyı
// gösterebiliyordu. Yalnız hata KODU gider (iyzico: rakam; Garanti: "G" + iki rakam); ödeme sayfası bilinen kodları
// sabit metne çevirir (src/app/checkout/page.tsx BANK_DECLINE_TEXT).
import { NextResponse } from "next/server";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://yerihisset.com";

export function failUrl(neden: "banka" | "teknik" | "iptal", kod?: string | null) {
  const q = new URLSearchParams({ hatali: "1", neden });
  const k = String(kod ?? "").trim();
  if (/^\d{3,6}$/.test(k) || /^G\d{2}$/.test(k)) q.set("kod", k);
  return `${SITE_URL}/checkout?${q}`;
}

export function successUrl(orderId: string) {
  return `${SITE_URL}/siparis-tamam?id=${orderId}`;
}

export function go(url: string) {
  const u = JSON.stringify(url).replace(/</g, "\\u003c");
  const esc = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta http-equiv="refresh" content="2;url=${esc}"><title>Yönlendiriliyor…</title></head>`
    + `<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;color:#3f6212">`
    + `<p>Ödeme sonucu açılıyor… <a href="${esc}" target="_top" style="color:#3f6212">devam</a></p>`
    + `<script>try{if(window.top&&window.top!==window.self){window.top.location.href=${u}}else{window.location.replace(${u})}}catch(e){window.location.replace(${u})}</script>`
    + `</body></html>`;
  return new NextResponse(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
