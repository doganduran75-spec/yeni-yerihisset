import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { rateLimited } from "@/lib/rate-limit";
import { isBotIp } from "@/lib/traffic-source";

/* eslint-disable @typescript-eslint/no-explicit-any */

// First-party analitik toplama uç noktası (Yol B).
// Client (src/lib/track.ts) buraya event yığını gönderir. IP server-side
// header'dan alınır (client'a güvenilmez). service_role ile yazar (RLS atlar).

// Kaydedilecek event türleri — allowlist (çöp/abuse engeli).
const ALLOWED = new Set([
  "page_view", "hero_click", "category_click", "brand_click", "size_filter",
  "view_item", "add_to_cart", "quick_buy", "remove_from_cart", "search",
  "coupon_apply", "begin_checkout", "checkout_step", "purchase", "opportunity_click", "campaign_landing",
  "story_ab", // hikâye testi: ilk ziyarette hikâyeyi gördü / görmedi (lib/track.ts, 2026-12-06)
]);

const BOT_RE = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegram|headless|python-requests|curl|wget|axios|node-fetch|lighthouse|pingdom|uptime/i;

function clientIp(req: NextRequest): string | null {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip") || null;
}

function deviceFrom(ua: string): string {
  if (/ipad|tablet/i.test(ua)) return "tablet";
  if (/mobi|android|iphone/i.test(ua)) return "mobile";
  return "desktop";
}

// Yönetici mi? (kullanıcı 2026-12-12: istatistikte yönetici ayıklansın) — tarayıcı işareti (body.staff) yoksa da giriş yapan
// yöneticinin ziyareti işaretlenir. Küçük önbellek (10 dk, en çok 200 kişi — sınırsız büyümesin).
const staffCache = new Map<string, { at: number; v: boolean }>();
async function isAdminUser(supabase: any, userId: string | null): Promise<boolean> {
  if (!userId) return false;
  const c = staffCache.get(userId);
  if (c && Date.now() - c.at < 600_000) return c.v;
  const { data } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  const v = data?.role === "admin";
  if (staffCache.size >= 200) staffCache.clear();
  staffCache.set(userId, { at: Date.now(), v });
  return v;
}

// Ayarlar › Çerez onayı (settings.cookie_consent_strict): false = deneme modu, true = KVKK modu. 60 sn önbellek.
let modeCache: { at: number; strict: boolean } | null = null;
async function strictMode(supabase: any): Promise<boolean> {
  if (modeCache && Date.now() - modeCache.at < 60_000) return modeCache.strict;
  const { data, error } = await supabase.from("settings").select("cookie_consent_strict").limit(1).maybeSingle();
  const strict = error ? true : data?.cookie_consent_strict === true; // okunamazsa güvenli taraf
  modeCache = { at: Date.now(), strict };
  return strict;
}

// Tarayıcı modu öğrenir (src/lib/track.ts) — seçim yapılmamışken tam kayıt mı, kimliksiz sayım mı
export async function GET() {
  const strict = await strictMode(createAdminClient());
  return NextResponse.json({ strict }, { headers: { "Cache-Control": "public, max-age=60" } });
}

