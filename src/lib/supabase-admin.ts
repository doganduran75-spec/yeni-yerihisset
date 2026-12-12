import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Database } from "./database.types";
import { SERVER_AUTH } from "./supabase-server";

// Service role client — yalnızca server-side (API routes) kullanılmalı.
// Bu client RLS'yi atlar, tarayıcıya gönderilmemeli.
// TEK örnek + oturum yenileme kapalı (2026-12-12, bellek artışı — ayrıntı src/lib/supabase-server.ts): eskiden her çağrı
// yeni istemci + hiç durmayan 30 sn'lik zamanlayıcı açıyordu. Servis anahtarı oturumsuzdur, paylaşmak güvenli
// (bu istemcide signIn / setSession çağrılmaz — oturum gerekiyorsa ayrı istemci).
let admin: SupabaseClient<Database> | null = null;

export function createAdminClient(): SupabaseClient<Database> {
  if (admin) return admin;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

  if (!url || !serviceKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL veya SUPABASE_SERVICE_ROLE_KEY eksik.");
  }

  admin = createClient<Database>(url, serviceKey, { auth: SERVER_AUTH });
  return admin;
}
