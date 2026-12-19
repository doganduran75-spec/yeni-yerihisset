import { buildSales, type SaleOrder } from "@/lib/order-sales";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { historyPoint } from "@/lib/server-health";
import { isBotSession, sessionSource } from "@/lib/traffic-source";
import { buildAnalysisPack, type PackSession } from "@/lib/analysis-pack";

/* eslint-disable @typescript-eslint/no-explicit-any */

// ANALİZ PAKETİ (kullanıcı 2026-12-01) — GET ?days=3 → düz metin: ziyaretçi + sunucu + hata + e-posta + sipariş, saat saat.
// Yalnız admin. Pano › Sunucu Sağlığı kartındaki "Analiz paketi" düğmesi. Metni src/lib/analysis-pack.ts yazar.
export const dynamic = "force-dynamic";

async function all(make: (from: number, to: number) => any): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; from < 60000; from += 1000) {
    const { data, error } = await make(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function GET(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const sb = createAdminClient() as any;
  const { data: me } = await sb.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Yetkisiz" }, { status: 403 });

  const days = Math.min(7, Math.max(1, Number(req.nextUrl.searchParams.get("days")) || 3));
  const to = new Date();
  const since = new Date(to.getTime() - days * 86400_000).toISOString();
  try {
    const [sess, evs, runs, errs, mails, orders, blocks] = await Promise.all([
      all((f, t) => sb.from("analytics_sessions").select("session_id, started_at, user_id, ip, device, referrer, landing_path, utm_source, utm_medium, utm_campaign, is_bot, is_staff")
        .gte("started_at", since).order("started_at").range(f, t)),
      all((f, t) => sb.from("analytics_events").select("session_id, event_type, path, meta, created_at")
        .gte("created_at", since).order("created_at").range(f, t)),
      all((f, t) => sb.from("server_health_runs").select("created_at, status, checks").gte("created_at", since).order("created_at").range(f, t)),
      all((f, t) => sb.from("client_errors").select("created_at, kind, path, message").gte("created_at", since).order("created_at", { ascending: false }).range(f, t)),
      all((f, t) => sb.from("email_queue").select("created_at, sent_at, kind, status").gte("created_at", since).order("created_at").range(f, t)),
      all((f, t) => sb.from("orders").select("id, created_at, order_number, channel, import_source, status, payment_status, total_amount, refunded_amount, attribution, user_id").gte("created_at", since).order("created_at").range(f, t)),
      all((f, t) => sb.from("bot_blocks").select("created_at, endpoint").gte("created_at", since).order("created_at").range(f, t)).catch(() => []),
    ]);
    // Kampanya izni (2026-12-12): toplam izinli / üye + dönemdeki değişiklikler (kaynağıyla)
    const [cg, cm, clog] = await Promise.all([
      sb.from("profiles").select("id", { count: "exact", head: true }).eq("marketing_consent", true).is("deleted_at", null),
      sb.from("profiles").select("id", { count: "exact", head: true }).is("deleted_at", null),
      all((f, t) => sb.from("marketing_consent_log").select("created_at, granted, source").gte("created_at", since).order("created_at").range(f, t)).catch(() => []),
    ]);

    // Regresyon test üyeleri (…@yerihisset.test): paket deploy testi sürerken indirilirse test siparişleri listeye düşüyordu
    // (2026-12-12 20:29–20:32, 40 sipariş — test bitince silinir). Onların siparişleri sayılmaz.
    const { data: testUsers } = await sb.from("profiles").select("id").ilike("email", "%@yerihisset.test");
    const testIds = new Set((testUsers || []).map((p: { id: string }) => p.id));
    const uids = [...new Set(sess.map((s) => s.user_id).filter(Boolean))] as string[];
    const admins = new Set<string>();
    for (let i = 0; i < uids.length; i += 100) {
      const { data } = await sb.from("profiles").select("id").in("id", uids.slice(i, i + 100)).eq("role", "admin");
      for (const p of data || []) admins.add(p.id);
    }
    const bySession = new Map<string, any[]>();
    for (const e of evs) (bySession.get(e.session_id) ?? bySession.set(e.session_id, []).get(e.session_id)!).push(e);

    const sessions: PackSession[] = sess.map((s) => {
      const ev = bySession.get(s.session_id) || [];
      return {
        start: s.started_at, source: sessionSource(s), campaign: s.utm_campaign || null, device: s.device || null, ip: s.ip || null,
        landing: s.landing_path || null, member: s.user_id ? `üye-${String(s.user_id).slice(0, 4)}` : null,
        admin: !!s.is_staff || (!!s.user_id && admins.has(s.user_id)), bot: isBotSession(s, ev),
        events: ev.map((e) => ({ t: e.created_at, type: e.event_type, path: e.path, meta: e.meta })),
      };
    });

    // Satış = sipariş (src/lib/order-sales.ts): ziyaret kaydında satın alma adımı varsa o ziyaretin kaynağı, yoksa siparişin reklam kaynağı
    const boughtIn = new Map<string, { source: string; campaign: string | null }>();
    for (const s of sessions) for (const e of s.events) if (e.type === "purchase" && typeof e.meta?.order_id === "string" && !s.bot && !s.admin) boughtIn.set(e.meta.order_id, { source: s.source, campaign: s.campaign });
    const adminBuyers = new Set<string>();
    {
      const buyerIds = [...new Set(orders.map((o) => o.user_id).filter(Boolean))] as string[];
      for (let i = 0; i < buyerIds.length; i += 100) {
        const { data } = await sb.from("profiles").select("id").in("id", buyerIds.slice(i, i + 100)).eq("role", "admin");
        for (const p of data || []) adminBuyers.add(p.id);
      }
    }
    const sales = buildSales(orders as SaleOrder[], (id) => boughtIn.get(id), sessionSource, (o) => testIds.has(o.user_id) || adminBuyers.has(String(o.user_id || "")));

    const text = buildAnalysisPack({
      from: since, to: to.toISOString(), days, sessions,
      points: runs.map(historyPoint),
      errors: errs.filter((e) => !/REGRESYON/i.test(String(e.message || ""))).map((e) => ({ t: e.created_at, kind: e.kind, path: e.path, message: e.message })),
      emails: mails.map((m) => ({ t: m.sent_at || m.created_at, kind: m.kind || "campaign", status: m.status })),
      orders: orders.filter((o) => !testIds.has(o.user_id)).map((o) => ({ t: o.created_at, number: o.order_number, channel: o.channel, status: o.status, payment: o.payment_status, total: Number(o.total_amount || 0) })),
      botBlocks: blocks.map((b) => ({ t: b.created_at, endpoint: b.endpoint })),
      sales: sales.map(({ t, total, source, campaign, tracked }) => ({ t, total, source, campaign, tracked })),
      consent: { granted: cg.count ?? 0, members: cm.count ?? 0, log: (clog as any[]).map((r) => ({ t: r.created_at, granted: !!r.granted, source: String(r.source || "") })) },
    });
    return new NextResponse(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Okunamadı" }, { status: 500 });
  }
}
