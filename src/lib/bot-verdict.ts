// Bot kontrolünün SAF kısmı (içe aktarma yok) — src/lib/bot-guard.ts buradan yeniden dışa aktarır. Ayrı dosya: deploy testi
// (scripts/regression/69) Node'da doğrudan yükleyip gerçek adlarla dener (bot-guard next/server + @/ yolları yüzünden yüklenemiyordu).
export type BotVerdict = { kind: "silent" | "retry" | "invalid"; reason: string } | null;

const VOWELS = /[aeıioöuüAEIİOÖUÜ]/;

/** Rastgele üretilmiş dizi mi? (ör. "pIbqUpDLHjc", "RvcEqYzKbHn") — Türkçe adlara takılmayacak kadar temkinli */
export function looksGibberish(text: string | null | undefined): boolean {
  const t = String(text ?? "").trim();
  if (t.length < 6) return false;
  if (/https?:\/\//i.test(t) && t.split(/\s+/).length <= 3) return true; // yalnız bağlantıdan ibaret
  if (t.length >= 25 && !/\s/.test(t) && !t.includes("@")) return true; // boşluksuz uzun dizi
  for (const w of t.split(/[\s,.;:!?'"()\-_/]+/)) {
    if (w.length < 7 || !/^[A-Za-zÇĞİÖŞÜçğıöşü]+$/.test(w)) continue;
    const inner = w.slice(1);
    const innerCaps = (inner.match(/[A-ZÇĞİÖŞÜ]/g) || []).length;
    const isAllCaps = w === w.toLocaleUpperCase("tr");
    if (!isAllCaps && innerCaps >= 2) return true; // kJhGfDsA
    let run = 0, maxRun = 0;
    for (const ch of w) { run = VOWELS.test(ch) ? 0 : run + 1; maxRun = Math.max(maxRun, run); }
    if (maxRun >= 5) return true; // ünsüz yığını
    const vowelRatio = (w.match(/[aeıioöuüAEIİOÖUÜ]/g) || []).length / w.length;
    if (w.length >= 9 && vowelRatio < 0.15) return true;
  }
  return false;
}

/**
 * @param body   isteğin gövdesi (_hp ve _t alanları useBotTrap'ten gelir)
 * @param texts  insan yazısı olması beklenen alanlar (ad, mesaj…) — anlamsızsa bot
 * @param minMs  formun açılmasından gönderime en kısa süre
 */
export function botVerdict(
  body: any,
  opts: { texts?: (string | null | undefined)[]; named?: Record<string, string | null | undefined>; minMs?: number; gibberish?: "silent" | "invalid" } = {},
): BotVerdict {
  if (body?._hp) return { kind: "silent", reason: "honeypot" };
  const t = Number(body?._t);
  if (!Number.isFinite(t) || t <= 0) return { kind: "retry", reason: "no-timer" }; // formsuz, doğrudan API'ye gönderim
  if (t < (opts.minMs ?? 2000)) return { kind: "retry", reason: `fast:${Math.round(t)}ms` };
  for (const x of opts.texts ?? []) if (looksGibberish(x)) return { kind: opts.gibberish ?? "silent", reason: "gibberish" };
  // Adı bilinen alan: hangi alan takıldı kaydedilir (içerik değil) ve hata mesajında söylenir — müşteri neyi düzelteceğini bilsin
  for (const [k, x] of Object.entries(opts.named ?? {})) if (looksGibberish(x)) return { kind: opts.gibberish ?? "silent", reason: `gibberish:${k}` };
  return null;
}

