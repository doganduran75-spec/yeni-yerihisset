// BONUS KARTLARA VADE FARKSIZ TAKSİT (kullanıcı 2026-12-20: "3 taksit olsun ama vade farkı bana ait olsun. bonus özellikli
// kartlara vade farksız 3 taksit bilgilendirmesi yapalım. hem anasayfada hem de ödeme sayfasında. bonus kartı var ise
// kullanmayı seçsin"). Garanti cevabı (2026-12-20): taksit yetkisi aktif, yalnız Bonus özellikli kredi kartları; ortak ödeme
// sayfası taksit göstermez — sayıyı biz göndeririz (txninstallmentcount). Komisyon bize ait → müşterinin ödediği tutar değişmez.
export const BONUS_INSTALLMENTS = 3;

/** İstekteki taksit seçimi → bankaya giden değer ("" = tek çekim). Yalnız izin verilen sayı geçer. */
export function garantiInstallment(v: unknown): string {
  return Number(v) === BONUS_INSTALLMENTS ? String(BONUS_INSTALLMENTS) : "";
}

/** Aylık tutar (ekranda "aylık yaklaşık"; banka kuruş farkını son taksite ekler) */
export function monthlyAmount(total: number, n = BONUS_INSTALLMENTS): number {
  return Math.ceil((Number(total) / n) * 100) / 100;
}
