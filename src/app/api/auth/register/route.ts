import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { rateLimited, clientIp, TOO_MANY } from "@/lib/rate-limit";
import { botVerdict, botResponse } from "@/lib/bot-guard";
import { issueEmailVerification } from "@/lib/email-verify";
import { recordSignupTerms, SIGNUP_TERMS_REQUIRED_ERROR } from "@/lib/terms-acceptance";
import { setMarketingConsent } from "@/lib/marketing-consent";
import { mailCooldownOk } from "@/lib/mail-cooldown";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Üyelik — GoTrue'nun confirmation e-postasına (bozuk self-host SMTP) bağımlı
 * DEĞİL. admin.createUser(email_confirm:true) ile kullanıcı ANINDA onaylı
 * oluşturulur; istemci hemen şifreyle giriş yapar. (F11/şifre akışıyla aynı
 * mantık: auth e-postaları GoTrue yerine gerekince app SMTP'siyle gider.)
 */
export async function POST(req: NextRequest) {
  // Toplu kötüye kullanıma karşı IP başına sınır
  if (rateLimited("register", clientIp(req), 5, 3600000)) return NextResponse.json(TOO_MANY, { status: 429 });
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const firstName = String(body.firstName || "").trim();
  const lastName = String(body.lastName || "").trim();
  // Bot: gizli alan / çok hızlı gönderim; anlamsız ad-soyad → görünür hata (gerçek kişi düzeltebilsin)
  const blocked = botResponse("register", botVerdict(body, { texts: [firstName, lastName], gibberish: "invalid", minMs: 2500 }), clientIp(req));
  if (blocked) return blocked;

  // Üyelik Sözleşmesi onayı zorunlu (formdaki kutu; 2026-11-12) — kayıt aşağıda: recordSignupTerms
  if (body.termsAccepted !== true) return NextResponse.json({ error: SIGNUP_TERMS_REQUIRED_ERROR, terms: true }, { status: 400 });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ error: "Geçerli bir e-posta girin." }, { status: 400 });
  }
  if (password.length < 6) {
    return NextResponse.json({ error: "Şifre en az 6 karakter olmalı." }, { status: 400 });
  }

  const supabase = createAdminClient();

  const { data: created, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true, // onay e-postası GÖNDERME — anında aktif
    user_metadata: { first_name: firstName, last_name: lastName },
  });

  if (error || !created?.user) {
    const msg = (error?.message || "").toLowerCase();
    if (msg.includes("already") || msg.includes("registered") || msg.includes("exists") || (error as any)?.status === 422) {
      return NextResponse.json({ error: "Bu e-posta zaten kayıtlı. Giriş yapmayı deneyin." }, { status: 409 });
    }
    // Ayrıntı (Supabase / veritabanı iletisi) yalnız sunucu kaydına (güvenlik 2026-11-16)
    console.error("[register]", error?.message);
    if (/password/i.test(error?.message || "")) return NextResponse.json({ error: "Şifre kabul edilmedi; daha uzun ve tahmini zor bir şifre dene." }, { status: 400 });
    return NextResponse.json({ error: "Kayıt oluşturulamadı, lütfen biraz sonra tekrar dene." }, { status: 400 });
  }

  // Profil garantiye al (trigger yoksa) — ad/soyad dahil, doğrulanmadı olarak
  await supabase.from("profiles").upsert(
    { id: created.user.id, email, first_name: firstName || null, last_name: lastName || null, email_verified: false } as any,
    { onConflict: "id" }
  );

  // Üyelik Sözleşmesi onayı (an + IP + tarayıcı + metnin sürümü) ve isteğe bağlı kampanya izni (işaretsiz kutu)
  await recordSignupTerms(supabase, created.user.id, req);
  if (body.marketingConsent === true) {
    await setMarketingConsent(created.user.id, true, "signup").catch((e) => console.error("[marketing-consent]", e?.message || e));
  }

  // Onay e-postası gönder (app SMTP + kendi token) — bloklamaz
  await mailCooldownOk(supabase, "verify", email); // "Tekrar gönder" 60 sn sonra açılır (2026-12-07)
  const mail = await issueEmailVerification(created.user.id, email, [firstName, lastName].filter(Boolean).join(" "));

  return NextResponse.json({ ok: true, userId: created.user.id, emailStatus: mail.status });
}
