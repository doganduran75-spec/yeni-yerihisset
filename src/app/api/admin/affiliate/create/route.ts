import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { orderHasCode, parseAffiliateCreate } from "@/lib/affiliate-create";

/* eslint-disable @typescript-eslint/no-explicit-any */

// SATIŞ ORTAĞI EKLE (kullanıcı 2026-11-29) — kural: src/lib/affiliate-create.ts.
// 1) E-postayla üye bulunur; yoksa ŞİFRESİZ üye açılır (sonra "şifremi unuttum" ile şifre belirleyebilir).
// 2) Kişiler'de aynı e-postalı, hesaba bağlanmamış kayıt bu hesaba bağlanır (Kişi → Satış ortağı).
// 3) Ortak (affiliate_profiles) + isteğe bağlı ortağa bağlı kupon. 4) Eski siteden aktarılan, kuponunda bu kupon kodu
//    olan siparişler ortağa bağlanır (bağlı olan değişmez). Hiçbir e-posta gönderilmez.
export async function POST(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const sb = createAdminClient() as any;
  const { data: me } = await sb.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Yetkisiz" }, { status: 403 });

  const p = parseAffiliateCreate(await req.json().catch(() => ({})));
  if ("error" in p) return NextResponse.json({ error: p.error }, { status: 400 });

  // Çakışmalar yazmadan önce
  const { data: codeTaken } = await sb.from("affiliate_profiles").select("id").eq("code", p.code).maybeSingle();
  if (codeTaken) return NextResponse.json({ error: `“${p.code}” ortak kodu başka bir ortakta kullanılıyor.` }, { status: 409 });
  let coupon: any = null;
  if (p.couponCode) {
    const { data: cs } = await sb.from("coupons").select("id, code, affiliate_id").ilike("code", p.couponCode);
    coupon = ((cs as any[]) || []).find((c) => String(c.code).toUpperCase() === p.couponCode) || null;
    if (coupon?.affiliate_id) return NextResponse.json({ error: `${p.couponCode} kuponu zaten bir satış ortağına bağlı.` }, { status: 409 });
  }

  // 1) Üye
  let userId: string | null = null;
  let created = false;
  const { data: prof } = await sb.from("profiles").select("id").eq("email", p.email).maybeSingle();
  if (prof?.id) {
    userId = prof.id;
    const { data: has } = await sb.from("affiliate_profiles").select("code").eq("user_id", userId).maybeSingle();
    if (has) return NextResponse.json({ error: `Bu üye zaten satış ortağı (kod: ${has.code}).` }, { status: 409 });
  } else {
    const { data: cu, error: cErr } = await sb.auth.admin.createUser({ email: p.email, email_confirm: true, user_metadata: { first_name: p.firstName, last_name: p.lastName } });
    if (cErr || !cu?.user?.id) return NextResponse.json({ error: "Üye hesabı açılamadı." }, { status: 500 });
    userId = cu.user.id as string;
    created = true;
    await sb.rpc("mark_account_passwordless", { p_user: userId }); // Supabase'in koyduğu rastgele şifre silinir
    await sb.from("profiles").upsert({ id: userId, email: p.email, first_name: p.firstName, last_name: p.lastName, phone: p.phone }, { onConflict: "id" });
  }

  // 2) Kişiler'deki kaydı hesaba bağla
  await sb.from("contacts").update({ linked_user_id: userId }).ilike("email", p.email.replace(/[\\%_]/g, (m: string) => "\\" + m)).is("linked_user_id", null); // _ / % harf olarak

  // 3) Ortak + kupon
  const { data: aff, error: aErr } = await sb.from("affiliate_profiles")
    .insert({ user_id: userId, code: p.code, status: "active", commission_rate: p.rate, payout_method: p.payoutMethod })
    .select("id").single();
  if (aErr || !aff) {
    if (created) { await sb.auth.admin.deleteUser(userId); await sb.from("profiles").delete().eq("id", userId); }
    return NextResponse.json({ error: `Satış ortağı kaydedilemedi: ${aErr?.message || "bilinmeyen hata"}` }, { status: 500 });
  }
  let couponNote = "";
  if (p.couponCode) {
    if (coupon) {
      await sb.from("coupons").update({ affiliate_id: aff.id }).eq("id", coupon.id);
      couponNote = `${p.couponCode} kuponu (zaten vardı) ortağa bağlandı`;
    } else {
      const { error: kErr } = await sb.from("coupons").insert({ code: p.couponCode, name: `${p.firstName} ${p.lastName} — %${p.couponPercent}`,
        description: "Satış ortağı kodu", type: "percentage", amount: p.couponPercent, is_active: true, affiliate_id: aff.id });
      couponNote = kErr ? `kupon açılamadı: ${kErr.message}` : `${p.couponCode} kuponu açıldı (%${p.couponPercent})`;
    }
  }

  // 4) Eski sitedeki bu kodlu siparişler
  let linked = 0;
  if (p.couponCode) {
    const ids: string[] = [];
    for (let off = 0; ; off += 1000) {
      const { data: rows } = await sb.from("orders").select("id, ext:external_raw->coupons")
        .not("import_source", "is", null).is("affiliate_id", null).range(off, off + 999);
      for (const r of (rows as any[]) || []) if (orderHasCode(r.ext, p.couponCode)) ids.push(r.id);
      if (!rows || rows.length < 1000) break;
    }
    if (ids.length) {
      const { data: up } = await sb.from("orders").update({ affiliate_id: aff.id }).in("id", ids).is("affiliate_id", null).select("id");
      linked = (up as any[])?.length || 0;
    }
  }

  return NextResponse.json({ ok: true, affiliate_id: aff.id, account: created ? "new" : "existing", coupon: couponNote, linked });
}
