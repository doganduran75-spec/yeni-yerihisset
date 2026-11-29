// Sepet hatırlatma e-postası ürün satırları (cron: src/app/api/cron/cart-abandonment). Saf fonksiyon (regresyon dener).
export type CartLine = { name: string; size?: string | null; price?: number };
const esc = (x: unknown) => String(x ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** Ürün satırları (kullanıcı 2026-11-30: uzun adda numara görünmüyordu): ad dar sütunda 2 satıra kayar, altında numara,
 *  fiyat sağ sütunda — her e-postada aynı düzen. Şablondaki <ul> içinde çalışır (madde işareti yok). */
export function cartItemsHtml(items: CartLine[]): string {
  return items.slice(0, 6).map((it) =>
    `<li style="list-style:none;margin:0 0 10px;padding:0 0 10px;border-bottom:1px solid #e2e8f0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>`
    + `<td style="width:72%;vertical-align:top;font-size:14px;line-height:1.4;color:#334155"><b>${esc(it.name)}</b>${it.size ? `<br><span style="font-size:13px;color:#64748b">Numara: <b>${esc(it.size)}</b></span>` : ""}</td>`
    + `<td style="vertical-align:top;text-align:right;white-space:nowrap;font-size:14px;font-weight:700;color:#3f6212">${it.price ? `₺${Number(it.price).toLocaleString("tr-TR")}` : ""}</td>`
    + `</tr></table></li>`
  ).join("");
}

