/* eslint-disable @typescript-eslint/no-explicit-any */
// CRM › KAMPANYALAR (yalnız yönetici). src/lib/crm-campaign.ts
//   POST { op: "audience", filters }  → kitle (üye + son alışveriş + izin + son kampanya e-postası + aktif kuponları)
//   POST { op: "create", … }          → kişiye özel kupon (süre atandığı andan) + atama + e-posta kuyruğu (yalnız izinli)
//   POST { op: "report" }             → geçmiş kampanyalar: atanan, gönderilen, kullanan, ciro
//   POST { op: "welcome_audience", source }            → hoş geldin kitlesi (eski site müşterileri — src/lib/welcome-legacy.ts)
//   POST { op: "welcome_send", source, userIds | test } → seçilenlere (en çok 50) kupon + hoş geldin e-postası; test = yalnız bana
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { campaignEmailHtml, scopeText, type CampaignCoupon } from "@/lib/crm-campaign";
import { generateCouponCode } from "@/lib/coupon-code";
import { buildEmailDocument } from "@/lib/notifications";
import { WELCOME_COUPON, WELCOME_KIND, WELCOME_SOURCES, welcomeBodyHtml, welcomeSlug, welcomeSubject, welcomeUrl, type WelcomeSource } from "@/lib/welcome-legacy";
import { consentUrl } from "@/lib/marketing-consent";

const uuids = (v: unknown) => (Array.isArray(v) ? v.map(String).filter((s) => /^[0-9a-f-]{36}$/i.test(s)) : []);
const int = (v: unknown) => (v === null || v === undefined || v === "" ? null : Math.max(0, Math.floor(Number(v))) || null);

