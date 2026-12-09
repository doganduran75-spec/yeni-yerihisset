/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { createHash } from "crypto";
import { rateLimited, clientIp } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  try {
    const { code, path } = await req.json();

    if (!code) return NextResponse.json({ ok: false }, { status: 400 });

    const supabase = createAdminClient();

    // Affiliate profilini bul
    const { data: affiliate } = await supabase
      .from("affiliate_profiles")
      .select("id, total_clicks")
      .eq("code", code)
      .eq("status", "active")
      .single();

    if (!affiliate) return NextResponse.json({ ok: false }, { status: 404 });

    // Ortağın kuponu (kullanıcı 2026-12-10): bağlantıyla gelen müşterinin sepetine kendiliğinden eklenir
    // (kişiye özel olmayan, açık, süresi dolmamış; birden çoksa en yenisi). Geçerliliği sepette yine denetlenir.
    let coupon: string | null = null;
    try {
      const nowIso = new Date().toISOString();
      const { data: cps } = await (supabase as any).from("coupons").select("code, expires_at, starts_at")
        .eq("affiliate_id", affiliate.id).eq("is_active", true).eq("is_personal", false)
        .order("created_at", { ascending: false }).limit(5);
      const c = ((cps as any[]) || []).find((x) => (!x.expires_at || x.expires_at > nowIso) && (!x.starts_at || x.starts_at <= nowIso));
      coupon = c?.code ? String(c.code).toUpperCase() : null;
    } catch { /* kupon yoksa yalnız takip */ }

    // Sayaç şişirilmesin: aynı IP'den aynı ortağa 30 dk'da bir tıklama sayılır (fazlası sessizce yok sayılır)
    if (rateLimited(`affiliate-click:${String(code).slice(0, 40)}`, clientIp(req), 1, 30 * 60 * 1000)) return NextResponse.json({ ok: true, coupon });

    // Gerçek IP'yi sunucuda header'dan al (istemci kendi IP'sini bilemez /
    // güvenilmez). Caddy/proxy x-forwarded-for veya x-real-ip set eder.
    const fwd = req.headers.get("x-forwarded-for");
    const ip = fwd ? fwd.split(",")[0].trim() : (req.headers.get("x-real-ip") || null);

    // IP hash (gizlilik için ham IP saklamıyoruz)
    const ipHash = ip
      ? createHash("sha256").update(ip + code).digest("hex").slice(0, 16)
      : null;

    // Tıklamayı kaydet
    await supabase.from("affiliate_clicks").insert({
      affiliate_id: affiliate.id,
      ip_hash: ipHash,
      path: path || null,
    });

    // Admin özetinde görünsün diye kolon sayacını da artır
    await (supabase as any).from("affiliate_profiles")
      .update({ total_clicks: Number((affiliate as any).total_clicks || 0) + 1 })
      .eq("id", affiliate.id);

    return NextResponse.json({ ok: true, coupon });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
