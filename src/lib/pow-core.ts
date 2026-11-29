// GÖRÜNMEZ DOĞRULAMA — ortak kural (kullanıcı 2026-11-29: bülten formuna otomatik sahte e-posta kaydı).
// Sunucu imzalı bir "bulmaca" verir; tarayıcı arka planda ~1 sn içinde çözer (kişi bir şey görmez / tıklamaz).
// Çözüm e-posta adresine bağlı: sha256(salt|email|nonce) ilk `bits` biti sıfır. Dışarıya bağlantı / çerez yok.
// Saf fonksiyonlar (regresyon doğrudan dener). Sunucu: src/lib/pow.ts · İstemci: src/lib/pow-client.ts
export const POW_BITS = 12;            // ~4 bin deneme: telefonda ~0,5 sn, toplu kayıt yapan bot için her adreste ayrı iş
export const POW_TTL_MS = 15 * 60_000; // bulmaca 15 dk geçerli

export type PowChallenge = { salt: string; exp: number; bits: number; sig: string };
export type PowSolution = PowChallenge & { nonce: string };

export const powInput = (salt: string, email: string, nonce: string) => `${salt}|${email.trim().toLowerCase()}|${nonce}`;

/** Baştaki sıfır bit sayısı */
export function leadingZeroBits(bytes: Uint8Array): number {
  let n = 0;
  for (const b of bytes) {
    if (b === 0) { n += 8; continue; }
    return n + Math.clz32(b) - 24;
  }
  return n;
}
