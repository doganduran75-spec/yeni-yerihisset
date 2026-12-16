// Müşterinin Hesabım › Siparişlerim listesinde görünmeyecek kayıtlar (kullanıcı 2026-11-29, ziyaretçi videosu):
// kartla ödeme denemesi olup ödemesi hiç alınmamış (iyzico + failed) kayıt bir sipariş değildir — yetersiz bakiye vb.
// başarısız denemeler ya da müşteri yeniden ödeme başlatınca kapatılan yarım denemeler. Havale siparişi (süresi dolan
// dahil) ve ödenmiş / iade edilmiş siparişler görünmeye devam eder.
export function isFailedCardAttempt(o: { payment_method?: string | null; payment_status?: string | null }): boolean {
  return (o.payment_method === "iyzico" || o.payment_method === "garanti") && o.payment_status === "failed";
}
