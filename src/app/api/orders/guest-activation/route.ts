import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { rateLimited, clientIp, TOO_MANY } from "@/lib/rate-limit";
import { sendGuestActivationEmail, reportCustomerEmailFailure } from "@/lib/notifications";
import { mailCooldownOk } from "@/lib/mail-cooldown";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Misafir sipariş başarı ekranındaki "E-posta gelmedi mi? Tekrar gönder".
// Bağlantı yalnızca siparişin KENDİ sahibinin e-postasına gider (başkasına
// yönlendirilemez); son 30 günün siparişleriyle sınırlı.
export async function POST(req: NextRequest) {
  // Toplu kötüye kullanıma karşı IP başına sınır
  if (rateLimited("guest-activation", clientIp(req), 5, 3600000)) return NextResponse.json(TOO_MANY, { status: 429 });
  const { orderId } = (await req.json().catch(() => ({}))) as { orderId?: string };
  if (!orderId) return NextResponse.json({ error: "Eksik bilgi" }, { status: 400 });

  const supabase = createAdminClient();
  const { data: order } = await (supabase as any)
    .from("orders").select("id, user_id, order_number, created_at").eq("id", orderId).maybeSingle();
  if (!order) return NextResponse.json({ error: "Sipariş bulunamadı" }, { status: 404 });
  if (Date.now() - new Date(order.created_at).getTime() > 30 * 24 * 3600_000) {
    return NextResponse.json({ error: "Bu sipariş için bağlantı süresi doldu; giriş ekranındaki “Şifremi unuttum”u kullan." }, { status: 400 });
  }

  const { data: profile } = await (supabase as any)
    .from("profiles").select("email, first_name").eq("id", order.user_id).maybeSingle();
  if (!profile?.email) return NextResponse.json({ error: "E-posta bulunamadı" }, { status: 404 });
  // 60 sn içinde ikinci kez gönderme (2026-12-07): yeni bağlantı öncekini geçersiz kılar
  if (!(await mailCooldownOk(supabase, "guest", profile.email))) {
    return NextResponse.json({ error: "E-postayı az önce gönderdik — gelen kutunu ve gereksiz klasörünü kontrol et; 1 dakika sonra yeniden gönderebilirsin.", cooldown: true }, { status: 429 });
  }

  const res = await sendGuestActivationEmail({
    email: profile.email,
    name: profile.first_name ?? null,
    orderLabel: order.order_number ? `YH${order.order_number}` : null,
    stamp: false,
  });
  if (res.status !== "sent") {
    console.error("[guest-activation]", order.id, res.error);
    await reportCustomerEmailFailure({ orderId: order.id, email: profile.email, kind: "hesap aktivasyonu", reason: res.error });
    // Test ortamı: e-posta kilidi bu adresi engellediyse açıkça söyle (canlıda kilit kapalı)
    if (/E-posta kilidi/i.test(res.error || "")) {
      return NextResponse.json({ error: "Test ortamı: e-posta kilidi açık ve bu adres izinli listede değil (Ayarlar › Genel › E-posta Kilidi)." }, { status: 403 });
    }
    return NextResponse.json({ error: "E-posta gönderilemedi, lütfen biraz sonra tekrar dene." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
