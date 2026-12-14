/* eslint-disable @typescript-eslint/no-explicit-any */
// FORM SPAM KORUMASI (sunucu tarafı). İstemci: src/components/BotTrap.tsx (useBotTrap).
// Katmanlar: bal küpü alanı dolu → bot; gönderim süresi yok / çok kısa → bot;
// metin alanlarında "anlamsız" dizi (WordPress'teki gibi "kJhGfDsAqW") → bot.
// Sonuç:
//   "silent"  → bota başarı dönülür, hiçbir şey kaydedilmez / gönderilmez (bot öğrenmesin)
//   "retry"   → süre yok / çok kısa: gerçek kullanıcı da olabilir (eski sayfa, çok hızlı) → nazik
//               hata, sayfayı yenileyip tekrar dener
//   "invalid" → anlamsız ad/metin ama formda görünür hata istenmiş (kayıt, misafir sipariş):
//               yanlışlıkla takılan gerçek kişi düzeltebilsin
// Engellenen her deneme bot_blocks tablosuna yazılır (IP özetlenmiş); Sunucu Sağlığı kartı sayar.
// Oturum açmış kullanıcılarda çağırma (gerek yok).
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";

export { looksGibberish, botVerdict } from "@/lib/bot-verdict";
export type { BotVerdict } from "@/lib/bot-verdict";
import type { BotVerdict } from "@/lib/bot-verdict";

/** Engellenen denemeyi kaydet (beklemeden). IP ham tutulmaz — günlük tuzlu özet. */
export function logBotBlock(endpoint: string, verdict: NonNullable<BotVerdict>, ip: string) {
  // İç ağ adresi = deploy'daki regresyon testi (bot tuzağını bilerek dener). Engel yine uygulanır, yalnız sayılmaz —
  // 2026-12-12 analiz paketinde deploy günlerindeki "form bot engeli" sayıları tamamen testtendi (gerçek bot yok).
  if (/^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|unknown$)/.test(ip)) { console.warn(`[bot-guard] ${endpoint} engellendi (${verdict.reason}, iç ağ)`); return; }
  const day = new Date().toISOString().slice(0, 10);
  const ipHash = createHash("sha256").update(`${day}|${ip}|${process.env.CRON_SECRET ?? "yh"}`).digest("hex").slice(0, 16);
  (createAdminClient() as any).from("bot_blocks").insert({ endpoint, reason: verdict.reason, ip_hash: ipHash })
    .then(({ error }: any) => { if (error) console.warn("[bot-guard] kayıt:", error.message); });
  console.warn(`[bot-guard] ${endpoint} engellendi (${verdict.reason})`);
}

const FIELD_LABELS: Record<string, string> = { firstName: "Ad", lastName: "Soyad", name: "Ad", message: "Mesaj" };

/** Uç için hazır yanıt: bot → sahte başarı / nazik hata. null → devam et. */
export function botResponse(endpoint: string, verdict: BotVerdict, ip: string, okBody: Record<string, unknown> = { ok: true }) {
  if (!verdict) return null;
  logBotBlock(endpoint, verdict, ip);
  if (verdict.kind === "retry") {
    return NextResponse.json({ error: "Gönderilemedi. Sayfayı yenileyip birkaç saniye sonra tekrar dener misin?" }, { status: 429 });
  }
  if (verdict.kind === "invalid") {
    const label = FIELD_LABELS[verdict.reason.split(":")[1] || ""];
    if (label) return NextResponse.json({ error: `${label} alanı geçersiz görünüyor (rastgele harf dizisi gibi). Kontrol edip tekrar dener misin?`, field: verdict.reason.split(":")[1] }, { status: 400 });
    return NextResponse.json({ error: "Ad / metin alanı geçersiz görünüyor. Kontrol edip tekrar dener misin?" }, { status: 400 });
  }
  return NextResponse.json(okBody);
}
