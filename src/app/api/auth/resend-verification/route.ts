import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { issueEmailVerification } from "@/lib/email-verify";
import { rateLimited, TOO_MANY } from "@/lib/rate-limit";
import { mailCooldownOk } from "@/lib/mail-cooldown";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Onay e-postasını yeniden gönder (giriş yapan kullanıcı kendi adresine). */
export async function POST(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Giriş yapmalısınız" }, { status: 401 });
  if (rateLimited("resend-verification", user.id, 5, 3600000)) return NextResponse.json(TOO_MANY, { status: 429 });

  const supabase = createAdminClient();
  const { data: p } = await (supabase as any)
    .from("profiles").select("email, first_name, last_name, email_verified").eq("id", user.id).maybeSingle();

  const email = p?.email || user.email;
  if (!email) return NextResponse.json({ error: "E-posta bulunamadı" }, { status: 400 });
  if (p?.email_verified) return NextResponse.json({ ok: true, alreadyVerified: true });
  // 60 sn içinde ikinci kez gönderme (2026-12-07): yeni bağlantı öncekini geçersiz kılar
  if (!(await mailCooldownOk(supabase, "verify", email))) {
    return NextResponse.json({ error: "Onay e-postasını az önce gönderdik — gelen kutunu ve gereksiz klasörünü kontrol et; 1 dakika sonra yeniden gönderebilirsin.", cooldown: true }, { status: 429 });
  }

  const name = [p?.first_name, p?.last_name].filter(Boolean).join(" ");
  const mail = await issueEmailVerification(user.id, email, name);
  return NextResponse.json({ ok: true, emailStatus: mail.status });
}
