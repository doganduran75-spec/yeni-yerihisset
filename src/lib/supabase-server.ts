import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// SUNUCU İSTEMCİSİ (anon) — sayfa çizimi / API uçlarında herkese açık okuma. TEK örnek, oturum yenileme KAPALI.
// Neden (2026-12-12, iş listesi c-site-bellek-artisi: site belleği ziyaretçi yokken de saatte ~60 MB artıyordu):
// supabase-js sunucuda her createClient'ta 30 sn'lik bir oturum yenileme zamanlayıcısı başlatır ve HİÇ durdurmaz
// (auth-js: "in non-browser environments the refresh token ticker runs always"). Her sayfa / API / dakikalık cron yeni
// istemci açtığı için zamanlayıcılar ve istemciler bellekte birikiyordu. Sunucuda oturum yok → yenileme gereksiz.
// Kullanıcı oturumu gerekirse (Authorization başlığı) kendi istemcini aç ama aynı auth seçenekleriyle (SERVER_AUTH).
export const SERVER_AUTH = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

let anon: SupabaseClient | null = null;

/** Herkese açık okuma (RLS anon) için paylaşılan sunucu istemcisi */
export function anonServerClient(): SupabaseClient {
  if (!anon) anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: SERVER_AUTH });
  return anon;
}

/** Aynı paylaşılan istemci, veritabanı tipleriyle (src/lib/database.types.ts) */
export function anonServerDb(): SupabaseClient<Database> {
  return anonServerClient() as unknown as SupabaseClient<Database>;
}
