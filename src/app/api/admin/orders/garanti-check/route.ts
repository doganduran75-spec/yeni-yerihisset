import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { askGaranti, canReconcile, inquiryText, openAsPaid, RECONCILE_COLS } from "@/lib/garanti-reconcile";

/* eslint-disable @typescript-eslint/no-explicit-any */

// "Garanti'ye sor: ödendi mi?" (kullanıcı 2026-12-25, YH41807: bankada başarılı, bizde başarısız).
// POST { orderId, force? } → banka "çekildi" diyorsa sipariş yeniden açılır { paid: true }; demiyorsa { paid: false, bank }.
// force: yönetici Garanti panelinde "Satış — Başarılı" satırını gördüğünü onayladı (banka sorgusu kesin cevap vermediğinde).
export async function POST(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const sb = createAdminClient() as any;
  const { data: me } = await sb.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Yetkisiz" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  if (!body?.orderId) return NextResponse.json({ error: "orderId gerekli" }, { status: 400 });
  const { data: order } = await sb.from("orders").select(RECONCILE_COLS).eq("id", String(body.orderId)).maybeSingle();
  if (!order) return NextResponse.json({ error: "Sipariş bulunamadı" }, { status: 404 });
  if (!canReconcile(order)) return NextResponse.json({ error: "Bu sipariş Garanti'den ödenmemiş ya da ödeme durumu zaten belli" }, { status: 400 });

  const { captured, inq } = await askGaranti(order);
  const bank = inquiryText(inq);
  console.log("[garanti-check]", order.garanti_order_id, JSON.stringify({ captured, force: body.force === true, bank }));
  if (!captured && body.force !== true) return NextResponse.json({ ok: true, paid: false, bank });

  try {
    await openAsPaid(sb, order, inq, captured
      ? "Garanti'ye soruldu: para çekilmiş"
      : `Ödeme yönetici onayıyla kaydedildi (Garanti panelinde “Satış — Başarılı” görüldü; sorgu cevabı: ${bank})`);
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 });
  }
  return NextResponse.json({ ok: true, paid: true });
}
