// Görünmez doğrulama — sunucu (kural: src/lib/pow-core.ts). Bulmaca imzalı (HMAC) ve süreli; sunucu bir şey saklamaz,
// pm2'nin tüm kopyalarında çalışır. Çözüm e-postaya bağlı olduğundan başka adreste tekrar kullanılamaz.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { POW_BITS, POW_TTL_MS, leadingZeroBits, powInput, type PowChallenge } from "./pow-core";

const secret = () => process.env.POW_SECRET || process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "yh-dev-pow";
const sign = (salt: string, exp: number, bits: number) => createHmac("sha256", secret()).update(`pow.${salt}.${exp}.${bits}`).digest("hex");

export function issuePowChallenge(): PowChallenge {
  const salt = randomBytes(12).toString("hex");
  const exp = Date.now() + POW_TTL_MS;
  return { salt, exp, bits: POW_BITS, sig: sign(salt, exp, POW_BITS) };
}

/** Çözüm geçerli mi (imza + süre + zorluk + bu e-posta) */
export function verifyPow(sol: unknown, email: string): boolean {
  const s = sol as Record<string, unknown> | null;
  if (!s || typeof s !== "object") return false;
  const salt = String(s.salt ?? ""), sig = String(s.sig ?? ""), nonce = String(s.nonce ?? "");
  const exp = Number(s.exp), bits = Number(s.bits);
  if (!/^[0-9a-f]{24}$/.test(salt) || !/^[0-9a-f]{64}$/.test(sig) || !/^[0-9]{1,12}$/.test(nonce)) return false;
  if (!Number.isFinite(exp) || exp < Date.now() || exp > Date.now() + POW_TTL_MS + 60_000) return false;
  if (bits < POW_BITS) return false;
  const want = Buffer.from(sign(salt, exp, bits), "hex");
  if (!timingSafeEqual(want, Buffer.from(sig, "hex"))) return false;
  const h = createHash("sha256").update(powInput(salt, email, nonce)).digest();
  return leadingZeroBits(new Uint8Array(h)) >= bits;
}
