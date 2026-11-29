// Görünmez doğrulama — tarayıcı (kural: src/lib/pow-core.ts). Gönderirken bulmacayı alır ve arka planda çözer.
import { leadingZeroBits, powInput, type PowChallenge, type PowSolution } from "./pow-core";

export async function solvePow(email: string): Promise<PowSolution | null> {
  try {
    const ch: PowChallenge = await fetch("/api/pow", { cache: "no-store" }).then((r) => r.json());
    if (!ch?.salt || !globalThis.crypto?.subtle) return null;
    const enc = new TextEncoder();
    for (let i = 0; i < 2_000_000; i++) {
      const nonce = String(i);
      const h = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(powInput(ch.salt, email, nonce))));
      if (leadingZeroBits(h) >= ch.bits) return { ...ch, nonce };
    }
  } catch { /* bağlantı yok → sunucu "sayfayı yenile" der */ }
  return null;
}
