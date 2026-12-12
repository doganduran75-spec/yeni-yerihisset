import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { closeAccount } from "@/lib/account-close";

/* eslint-disable @typescript-eslint/no-explicit-any */

// KVKK "hesabımı sil" — YUMUŞAK kapatma (src/lib/account-close.ts): kişisel veri anonimleşir, e-posta serbest kalır,
// adresler silinir, giriş kapanır, siparişler KORUNUR. Sert silme YAPILMAZ (sipariş kayıtları / muhasebe bütünlüğü).
export async function POST(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  try {
    await closeAccount(createAdminClient() as any, user.id);
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error("[account/delete] hata:", e?.message || e);
    return NextResponse.json({ error: "Hesap kapatılamadı." }, { status: 500 });
  }
}
