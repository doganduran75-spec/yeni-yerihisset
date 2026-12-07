/* eslint-disable @typescript-eslint/no-explicit-any */
// ADRES TARİFİ / KURYE NOTU (kullanıcı 2026-12-07, YH38462): müşteri tarifi ("eczanenin karşısı, otopark kapısı için arayın,
// bina şifresi …") açık adresin içine yazınca adres uzuyor ve kargo reddediyordu (Kargonomi 422: yalnız Latin harf, rakam,
// izinli noktalama). Artık tarif ayrı alanda: user_addresses.delivery_note (MIG 20261223) → sipariş adresinde "note".
// Not kargo firmasına GİTMEZ; etikette altta büyük basılır (Etiket yazdır kutusuna kendiliğinden dolar).

export const ADDRESS_NOTE_MAX = 200;

/** Notu temizle: boşluklar tek, en çok 200 karakter; boşsa null */
export function cleanAddressNote(v: unknown): string | null {
  const s = String(v ?? "").replace(/\s+/g, " ").replace(/^[\s,.;:\-]+/, "").trim().slice(0, ADDRESS_NOTE_MAX);
  return s || null;
}

/** Sipariş adresi kaydı (shipping_address JSON) — user_addresses satırından ya da misafir bilgisinden */
export function shippingSnapshot(a: any): Record<string, string> {
  const note = cleanAddressNote(a?.delivery_note);
  return {
    name: `${a.first_name} ${a.last_name}`,
    phone: a.phone,
    address: a.address_detail,
    district: a.district,
    city: a.city,
    ...(note ? { note } : {}),
  };
}

/** Sipariş adresindeki not (yoksa "") */
export function orderAddressNote(shippingAddress: unknown): string {
  try {
    const a: any = typeof shippingAddress === "string" ? JSON.parse(shippingAddress) : shippingAddress || {};
    return String(a?.note || "").trim();
  } catch {
    return "";
  }
}

/** Kargo firmasına giden metin: yalnız Latin harf (Türkçe dahil), rakam ve sade noktalama.
 *  Yıldız, iki nokta, emoji, Kiril / Arap harfi vb. atılır; tırnak / tire çeşitleri sadeleşir; satırlar tek satıra iner. */
export function cargoSafeText(v: unknown): string {
  return String(v ?? "")
    .normalize("NFC")
    .replace(/[‘’‛´`]/g, "'")
    .replace(/[“”„«»]/g, " ")
    .replace(/[‐-―−]/g, "-")
    .replace(/№/g, "No")
    .replace(/[^\p{Script=Latin}\p{Nd} .,\-/()']/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,])/g, "$1")
    .replace(/([.,]){2,}/g, "$1")
    .replace(/^[\s.,\-/]+|[\s,\-/]+$/g, "")
    .trim();
}
