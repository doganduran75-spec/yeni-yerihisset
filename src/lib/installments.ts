// BONUS KARTLARA VADE FARKSIZ TAKSİT (kullanıcı 2026-12-20: "3 taksit olsun ama vade farkı bana ait olsun. bonus özellikli
// kartlara vade farksız 3 taksit bilgilendirmesi yapalım. hem anasayfada hem de ödeme sayfasında. bonus kartı var ise
// kullanmayı seçsin"; aynı gün: "müşteri peşin ödeme, 2 taksit ve 3 taksit seçebilsin"). Garanti cevabı (2026-12-20): taksit
// yetkisi aktif, yalnız Bonus özellikli kredi kartları; ortak ödeme sayfası taksit göstermez — sayıyı biz göndeririz
// (txninstallmentcount). Komisyon bize ait → müşterinin ödediği tutar değişmez.
// Kartın Bonus olduğunu biz göremiyoruz: kart numarası Garanti'nin sayfasında giriliyor (3D_OOS_PAY); müşteri kendisi seçer.
export const INSTALLMENT_OPTIONS = [2, 3] as const;
export const BONUS_INSTALLMENTS = 3; // en çok (ana sayfa / sepet yazısı)

/** İstekteki taksit seçimi → bankaya giden değer ("" = tek çekim). Yalnız izin verilen sayı geçer. */
export function garantiInstallment(v: unknown): string {
  const n = Number(v);
  return (INSTALLMENT_OPTIONS as readonly number[]).includes(n) ? String(n) : "";
}

/** Aylık tutar (ekranda "aylık yaklaşık"; banka kuruş farkını son taksite ekler) */
export function monthlyAmount(total: number, n: number = BONUS_INSTALLMENTS): number {
  return Math.ceil((Number(total) / n) * 100) / 100;
}