export async function POST(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const sb = createAdminClient() as any;
  const { data: me } = await sb.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Yetkisiz" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as any;

  if (body.op === "audience") {
    const f = body.filters || {};
    const brands = uuids(f.brands), cats = uuids(f.categories);
    const { data, error } = await sb.rpc("crm_campaign_audience", {
      p_brands: brands.length ? brands : null, p_categories: cats.length ? cats : null,
      p_purchase: ["any", "buyers", "non_buyers"].includes(f.purchase) ? f.purchase : "any",
      p_min_days: int(f.minDays), p_max_days: int(f.maxDays),
      p_tag: uuids([f.tag])[0] || null,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, rows: data || [] });
  }

  if (body.op === "create") {
    const name = String(body.name || "").trim().slice(0, 80);
    if (!name) return NextResponse.json({ error: "Kampanya adı gerekli" }, { status: 400 });
    const userIds = [...new Set(uuids(body.userIds))].slice(0, 5000);
    if (!userIds.length) return NextResponse.json({ error: "Kimse seçilmedi" }, { status: 400 });
    const cp: CampaignCoupon | null = body.coupon || null;
    const email = body.email && String(body.email.subject || "").trim() ? { subject: String(body.email.subject).trim().slice(0, 150), html: String(body.email.html || "") } : null;
    if (!cp && !email) return NextResponse.json({ error: "Kupon ya da e-posta seç" }, { status: 400 });
    if (cp) {
      if (!["percentage", "fixed", "free_shipping"].includes(cp.type)) return NextResponse.json({ error: "Kupon türü geçersiz" }, { status: 400 });
      if (cp.type !== "free_shipping" && !(Number(cp.amount) > 0)) return NextResponse.json({ error: "İndirim tutarı gerekli" }, { status: 400 });
      if (cp.type === "percentage" && Number(cp.amount) > 90) return NextResponse.json({ error: "Yüzde en çok 90" }, { status: 400 });
      if (!(Number(cp.valid_days) >= 1 && Number(cp.valid_days) <= 365)) return NextResponse.json({ error: "Geçerlilik 1–365 gün" }, { status: 400 });
    }
    const slug = name.toLocaleLowerCase("tr").normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "kampanya";

    // Seçilenler: kampanya izni (e-posta yalnız izinliye) + ad
    const people: any[] = [];
    for (let i = 0; i < userIds.length; i += 200) {
      const { data } = await sb.from("profiles").select("id, email, first_name, marketing_consent").in("id", userIds.slice(i, i + 200));
      people.push(...((data as any[]) || []));
    }
    const assignTo = body.assignUnconsented ? people : people.filter((p) => p.marketing_consent);
    const mailTo = people.filter((p) => p.marketing_consent && p.email);

    // 1) Kişiye özel kupon (kod müşteriye gösterilmez — sepette listelenir)
    let couponId: string | null = null;
    const expires = cp ? new Date(Date.now() + Number(cp.valid_days) * 86400_000) : null;
    if (cp) {
      const code = generateCouponCode();
      const { data: c, error } = await sb.from("coupons").insert({
        code, name: String(cp.name || name).slice(0, 80), type: cp.type, amount: cp.type === "free_shipping" ? 0 : Number(cp.amount),
        min_order_amount: Number(cp.min_order_amount || 0), max_discount_amount: cp.max_discount_amount ? Number(cp.max_discount_amount) : null,
        brand_ids: uuids(cp.brand_ids).length ? uuids(cp.brand_ids) : null, category_ids: uuids(cp.category_ids).length ? uuids(cp.category_ids) : null,
        is_personal: true, per_user_limit: 1, is_active: true, auto_assign_on_signup: false, campaign_slug: slug,
        description: `CRM kampanyası: ${name}`,
      }).select("id").single();
      if (error) return NextResponse.json({ error: `Kupon oluşturulamadı: ${error.message}` }, { status: 500 });
      couponId = c.id;
    }

    // 2) Kampanya kaydı
    const { data: st } = await sb.from("settings").select("store_name, smtp_from_name, smtp_from_email, smtp_user").limit(1).maybeSingle();
    const storeName = st?.store_name || "YeriHisset";
    const { data: camp, error: ce } = await sb.from("email_campaigns").insert({
      campaign_slug: slug, subject: email?.subject || name, html_body: email?.html || null, recipient_type: "crm",
      recipient_count: email ? mailTo.length : 0, status: email && mailTo.length ? "queued" : "sent", sent_at: new Date().toISOString(),
      coupon_id: couponId, assigned_count: cp ? assignTo.length : 0, audience: body.filters || null,
    }).select("id").single();
    if (ce) return NextResponse.json({ error: `Kampanya kaydedilemedi: ${ce.message}` }, { status: 500 });

    // 3) Atama — süre ATANDIĞI ANDAN (kişiye özel)
    if (couponId && assignTo.length) {
      const rows = assignTo.map((p) => ({ user_id: p.id, coupon_id: couponId, expires_at: expires!.toISOString(), campaign_id: camp.id }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await sb.from("user_coupons").upsert(rows.slice(i, i + 500), { onConflict: "user_id,coupon_id" });
        if (error) return NextResponse.json({ error: `Kupon atanamadı: ${error.message}` }, { status: 500 });
      }
    }

    // 4) E-posta kuyruğu (yalnız izinli; cron gönderirken izni yeniden denetler + çıkış bağlantısı ekler)
    let queued = 0;
    if (email && mailTo.length) {
      const scope = cp ? await scopeText(sb, cp.brand_ids, cp.category_ids) : "";
      const couponForMail = cp ? { type: cp.type, amount: Number(cp.amount), min_order_amount: Number(cp.min_order_amount || 0) } : null;
      const assigned = new Set(assignTo.map((p) => p.id));
      const rows = mailTo.map((p) => ({
        kind: "campaign", campaign_id: camp.id, recipient_email: p.email, subject: email.subject,
        html_body: campaignEmailHtml({ bodyHtml: email.html, firstName: p.first_name, coupon: assigned.has(p.id) ? couponForMail : null, expires, scope, slug, storeName }),
        from_name: st?.smtp_from_name || storeName, from_email: st?.smtp_from_email || st?.smtp_user || null, status: "pending",
      }));
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await sb.from("email_queue").insert(rows.slice(i, i + 200));
        if (!error) queued += Math.min(200, rows.length - i);
      }
    }
    return NextResponse.json({ ok: true, campaignId: camp.id, couponId, assigned: couponId ? assignTo.length : 0, queued, unconsented: people.length - mailTo.length });
  }

  // ── HOŞ GELDİN — ESKİ SİTE MÜŞTERİLERİ (kullanıcı 2026-12-01) ──
  if (body.op === "welcome_audience" || body.op === "welcome_send") {
    const source = String(body.source || "") as WelcomeSource;
    if (!WELCOME_SOURCES.includes(source)) return NextResponse.json({ error: "Kaynak geçersiz" }, { status: 400 });
    const { data: aud, error: ae } = await sb.rpc("crm_welcome_audience", { p_source: source });
    if (ae) return NextResponse.json({ error: ae.message }, { status: 500 });
    if (body.op === "welcome_audience") return NextResponse.json({ ok: true, rows: aud || [] });

    const { data: st } = await sb.from("settings").select("store_name, smtp_from_name, smtp_from_email, smtp_user").limit(1).maybeSingle();
    const storeName = st?.store_name || "YeriHisset";
    const from = { from_name: st?.smtp_from_name || storeName, from_email: st?.smtp_from_email || st?.smtp_user || null };
    const expires = new Date(Date.now() + WELCOME_COUPON.days * 86400_000);

    // Deneme: yalnız bana — iki örnek (izinsiz + şifresiz / izinli kuponlu); bağlantı benim hesabıma (şifrem var → giriş)
    if (body.test === true) {
      const { data: meP } = await sb.from("profiles").select("email, first_name").eq("id", user.id).maybeSingle();
      if (!meP?.email) return NextResponse.json({ error: "Hesabında e-posta yok" }, { status: 400 });
      const link = welcomeUrl(user.id, source);
      const variants = source === "woo_attipas"
        ? [{ consent: false, label: "[DENEME] " }]
        : [{ consent: false, label: "[DENEME · izinsiz] " }, { consent: true, label: "[DENEME · izinli] " }];
      const rows = variants.map((v) => ({
        kind: WELCOME_KIND, campaign_id: null, recipient_email: meP.email, subject: `${v.label}${welcomeSubject({ source, consent: v.consent })}`,
        html_body: buildEmailDocument(welcomeBodyHtml({ source, firstName: meP.first_name, consent: v.consent, hasPassword: false, link, couponExpires: expires,
          consentLink: consentUrl(user.id, false, "welcome_email") }), storeName),
        ...from, status: "pending",
      }));
      const { error } = await sb.from("email_queue").insert(rows);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true, test: true, queued: rows.length, to: meP.email });
    }

    const ids = new Set(uuids(body.userIds).slice(0, 50));
    if (!ids.size) return NextResponse.json({ error: "Kimse seçilmedi" }, { status: 400 });
    // Aynı kişiye ikinci kez gitmez (zaten gönderilmiş / kuyrukta olan atlanır)
    const people = ((aud as any[]) || []).filter((p) => ids.has(p.user_id) && p.email && !p.welcomed_at);
    if (!people.length) return NextResponse.json({ error: "Seçilenlerin hepsine zaten gönderilmiş" }, { status: 400 });

    // Kampanya kaydı + kupon kaynak başına BİR kez (10'ar gönderimler aynı raporda toplanır)
    const slug = welcomeSlug(source);
    let { data: camp } = await sb.from("email_campaigns").select("id, coupon_id, recipient_count, assigned_count")
      .eq("campaign_slug", slug).eq("recipient_type", "crm").order("sent_at", { ascending: true }).limit(1).maybeSingle();
    if (!camp) {
      let couponId: string | null = null;
      if (source === "woo_yerihisset") {
        const { data: br } = await sb.from("brands").select("id").eq("slug", WELCOME_COUPON.brandSlug).maybeSingle();
        if (!br?.id) return NextResponse.json({ error: "Dodura markası bulunamadı" }, { status: 500 });
        const { data: c, error } = await sb.from("coupons").insert({
          code: generateCouponCode(), name: "Hoş geldin — yeni site", type: "percentage", amount: WELCOME_COUPON.percent, min_order_amount: 0,
          brand_ids: [br.id], category_ids: null, is_personal: true, per_user_limit: 1, is_active: true, auto_assign_on_signup: false,
          campaign_slug: slug, description: "Hoş geldin e-postası (eski site müşterileri) — yalnız Dodura, kişiye atandığı andan 30 gün",
        }).select("id").single();
        if (error) return NextResponse.json({ error: `Kupon oluşturulamadı: ${error.message}` }, { status: 500 });
        couponId = c.id;
      }
      const { data: cc, error: ce } = await sb.from("email_campaigns").insert({
        campaign_slug: slug, subject: source === "woo_attipas" ? "Hoş geldin — eski Attipas müşterileri" : "Hoş geldin — eski YeriHisset müşterileri",
        html_body: null, recipient_type: "crm", recipient_count: 0, status: "sending", sent_at: new Date().toISOString(),
        coupon_id: couponId, assigned_count: 0, audience: { source },
      }).select("id, coupon_id, recipient_count, assigned_count").single();
      if (ce) return NextResponse.json({ error: `Kampanya kaydedilemedi: ${ce.message}` }, { status: 500 });
      camp = cc;
    }

    // Kupon: herkesin hesabına (izin şartı yok — e-postada izinsize indirim yazmaz, sepetinde görür); zaten varsa dokunulmaz
    let assigned = 0;
    if (camp.coupon_id) {
      const rows = people.map((p) => ({ user_id: p.user_id, coupon_id: camp.coupon_id, expires_at: expires.toISOString(), campaign_id: camp.id }));
      const { data: ins, error } = await sb.from("user_coupons").upsert(rows, { onConflict: "user_id,coupon_id", ignoreDuplicates: true }).select("user_id");
      if (error) return NextResponse.json({ error: `Kupon atanamadı: ${error.message}` }, { status: 500 });
      assigned = (ins as any[])?.length ?? 0;
    }

    const mails = people.map((p) => ({
      kind: WELCOME_KIND, campaign_id: camp.id, recipient_email: p.email, subject: welcomeSubject({ source, consent: !!p.consent }),
      html_body: buildEmailDocument(welcomeBodyHtml({ source, firstName: p.first_name, consent: !!p.consent, hasPassword: !!p.has_password,
        link: welcomeUrl(p.user_id, source), couponExpires: camp.coupon_id ? expires : null,
        consentLink: p.consent ? null : consentUrl(p.user_id, false, "welcome_email") }), storeName),
      ...from, status: "pending",
    }));
    const { error: qe } = await sb.from("email_queue").insert(mails);
    if (qe) return NextResponse.json({ error: `E-postalar kuyruğa alınamadı: ${qe.message}` }, { status: 500 });
    await sb.from("email_campaigns").update({
      recipient_count: Number(camp.recipient_count || 0) + mails.length, assigned_count: Number(camp.assigned_count || 0) + assigned, status: "queued",
    }).eq("id", camp.id);
    return NextResponse.json({ ok: true, queued: mails.length, assigned, skipped: ids.size - people.length });
  }

  if (body.op === "report") {
    const { data: camps } = await sb.from("email_campaigns")
      .select("id, campaign_slug, subject, sent_at, status, recipient_count, assigned_count, coupon_id, coupons(name, type, amount)")
      .eq("recipient_type", "crm").order("sent_at", { ascending: false }).limit(50);
    const out: any[] = [];
    for (const c of (camps as any[]) || []) {
      const [{ count: sent }, { count: pending }] = await Promise.all([
        sb.from("email_queue").select("id", { count: "exact", head: true }).eq("campaign_id", c.id).eq("status", "sent"),
        sb.from("email_queue").select("id", { count: "exact", head: true }).eq("campaign_id", c.id).in("status", ["pending", "processing"]),
      ]);
      let used = 0, revenue = 0;
      if (c.coupon_id) {
        const { data: oc } = await sb.from("order_coupons").select("order_id, counted, orders(total_amount, refunded_amount, status, payment_status)").eq("coupon_id", c.coupon_id);
        for (const r of (oc as any[]) || []) {
          const o = r.orders;
          if (!o || o.status === "cancelled" || !["paid", "partial_refund", "refunded"].includes(o.payment_status)) continue;
          used++;
          revenue += Number(o.total_amount || 0) - Number(o.refunded_amount || 0);
        }
      }
      out.push({ ...c, sent: sent ?? 0, pending: pending ?? 0, used, revenue: Math.round(revenue * 100) / 100 });
    }
    return NextResponse.json({ ok: true, campaigns: out });
  }

  return NextResponse.json({ error: "Geçersiz işlem" }, { status: 400 });
}
