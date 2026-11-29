// Pazarlama e-postası gönderim saati (kullanıcı 2026-11-29: sepet hatırlatması 23:05'te sıraya girdi — "gece gitmesin").
// Türkiye saatiyle 10:00–20:00 arası gönderilir; akşam / gece ayrılan müşterinin hatırlatması ertesi sabah 10:00'daki
// turda gider (aday oturumlar 48 saat geçerli). Saf fonksiyon (regresyon dener).
export const SEND_FROM_HOUR = 10;
export const SEND_UNTIL_HOUR = 20;

export function trHour(d: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", hourCycle: "h23" }).format(d));
}

/** Şu an pazarlama e-postası gönderme saati mi (TR 10:00–19:59) */
export function inSendWindow(d: Date = new Date()): boolean {
  const h = trHour(d);
  return h >= SEND_FROM_HOUR && h < SEND_UNTIL_HOUR;
}
