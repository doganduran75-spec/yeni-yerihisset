// Türkiye telefon numarası — yazı kutuları + kargo (kullanıcı 2026-11-29: kasadaki kutu 10 rakamda kesiyordu; müşteri
// "05449780377" yazınca son rakam kesilip "0544978037" kaydedildi, kargo firması reddetti). Başta 0 / 90 / +90 atılır,
// sonra 10 rakam. Saf fonksiyonlar (regresyon dener).

/** Yazı kutusundan gelen değeri 10 haneye çevir (yazarken çağrılır): "+90 (544) 978 03 77" / "05449780377" → "5449780377" */
export function normalizeTrPhone(raw: unknown): string {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.startsWith("90") && d.length > 10) d = d.slice(2);
  d = d.replace(/^0+/, "");
  return d.slice(0, 10);
}

/** Geçerli 10 haneli numara mı (cep 5xx; sabit hat 2xx / 3xx / 4xx) */
export function isTrPhone(d: unknown): boolean {
  return /^[2-5]\d{9}$/.test(String(d ?? ""));
}

/** 10 haneyi "532 111 11 11" biçiminde gösterir (yazarken; müşteri doğru yazdığını görsün) */
export function formatTrPhone(digits: unknown): string {
  const d = String(digits ?? "").replace(/\D/g, "").slice(0, 10);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)} ${d.slice(3)}`;
  if (d.length <= 8) return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
  return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}`;
}
