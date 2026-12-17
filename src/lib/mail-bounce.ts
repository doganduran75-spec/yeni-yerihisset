// Alıcı adresi yok / reddedildi (550 5.1.1 "User unknown", "Recipient address rejected" …): SMTP çalışıyor, sorun adreste.
// Pano e-posta sağlığı bunu sistem hatası saymaz (mail-guard); sipariş ekranı "E-posta teslim edilemedi" gösterir.
export function isRecipientBounceText(msg: unknown): boolean {
  const m = String(msg || "");
  return /all recipients were rejected|recipient address rejected|user unknown|no such user|mailbox unavailable|\b5\.1\.[0-3]\b/i.test(m);
}