export async function POST(req: NextRequest) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "geçersiz" }, { status: 400 });
  }
  const supabase0 = createAdminClient() as any;
  const ua0 = req.headers.get("user-agent") || "";

  // 1) Çerez seçimi: onay defteri + bu ziyaretin satırında seçim; istatistik reddedildiyse ziyaret anonimleşir
  if (body?.consent && typeof body.consent === "object") {
    const stats = body.consent.stats === true, marketing = body.consent.marketing === true;
    const consent = stats && marketing ? "accepted" : !stats && !marketing ? "rejected" : "custom";
    const sid = typeof body.session_id === "string" && /^[0-9a-f-]{36}$/i.test(body.session_id) ? body.session_id : null;
    try {
      const strict = await strictMode(supabase0);
      await supabase0.from("consent_log").insert({ session_id: sid, stats, marketing, mode: strict ? "strict" : "open" });
      if (sid) {
        const upd: Record<string, unknown> = { consent, consent_at: new Date().toISOString() };
        if (!stats) Object.assign(upd, { ip: null, user_agent: null, user_id: null, contact_id: null });
        await supabase0.from("analytics_sessions").update(upd).eq("session_id", sid);
        if (!stats) await supabase0.from("analytics_events").update({ user_id: null }).eq("session_id", sid);
      }
    } catch (e: any) { console.error("[api/track] consent", e?.message || e); }
    return NextResponse.json({ ok: true });
  }

  // 2) Kimliksiz sayım (istatistik izni yok): yalnız gün · sayfa · kaynak · cihaz; IP / kimlik saklanmaz
  if (body?.anon === true) {
    if (BOT_RE.test(ua0) || isBotIp(clientIp(req))) return NextResponse.json({ ok: true, bot: true });
    if (rateLimited("track-anon", clientIp(req) || "?", 300, 600_000)) return NextResponse.json({ ok: true });
    const views: any[] = Array.isArray(body.views) ? body.views.slice(0, 20) : [];
    const device = deviceFrom(ua0);
    for (const v of views) {
      if (typeof v?.path !== "string") continue;
      await supabase0.rpc("analytics_anon_hit", { p_path: v.path.slice(0, 200), p_source: String(v.source || "(doğrudan)").slice(0, 80), p_device: device, p_n: 1 }).then(() => {}, () => {});
    }
    return NextResponse.json({ ok: true, anon: views.length });
  }

  // KVKK modunda istatistik izni olmadan tam kayıt yapılmaz (eski / hatalı istemciye karşı sunucu koruması)
  if (body?.cs !== "1" && await strictMode(supabase0)) {
    const views = (Array.isArray(body?.events) ? body.events : []).filter((e: any) => e?.type === "page_view" && typeof e.path === "string").slice(0, 20);
    const device = deviceFrom(ua0);
    if (!BOT_RE.test(ua0) && !isBotIp(clientIp(req))) for (const v of views) await supabase0.rpc("analytics_anon_hit", { p_path: v.path.slice(0, 200), p_source: "(site içi)", p_device: device, p_n: 1 }).then(() => {}, () => {});
    return NextResponse.json({ ok: true, anon: views.length });
  }

  const sessionId: string | undefined = body?.session_id;
  let events: any[] = Array.isArray(body?.events) ? body.events.slice(0, 50) : [];
  if (!sessionId || events.length === 0) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  const ua = req.headers.get("user-agent") || "";
  // Bot: tarayıcı kimliği ya da Gmail denetimi / Tor çıkışı adresi (src/lib/traffic-source.ts › isBotIp)
  const isBot = BOT_RE.test(ua) || isBotIp(clientIp(req));
  // Yönetici panelinin kendi sayfaları kaydedilmez (eski istemciden gelirse de)
  events = events.filter((e) => !(typeof e?.path === "string" && (e.path === "/admin" || e.path.startsWith("/admin/"))));
  if (!events.length) return NextResponse.json({ ok: true, skipped: true });
  const supabase = createAdminClient();

  try {
    // Oturum: ilk temasta oluştur (UTM/kaynak/IP burada dondurulur),
    // sonraki flush'larda yalnız last_seen/sayaç ve dolan kimlik güncellenir.
    const existing = await (supabase as any)
      .from("analytics_sessions").select("session_id, user_id, contact_id, event_count, utm_source, referrer, landing_path, is_staff").eq("session_id", sessionId).maybeSingle();

    const userId = body?.user_id || null;

    if (!existing.data) {
      await (supabase as any).from("analytics_sessions").insert({
        session_id: sessionId,
        user_id: userId,
        utm_source: body?.utm?.source || null,
        utm_medium: body?.utm?.medium || null,
        utm_campaign: body?.utm?.campaign || null,
        utm_content: body?.utm?.content || null,
        utm_term: body?.utm?.term || null,
        referrer: body?.referrer || null,
        landing_path: body?.landing_path || null,
        ip: clientIp(req),
        user_agent: ua.slice(0, 400),
        device: deviceFrom(ua),
        is_bot: isBot,
        is_staff: body?.staff === true || await isAdminUser(supabase, userId),
        event_count: events.length,
        last_seen_at: new Date().toISOString(),
      });
    } else {
      const upd: Record<string, unknown> = {
        last_seen_at: new Date().toISOString(),
        event_count: (existing.data.event_count || 0) + events.length,
        user_id: existing.data.user_id || userId,   // ilk dolanı koru
      };
      // Oturumun ortasında yönetici girişi yapıldıysa ziyaret yönetici sayılır
      if (!existing.data.is_staff && (body?.staff === true || await isAdminUser(supabase, existing.data.user_id || userId))) upd.is_staff = true;
      // Giriş sayfası / geldiği site ilk kayıtta boş kaldıysa sonraki gönderimde doldur (2026-11-30)
      if (!existing.data.landing_path && body?.landing_path) upd.landing_path = body.landing_path;
      if (!existing.data.referrer && body?.referrer) upd.referrer = body.referrer;
      // Kaynaksız (doğrudan) oturum sonradan ref/kampanya linkiyle devam ettiyse
      // kaynağı sonradan işle → aynı kişi tek kayıt ("anonim → ref → üye").
      if (!existing.data.utm_source && body?.utm?.source) {
        upd.utm_source = body.utm.source;
        upd.utm_medium = body.utm.medium || null;
        upd.utm_campaign = body.utm.campaign || null;
        upd.utm_content = body.utm.content || null;
        upd.utm_term = body.utm.term || null;
      }
      await (supabase as any).from("analytics_sessions").update(upd).eq("session_id", sessionId);
    }

    // SATIŞ ÇİFT SAYILMASIN (kullanıcı 2026-12-12, 7 günlük istatistik: 06.12 siparişi, sipariş sonuç sayfası başka
    // sekmede / ziyarette yeniden açılınca ikinci kez "SATIN ALDI" yazıldı → 5 satış / ₺19.949 görünüyordu, gerçeği 4).
    // Aynı sipariş numarasına ait satın alma zaten kayıtlıysa (son 60 gün) yenisi yazılmaz.
    const seenOrders = new Set<string>();
    const buyIds = [...new Set(events.filter((e) => e?.type === "purchase" && typeof e?.meta?.order_id === "string")
      .map((e) => String(e.meta.order_id).slice(0, 64)))];
    if (buyIds.length) {
      const { data: prev } = await (supabase as any).from("analytics_events").select("meta")
        .eq("event_type", "purchase").in("meta->>order_id", buyIds)
        .gte("created_at", new Date(Date.now() - 60 * 86_400_000).toISOString());
      for (const p of prev || []) if (p?.meta?.order_id) seenOrders.add(String(p.meta.order_id));
    }

    const rows = events
      .filter((e) => ALLOWED.has(e?.type))
      .filter((e) => {
        if (e.type !== "purchase") return true;
        const oid = typeof e?.meta?.order_id === "string" ? String(e.meta.order_id).slice(0, 64) : "";
        if (!oid) return true;
        if (seenOrders.has(oid)) return false;
        seenOrders.add(oid); // aynı gönderimde iki kez gelirse de bir kez yazılır
        return true;
      })
      .map((e) => ({
        session_id: sessionId,
        user_id: userId,
        event_type: e.type,
        path: typeof e.path === "string" ? e.path.slice(0, 300) : null,
        meta: e.meta ?? null,
        created_at: e.ts ? new Date(e.ts).toISOString() : new Date().toISOString(),
      }));

    if (rows.length) await (supabase as any).from("analytics_events").insert(rows);

    return NextResponse.json({ ok: true, stored: rows.length });
  } catch (err: any) {
    console.error("[api/track]", err?.message || err);
    // Takip kritik değil — hata bile olsa client'ı bloklamayalım.
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
