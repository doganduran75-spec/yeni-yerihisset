/* eslint-disable @typescript-eslint/no-explicit-any */
// TELEGRAM BİLDİRİMLERİ (kullanıcı isteği 2026-11-01) — yalnız sunucuda.
// Konu bazlı (parametrik, Ayarlar › Entegrasyonlar › Telegram). Kuyruk: telegram_outbox (migration 20261159).
//   new_order: veritabanı tetikleyicisi her kanaldaki yeni siparişi kuyruğa ekler. İşleyici ~15 sn sonra mesajı
//   gönderir (sipariş no, müşteri, ürünler, stok kaçtan kaça düştü); pazaryeri / Google gönderimleri bitince
//   (en çok ~10 dk) AYNI mesajı günceller: hangi entegrasyon tetiklendi, güncellendi ya da hata verdi.
// Diğer konular (migration 20261160): stok talebi / iade-değişim talebi / müşteri mesajı tetikleyiciyle kuyruğa girer;
// entegrasyon hatası + günlük özet dakikalık işleyicide taranır; sunucu uyarısı e-postayla aynı anda (notifyServerAlert).
// Çağıranlar: dakikalık cron (/api/cron/marketplace-sync) + site siparişinden hemen sonra kickTelegram().
// Test siparişi (@….test üye / REGRESYON-TEST ürün) GÖNDERİLMEZ. Token hiçbir yanıtta / hata metninde dönmez.
import { createAdminClient } from "@/lib/supabase-admin";
import { caseReasonLabel, contactPrefLabel } from "@/lib/order-next-step";
import { isTestEmail } from "@/lib/mail-guard";
import { EMAIL_KIND_LABEL } from "@/lib/email-approval";

type SB = any;

/** Konular — yeni konu buraya eklenir; ready=false olanlar panelde "yakında" görünür. */
export const TELEGRAM_TOPICS = [
  { key: "new_order", label: "Yeni sipariş", desc: "Sipariş no, müşteri, ürünler, stok kaçtan kaça düştü, siparişten sonra güncellenen entegrasyonlar", ready: true },
  { key: "stock_request", label: "Yeni stok talebi", desc: "Müşteri “stoğa gelince haber ver” dedi: ürün, numara, o numarayı bekleyen kişi sayısı (elle eklediğin hariç)", ready: true },
  { key: "after_sale_request", label: "İade / değişim talebi + “oldu”", desc: "Müşteri siparişinde iade ya da değişim istedi (sebep, istenen numara, not) ya da “ayakkabı oldu” dedi (hangi ürün, numara)", ready: true },
  { key: "customer_message", label: "Müşteri mesajı", desc: "Müşteri sipariş ekranından mesaj yazdı", ready: true },
  { key: "integration_error", label: "Entegrasyon hatası", desc: "Paraşüt faturası, pazaryeri fatura yükleme, Trendyol işleme al, kargo (Basit Kargo / Kargonomi), pazaryeri stok, Google gönderimi hata verdi", ready: true },
  { key: "site_error", label: "Site hatası (müşteri)", desc: "Müşterinin karşılaştığı hata dakikasında: kart / havale başlatılamadı, ödeme başarısız ya da siparişle eşleşmedi, sayfa çöktü, sunucu hatası. Ayrıca gündüz saatlerinde ziyaretçi ödeme adımına geldiği halde 4 saattir site siparişi yoksa uyarı. Varsayılan açık", ready: true },
  { key: "email_approval", label: "E-posta onayı", desc: "Müşteriye ilk kez gidecek bir e-posta türü onayını bekliyor (tür + konu). Varsayılan açık", ready: true },
  { key: "server_alert", label: "Sunucu / sistem uyarısı", desc: "Sunucu sağlığı uyarısı (disk, yedek, yeni IP’den SSH girişi, zamanlanmış görev durdu…) ve “giderildi”", ready: true },
  { key: "daily_summary", label: "Günlük özet (periyodik)", desc: "Her sabah seçtiğin saatte (yarım saat adımlı): dünkü satış (kanal kırılımı), bekleyen işler, stok talepleri, sunucu durumu", ready: true },
] as const;
export type TelegramTopic = (typeof TELEGRAM_TOPICS)[number]["key"];

export type TelegramConfig = { enabled: boolean; token: string; chatId: string; topics: Record<string, boolean>; dailyHour: number; dailyMinute: number };

export async function getTelegramConfig(sb: SB): Promise<TelegramConfig> {
  const { data } = await sb.from("settings")
    .select("telegram_enabled, telegram_bot_token, telegram_chat_id, telegram_topics, telegram_daily_hour, telegram_daily_minute")
    .order("id", { ascending: true }).limit(1).maybeSingle();
  return {
    enabled: !!data?.telegram_enabled,
    token: String(data?.telegram_bot_token || "").trim(),
    chatId: String(data?.telegram_chat_id || "").trim(),
    // site_error varsayılan AÇIK (canlıda müşteri hatası kaçmasın — kullanıcı 2026-11-15); panelde kapatılırsa false kaydedilir
    topics: { site_error: true, email_approval: true, ...((data?.telegram_topics && typeof data.telegram_topics === "object") ? data.telegram_topics : { new_order: true }) },
    dailyHour: Number.isInteger(data?.telegram_daily_hour) ? data.telegram_daily_hour : 9,
    dailyMinute: Number.isInteger(data?.telegram_daily_minute) ? data.telegram_daily_minute : 0, // MIG 20261199
  };
}

export const TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,}$/;

/** Bot API çağrısı. Hata metninde adres (token) YOK — yalnız Telegram'ın açıklaması. */
export async function tgCall(token: string, method: string, body?: Record<string, unknown>): Promise<any> {
  if (!TOKEN_RE.test(token)) throw new Error("Bot token biçimi geçersiz");
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(15000), cache: "no-store",
    });
  } catch {
    throw new Error("Telegram'a bağlanılamadı");
  }
  const j: any = await res.json().catch(() => null);
  if (!j?.ok) {
    const d = String(j?.description || `HTTP ${res.status}`);
    const hint = res.status === 401 ? " (token geçersiz ya da iptal edilmiş)" : res.status === 403 ? " (bot engellenmiş ya da sohbete yazamıyor — Telegram'da bota /start yaz)" : "";
    throw new Error(`Telegram: ${d}${hint}`);
  }
  return j.result;
}

export async function tgSend(cfg: TelegramConfig, text: string): Promise<number> {
  const r = await tgCall(cfg.token, "sendMessage", { chat_id: cfg.chatId, text, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
  return Number(r?.message_id);
}

async function tgEdit(cfg: TelegramConfig, messageId: number, text: string): Promise<void> {
  try {
    await tgCall(cfg.token, "editMessageText", { chat_id: cfg.chatId, message_id: messageId, text, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
  } catch (e: any) {
    if (!/not modified/i.test(e?.message || "")) throw e;
  }
}

// ─── Yeni sipariş mesajı ─────────────────────────────────────────────────────

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const tl = (n: unknown) => `₺${Number(n || 0).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const parseJson = (v: unknown) => { if (v && typeof v === "object") return v as any; try { return JSON.parse(String(v || "")); } catch { return null; } };

const PAY: Record<string, string> = { bank_transfer: "Havale/EFT", iyzico: "Kart", garanti: "Kart (Garanti)", credit_card: "Kart", store_credit: "YeriHisset Kredisi" };
const PAY_ST: Record<string, string> = { pending: "ödeme bekleniyor", paid: "ödendi", failed: "ödeme başarısız" };
const MP: Record<string, string> = { trendyol: "Trendyol", hepsiburada: "Hepsiburada", amazon: "Amazon" };

export const SETTLE_MS = 10 * 60_000; // entegrasyon sonucu en çok bu kadar beklenir
const STORE_URL = () => process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
const on = (cfg: TelegramConfig, topic: string) => cfg.enabled && !!cfg.token && !!cfg.chatId && !!cfg.topics?.[topic];

/** Sipariş kimliği (no + müşteri adı) ve test mi — talep / mesaj bildirimleri için. */
async function orderIdentity(sb: SB, orderId: string) {
  const { data: o } = await sb.from("orders")
    .select("id, order_number, external_order_number, channel, customer_name, customer_email, shipping_address, user_id").eq("id", orderId).maybeSingle();
  if (!o) return null;
  let profile: any = null;
  if (o.user_id) profile = (await sb.from("profiles").select("first_name, last_name, email").eq("id", o.user_id).maybeSingle()).data;
  const { data: its } = await sb.from("order_items").select("title, products(title)").eq("order_id", orderId);
  const addr = parseJson(o.shipping_address);
  return {
    no: o.order_number ? `YH${o.order_number}` : o.external_order_number || o.id.slice(0, 8).toUpperCase(),
    name: o.customer_name || addr?.name || [addr?.first_name, addr?.last_name].filter(Boolean).join(" ") || [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "—",
    test: isTestEmail(profile?.email) || isTestEmail(o.customer_email)
      || ((its as any[]) || []).some((i) => /^REGRESYON-TEST/.test(String(i.products?.title || i.title || ""))),
    link: `${STORE_URL()}/admin/orders?id=${o.id}`,
  };
}

/** Stok talebi / iade-değişim talebi / müşteri mesajı → mesaj (test kaydı: test=true). */
async function composeRefMessage(sb: SB, topic: string, id: string): Promise<{ text: string; settled: boolean; test: boolean } | null> {
  if (topic === "stock_request") {
    const { data: n } = await sb.from("stock_notifications").select("id, product_id, variant_id, user_id, email, contact_id, created_at").eq("id", id).maybeSingle();
    if (!n) return null;
    const { data: p } = await sb.from("products").select("title").eq("id", n.product_id).maybeSingle();
    const { data: v } = n.variant_id ? await sb.from("product_variants").select("stock, variant_options(value)").eq("id", n.variant_id).maybeSingle() : { data: null };
    let w = sb.from("stock_notifications").select("id", { count: "exact", head: true }).eq("status", "pending").eq("product_id", n.product_id);
    w = n.variant_id ? w.eq("variant_id", n.variant_id) : w.is("variant_id", null);
    const { count: waiting } = await w;
    const { count: allWaiting } = await sb.from("stock_notifications").select("id", { count: "exact", head: true }).eq("status", "pending").eq("product_id", n.product_id);
    let memberEmail: string | null = null;
    if (n.user_id) memberEmail = (await sb.from("profiles").select("email").eq("id", n.user_id).maybeSingle()).data?.email ?? null;
    const test = isTestEmail(n.email) || isTestEmail(memberEmail) || /^REGRESYON-TEST/.test(String(p?.title || ""));
    const size = v?.variant_options?.value;
    const stock = Number(v?.stock ?? 0);
    const text = [
      "🔔 <b>Yeni stok talebi</b>",
      `${esc(p?.title || "Ürün")}${size ? ` · <b>${esc(size)}</b>` : ""}`,
      `Kişi: ${n.user_id ? "üye" : "misafir"}${n.email || memberEmail ? " (e-postalı — stok gelince otomatik haber gider)" : " (e-postasız — elden haber ver)"}`,
      `Bu numarayı bekleyen: <b>${waiting ?? 1}</b> kişi${(allWaiting ?? 0) > (waiting ?? 0) ? ` · ürünün tüm numaraları: ${allWaiting}` : ""}`,
      ...(n.variant_id && stock > 0 ? [`⚠️ Bu numara şu an stokta (${stock}) — haber verilebilir`] : []),
      "",
      `<a href="${STORE_URL()}/admin/crm/stock-notifications">Stok bildirimleri</a>`,
    ].join("\n");
    return { text, settled: true, test };
  }
  if (topic === "after_sale_request") {
    const { data: c } = await sb.from("order_cases").select("id, order_id, kind, status, reason, customer_note, items, return_method, contact_pref").eq("id", id).maybeSingle();
    if (!c) return null;
    const o = await orderIdentity(sb, c.order_id);
    if (!o) return null;
    const wants = ((c.items as any[]) || []).map((i) => i?.want_label).filter(Boolean);
    // Talepteki ürünler: ad + numara + ürün kodu (kullanıcı 2026-11-06) — embed'siz (self-host PostgREST)
    const itemIds = ((c.items as any[]) || []).map((i) => i?.order_item_id).filter(Boolean);
    const lines: string[] = [];
    if (itemIds.length) {
      const { data: its } = await sb.from("order_items").select("id, product_id, variant_id, title, variant_name, size_label, sku, quantity").in("id", itemIds);
      const rows = (its as any[]) || [];
      const pids = [...new Set(rows.map((r) => r.product_id).filter(Boolean))], vids = [...new Set(rows.map((r) => r.variant_id).filter(Boolean))];
      const [{ data: ps }, { data: vs }] = await Promise.all([
        pids.length ? sb.from("products").select("id, title").in("id", pids) : Promise.resolve({ data: [] as any[] }),
        vids.length ? sb.from("product_variants").select("id, sku").in("id", vids) : Promise.resolve({ data: [] as any[] }),
      ]);
      const pt = new Map(((ps as any[]) || []).map((p) => [p.id, p.title])), vs2 = new Map(((vs as any[]) || []).map((v) => [v.id, v.sku]));
      for (const id of itemIds) {
        const r = rows.find((x) => x.id === id);
        if (!r) continue;
        const name = pt.get(r.product_id) || r.title || "Ürün";
        const size = r.size_label || r.variant_name;
        const sku = vs2.get(r.variant_id) || r.sku;
        lines.push(`• ${esc(name)}${size ? ` · <b>${esc(size)}</b>` : ""}${sku ? ` · <code>${esc(sku)}</code>` : ""}${Number(r.quantity) > 1 ? ` · ${r.quantity} adet` : ""}`);
      }
    }
    const text = [
      // "Olmadı" (status talk, 2026-12-20): müşteri numara seçmedi → konuş
      `${c.kind === "exchange" && c.status === "talk" ? "🗣️ <b>Olmadı — müşteriyle konuş</b>" : c.kind === "exchange" ? "🔁 <b>Değişim talebi</b>" : c.kind === "cancel" ? "❌ <b>Müşteri iptali — ücret iadesi</b>" : "↩️ <b>İade talebi</b>"}`,
      `<b>${esc(o.no)}</b> — ${esc(o.name)}`,
      ...lines,
      ...(c.reason ? [`Sebep: ${esc(caseReasonLabel(c.reason))}`] : []),
      ...(wants.length ? [`İstenen: ${esc(wants.join(", "))}`] : []),
      ...(c.contact_pref ? [`Ulaşım: <b>${esc(contactPrefLabel(c.contact_pref))}</b>`] : []),
      ...(c.customer_note ? [`Not: <i>${esc(String(c.customer_note).slice(0, 300))}</i>`] : []),
      "",
      `<a href="${o.link}">Siparişi aç</a>`,
    ].join("\n");
    return { text, settled: true, test: o.test };
  }
  if (topic === "customer_message") {
    const { data: m } = await sb.from("messages").select("id, order_id, content, sender_role").eq("id", id).maybeSingle();
    // Pazaryeri müşteri sorusu (Trendyol; marketplace_questions, MIG 20261184) aynı konuda bildirilir
    if (!m) {
      const { data: q } = await sb.from("marketplace_questions").select("id, channel, question, product_name, user_name, external_id").eq("id", id).maybeSingle();
      if (!q) return null;
      const text = [
        `❓ <b>${q.channel === "trendyol" ? "Trendyol" : "Hepsiburada"} müşteri sorusu</b>`,
        `${esc(q.product_name || "Ürün")}${q.user_name ? ` — ${esc(q.user_name)}` : ""}`,
        `<i>${esc(String(q.question || "").slice(0, 600))}</i>`,
        "",
        `<a href="${STORE_URL()}/admin/messages?kanal=trendyol">Soruyu cevapla</a>`,
      ].join("\n");
      return { text, settled: true, test: /^RGT/.test(String(q.external_id || "")) };
    }
    if (m.sender_role !== "user" || !m.order_id) return null;
    const o = await orderIdentity(sb, m.order_id);
    if (!o) return null;
    const text = [
      "💬 <b>Müşteri mesajı</b>",
      `<b>${esc(o.no)}</b> — ${esc(o.name)}`,
      `<i>${esc(String(m.content || "").slice(0, 600))}</i>`,
      "",
      `<a href="${o.link}">Siparişi aç ve yanıtla</a>`,
    ].join("\n");
    return { text, settled: true, test: o.test };
  }
  // E-posta onayı (MIG 20261185): müşteriye ilk kez gidecek tür onay bekliyor. Kişisel veri: yalnız tür + konu.
  if (topic === "email_approval") {
    const { data: a } = await sb.from("email_approvals").select("id, kind, subject, status, recipient").eq("id", id).maybeSingle();
    if (!a || a.status !== "pending") return null; // bu arada onaylandı / gönderilmedi
    const { count } = await sb.from("email_approvals").select("id", { count: "exact", head: true }).eq("status", "pending");
    const text = [
      "📧 <b>Onay bekleyen e-posta</b>",
      `<b>${esc(EMAIL_KIND_LABEL[a.kind] ?? (String(a.kind).startsWith("konu:") ? "Diğer" : a.kind))}</b> — ${short(a.subject, 140)}`,
      "Bu tür ilk kez gönderiliyor: okuyup onaylayınca gider, sonrakiler onaysız gider.",
      ...(Number(count) > 1 ? [`Bekleyen toplam: ${count}`] : []),
      "",
      `<a href="${STORE_URL()}/admin/email-onay">E-postayı gör ve onayla</a>`,
    ].join("\n");
    // Test alıcısı (@….test) / regresyon kaydı bildirilmez
    const test = String(a.recipient || "").split(/[,\s]+/).some((e: string) => isTestEmail(e)) || /^regresyon_test_/.test(String(a.kind));
    return { text, settled: true, test };
  }
  return null;
}

export async function composeTopicMessage(sb: SB, topic: string, refId: string) {
  return topic === "new_order" ? composeOrderMessage(sb, refId) : composeRefMessage(sb, topic, refId);
}

/** Tek seferlik mesaj (kuyruksuz). dedupeKey verilirse aynı anahtarla ikinci kez gönderilmez. */
async function sendDirect(sb: SB, cfg: TelegramConfig, topic: string, text: string, dedupeKey?: string): Promise<boolean> {
  const row: Record<string, unknown> = { topic, status: "sending", text, locked_at: new Date().toISOString(), ...(dedupeKey ? { dedupe_key: dedupeKey } : {}) };
  const { data: ins, error } = await sb.from("telegram_outbox").insert(row).select("id").maybeSingle();
  if (error || !ins) return false; // aynı dedupe_key zaten var (ya da yazılamadı) → gönderme
  try {
    const messageId = await tgSend(cfg, text);
    await sb.from("telegram_outbox").update({ status: "done", message_id: messageId, sent_at: new Date().toISOString(), done_at: new Date().toISOString() }).eq("id", ins.id);
    return true;
  } catch (e: any) {
    await sb.from("telegram_outbox").update({ status: "failed", error: String(e?.message || e).slice(0, 300), ...(dedupeKey ? { dedupe_key: null } : {}) }).eq("id", ins.id);
    throw e;
  }
}

async function getState(sb: SB, key: string): Promise<string | null> {
  return (await sb.from("telegram_state").select("value").eq("key", key).maybeSingle()).data?.value ?? null;
}
async function setState(sb: SB, key: string, value: string) {
  await sb.from("telegram_state").upsert({ key, value, updated_at: new Date().toISOString() });
}
const short = (s: unknown, n = 160) => esc(String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n));
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

/** Müşteri teslimden sonra “oldu” dedi (kullanıcı 2026-11-30: "telegram mesajı gelse çok iyi olur, merak ediyorum").
 *  Konu: after_sale_request (iade / değişim ile aynı aç-kapa). Sipariş başına bir kez; test siparişi gönderilmez. */
export async function notifyFitOk(sb: SB, orderId: string): Promise<boolean> {
  const cfg = await getTelegramConfig(sb);
  if (!on(cfg, "after_sale_request")) return false;
  const o = await orderIdentity(sb, orderId);
  if (!o || o.test) return false;
  const { data: its } = await sb.from("order_items").select("title, variant_name, size_label, quantity").eq("order_id", orderId);
  const lines = ((its as any[]) || []).map((r) => `• ${esc(r.title || "Ürün")}${(r.size_label || r.variant_name) ? ` · <b>${esc(r.size_label || r.variant_name)}</b>` : ""}${Number(r.quantity) > 1 ? ` · ${r.quantity} adet` : ""}`);
  const text = ["👍 <b>Oldu</b> — müşteri ayakkabıdan memnun", `<b>${esc(o.no)}</b> — ${esc(o.name)}`, ...lines, "", `<a href="${o.link}">Siparişi aç</a>`].join("\n");
  try { return await sendDirect(sb, cfg, "after_sale_request", text, `fit_ok:${orderId}`); } catch (e: any) { console.error("[telegram/fit_ok]", e?.message || e); return false; }
}

/** dodura.com "Ürünlerimizi satmak ister misiniz?" başvurusu (kullanıcı 2026-12-20). Konu: customer_message (müşteri mesajı
 *  ile aynı aç-kapa). Başvuru feedback tablosuna da yazılır (Talepler sayfası); bu yalnız haber verir. */
export async function notifyPartnerRequest(sb: SB, fields: [string, string][]): Promise<boolean> {
  const cfg = await getTelegramConfig(sb);
  if (!on(cfg, "customer_message")) return false;
  const text = ["🤝 <b>Satış ortaklığı başvurusu</b> (dodura.com)", ...fields.filter(([, v]) => v).map(([k, v]) => `${esc(k)}: <b>${short(v, 400)}</b>`), "", `<a href="${STORE_URL()}/admin/feedback">Taleplerde aç</a>`].join("\n");
  try { return await sendDirect(sb, cfg, "customer_message", text); } catch (e: any) { console.error("[telegram/partner]", e?.message || e); return false; }
}

/** Sunucu sağlığı uyarısı (src/lib/server-health-alerts.ts — e-postayla aynı an). Gönderildiyse true. */
export async function notifyServerAlert(sb: SB, subject: string, problems: { key: string; label: string; status: string; value: string; hint: string }[], fresh: string[] = []): Promise<boolean> {
  const cfg = await getTelegramConfig(sb);
  if (!on(cfg, "server_alert")) return false;
  const text = problems.length
    ? [`⚠️ <b>${esc(subject)}</b>`, "", ...problems.map((p) => `${p.status === "fail" ? "🔴" : "🟠"} <b>${esc(p.label)}</b>${fresh.includes(p.key) ? " <i>(yeni)</i>" : ""}\n   ${short(p.value, 200)}${p.hint ? `\n   → ${short(p.hint, 200)}` : ""}`), "", `<a href="${STORE_URL()}/admin">Panoyu aç</a>`].join("\n")
    : `✅ <b>Sunucu sorunları giderildi</b>\nÖnceki uyarıdaki sorunların hepsi düzeldi.`;
  try { return await sendDirect(sb, cfg, "server_alert", text); } catch (e: any) { console.error("[telegram/server_alert]", e?.message || e); return false; }
}

// ─── Site hatası (kullanıcı 2026-11-15, canlıya geçiş) ─────────────────────
// Tek kaynak: client_errors — müşteri tarafı (ödeme başlatılamadı, sayfa çöktü: src/lib/report-crash.ts),
// iyzico dönüşü (ödeme başarısız / eşleşmedi) ve sunucu hataları (src/instrumentation.ts onRequestError).
// Dakikalık işleyici yeni kayıtları gruplayıp TEK mesajla yollar; imleç telegram_state 'site_error_since'.
// Test kayıtları (REGRESYON metni, @….test üye) gönderilmez. Gönderilemezse imleç ilerlemez → sonraki dakika yeniden.
export const SITE_ERROR_LABEL: Record<string, string> = {
  checkout: "Ödeme başlatılamadı", payment_failed: "Kart ödemesi başarısız (banka reddi de olabilir)",
  payment_unmatched: "Ödeme alındı ama sipariş bulunamadı", crash: "Sayfa çöktü", server: "Sunucu hatası",
  stock: "Stok", after_sale: "İade / değişim", other: "Diğer",
};
async function scanSiteErrors(sb: SB, cfg: TelegramConfig): Promise<number> {
  const since = await getState(sb, "site_error_since");
  if (!since) { await setState(sb, "site_error_since", new Date().toISOString()); return 0; } // ilk açılışta eski hatalar yağmasın
  const { data, error } = await sb.from("client_errors").select("created_at, kind, message, path, user_id, order_id")
    .gt("created_at", since).order("created_at", { ascending: true }).limit(200);
  if (error) throw new Error(error.message);
  const rows = (data as any[]) || [];
  if (!rows.length) return 0;
  const last = String(rows[rows.length - 1].created_at);

  const uids = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
  const testU = new Set<string>();
  if (uids.length) {
    const { data: ps } = await sb.from("profiles").select("id, email").in("id", uids);
    for (const p of (ps as any[]) || []) if (isTestEmail(p.email)) testU.add(String(p.id));
  }
  const oids = [...new Set(rows.map((r) => r.order_id).filter(Boolean))];
  const ordNo = new Map<string, string>();
  if (oids.length) {
    const { data: os } = await sb.from("orders").select("id, order_number, user_id").in("id", oids);
    for (const o of (os as any[]) || []) { ordNo.set(String(o.id), `YH${o.order_number}`); if (o.user_id && testU.has(String(o.user_id))) testU.add(`o:${o.id}`); }
  }
  const real = rows.filter((r) => !/REGRESYON/i.test(String(r.message || "")) && !(r.user_id && testU.has(String(r.user_id))) && !(r.order_id && testU.has(`o:${r.order_id}`)));
  if (!real.length) { await setState(sb, "site_error_since", last); return 0; }

  const groups = new Map<string, { kind: string; message: string; n: number; paths: Set<string>; orders: Map<string, string> }>();
  for (const r of real) {
    const k = `${r.kind}|${String(r.message || "").slice(0, 120)}`;
    const g = groups.get(k) ?? { kind: String(r.kind), message: String(r.message || ""), n: 0, paths: new Set<string>(), orders: new Map<string, string>() };
    g.n++;
    if (r.path) g.paths.add(String(r.path));
    if (r.order_id && ordNo.has(String(r.order_id))) g.orders.set(String(r.order_id), ordNo.get(String(r.order_id))!);
    groups.set(k, g);
  }
  const list = [...groups.values()];
  const lines = list.slice(0, 12).map((g) => {
    const where = [...g.paths].slice(0, 3).map((p) => esc(p)).join(", ");
    const ords = [...g.orders].slice(0, 3).map(([id, no]) => `<a href="${STORE_URL()}/admin/orders?id=${id}">${esc(no)}</a>`).join(", ");
    return `• <b>${esc(SITE_ERROR_LABEL[g.kind] ?? g.kind)}</b>${g.n > 1 ? ` ×${g.n}` : ""}\n   ${short(g.message, 200)}${where || ords ? `\n   ${[where, ords].filter(Boolean).join(" · ")}` : ""}`;
  });
  const text = [`🧯 <b>Site hatası — ${real.length} kayıt</b>`, "", ...lines,
    ...(list.length > 12 ? [`… ve ${list.length - 12} farklı hata daha`] : []),
    "", `<a href="${STORE_URL()}/admin/settings?tab=system#musteri-hatalari">Sistem ekranında aç</a>`].join("\n");
  await sendDirect(sb, cfg, "site_error", text);
  await setState(sb, "site_error_since", last);
  return 1;
}

// "Sipariş gelmiyor" alarmı: hata vermeden bozulan ödeme adımını yakalar. Gündüz (10:00–23:00 İstanbul) son 4 saatte
// site siparişi yokken bu sürede en az 3 ziyaretçi ödeme adımına geldiyse (analytics_events checkout_step) uyarı;
// 10 dk'da bir bakılır, sipariş gelene kadar en çok 4 saatte bir hatırlatır. Ziyaretçi azsa (staging) çalmaz.
export const NO_ORDER_HOURS = 4;
export const NO_ORDER_MIN_SESSIONS = 3;
async function maybeNoOrderAlarm(sb: SB, cfg: TelegramConfig): Promise<number> {
  const now = new Date();
  if (now.getUTCMinutes() % 10 !== 0) return 0;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Istanbul" }).format(now));
  if (hour < 10 || hour >= 23) return 0;
  const winMs = NO_ORDER_HOURS * 3600_000;
  const { data: lastO } = await sb.from("orders").select("created_at").or("channel.is.null,channel.eq.site").is("import_source", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const lastAt = lastO?.created_at ? new Date(lastO.created_at).getTime() : 0;
  if (lastAt > now.getTime() - winMs) { await sb.from("telegram_state").delete().eq("key", "no_order_alert_at"); return 0; }
  const prev = await getState(sb, "no_order_alert_at");
  if (prev && now.getTime() - new Date(prev).getTime() < winMs) return 0;
  const { data: ev } = await sb.from("analytics_events").select("session_id").eq("event_type", "checkout_step")
    .gt("created_at", new Date(now.getTime() - winMs).toISOString()).limit(1000);
  const sessions = new Set(((ev as any[]) || []).map((e) => e.session_id)).size;
  if (sessions < NO_ORDER_MIN_SESSIONS) return 0;
  const lastTxt = lastAt ? new Date(lastAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
  const text = [`🛒 <b>${NO_ORDER_HOURS} saattir site siparişi yok</b>`,
    `Bu sürede ${sessions} ziyaretçi ödeme adımına geldi ama sipariş oluşmadı. Ödeme adımı hata vermeden bozulmuş olabilir.`,
    `→ Kendin dene: siteden havale ile bir sipariş ver, sonra iptal et.`,
    `Son site siparişi: ${esc(lastTxt)}`].join("\n");
  await sendDirect(sb, cfg, "site_error", text);
  await setState(sb, "no_order_alert_at", now.toISOString());
  return 1;
}

// ─── Güvenlik: yönetici hesapları (kullanıcı 2026-11-14) ───────────────────
// Yeni yönetici eklenmesi beklenmiyor: bir hesaba yönetici yetkisi verilirse (açık / ele geçirilmiş hesap olabilir)
// bir dakika içinde Telegram'a düşer. Konu seçiminden bağımsız HER ZAMAN açık (Telegram kuruluysa) — kapatılamaz.
// İlk çalışmada mevcut yöneticiler kaydedilir ve bilgi mesajı gider. Gönderilemezse kayıt güncellenmez → sonraki dakika yeniden.
const ADMIN_TEST_KEY = "admin_watch_test:";
export async function scanAdminRoles(sb: SB, cfg: TelegramConfig): Promise<number> {
  const { data, error } = await sb.from("profiles").select("id, first_name, last_name, email").eq("role", "admin");
  if (error) throw new Error(error.message);
  // Regresyon testinin geçici yöneticisi: test, hesabı oluşturmadan ÖNCE telegram_state'e "admin_watch_test:<id>" yazar
  // (yalnız veritabanından / service_role ile yazılabilir — dışarıdan yetki alan biri bu işareti koyamaz)
  const { data: ign } = await sb.from("telegram_state").select("key").like("key", `${ADMIN_TEST_KEY}%`);
  const skip = new Set(((ign as any[]) || []).map((k) => String(k.key).slice(ADMIN_TEST_KEY.length)));
  const rows = ((data as any[]) || []).filter((r) => !skip.has(String(r.id))).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const ids = rows.map((r) => String(r.id));
  const cur = ids.join(",");
  const prevRaw = await getState(sb, "admin_ids");
  if (prevRaw === cur) return 0;
  const prev = prevRaw === null ? null : prevRaw.split(",").filter(Boolean);
  const who = (r: any) => `${esc([r.first_name, r.last_name].filter(Boolean).join(" ") || "(adsız)")} — ${esc(r.email || "e-posta yok")}`;
  const link = `<a href="${STORE_URL()}/admin/members">Üyeleri aç</a>`;
  let text: string;
  if (!prev) {
    text = ["🛡️ <b>Yönetici izleme açık</b>", `Şu an ${rows.length} yönetici var:`, ...rows.map((r) => `• ${who(r)}`), "",
      "Bir hesaba yönetici yetkisi verilirse buraya hemen bildirilir."].join("\n");
  } else {
    const added = rows.filter((r) => !prev.includes(String(r.id)));
    const removed = prev.filter((id) => !ids.includes(id)).length;
    text = added.length
      ? [`🚨 <b>YENİ YÖNETİCİ — ${added.length} hesaba yönetici yetkisi verildi</b>`, ...added.map((r) => `• ${who(r)}`), "",
          `Toplam yönetici: ${prev.length} → ${rows.length}`,
          "Sen vermediysen bu bir saldırı olabilir: yetkiyi hemen kaldır ve hesabı incele.", link].join("\n")
      : [`ℹ️ <b>Yönetici yetkisi kaldırıldı</b>`, `${removed} hesap artık yönetici değil. Toplam yönetici: ${prev.length} → ${rows.length}`].join("\n");
  }
  const sent = await sendDirect(sb, cfg, "security_alert", text);
  if (sent) await setState(sb, "admin_ids", cur);
  return sent ? 1 : 0;
}

// ─── Entegrasyon hataları (dakikalık tarama) ────────────────────────────────
const ORDER_ERRORS: [string, string][] = [
  ["parasut_error", "Paraşüt faturası"], ["mp_invoice_error", "Pazaryerine fatura yükleme"],
  ["mp_picking_error", "Trendyol “İşleme al”"], ["kargonomi_error", "Kargo entegrasyonu"],
];
async function scanIntegrationErrors(sb: SB, cfg: TelegramConfig): Promise<number> {
  const nowIso = new Date().toISOString();
  const since = await getState(sb, "integration_error_since");
  if (!since) { await setState(sb, "integration_error_since", nowIso); return 0; } // ilk açılışta eski hatalar yağmasın
  const lines: string[] = [];
  const keys: string[] = [];

  // a) Sipariş bazlı hatalar (aynı sipariş + aynı hata bir kez)
  const { data: os } = await sb.from("orders")
    .select(`id, order_number, external_order_number, updated_at, ${ORDER_ERRORS.map(([c]) => c).join(", ")}`)
    .gt("updated_at", since).or(ORDER_ERRORS.map(([c]) => `${c}.not.is.null`).join(",")).limit(50);
  const cand: { key: string; line: string }[] = [];
  for (const o of (os as any[]) || []) {
    const no = o.order_number ? `YH${o.order_number}` : o.external_order_number || o.id.slice(0, 8);
    for (const [col, label] of ORDER_ERRORS) {
      if (!o[col]) continue;
      cand.push({ key: `ie:${col}:${o.id}:${hash(String(o[col]))}`, line: `✗ <b>${label}</b> · <a href="${STORE_URL()}/admin/orders?id=${o.id}">${esc(no)}</a>\n   ${short(o[col])}` });
    }
  }
  if (cand.length) {
    const { data: seen } = await sb.from("telegram_outbox").select("dedupe_key").in("dedupe_key", cand.map((c) => c.key));
    const seenSet = new Set(((seen as any[]) || []).map((r) => r.dedupe_key));
    for (const c of cand) if (!seenSet.has(c.key)) { lines.push(c.line); keys.push(c.key); }
  }

  // b) Pazaryeri stok gönderimi reddedildi (kanal başına özet)
  const { data: msl } = await sb.from("marketplace_stock_log").select("channel, listing_key, message, created_at")
    .eq("ok", false).gt("created_at", since).order("created_at").limit(200);
  const byCh = new Map<string, any[]>();
  for (const r of (msl as any[]) || []) byCh.set(r.channel, [...(byCh.get(r.channel) || []), r]);
  for (const [ch, rs] of byCh) {
    lines.push(`✗ <b>${esc(MP[ch] || ch)} stok</b>: ${rs.length} gönderim reddedildi\n   ${rs.slice(0, 3).map((r) => `${esc(r.listing_key)} — ${short(r.message, 80)}`).join("\n   ")}`);
  }

  // c0) Paraşüt oturumu yenilenemedi (izin geri alındı / süresi doldu / yetki yok) — aynı hata bir kez
  const { data: pa } = await sb.from("parasut_auth").select("last_error, last_error_at").eq("id", 1).maybeSingle();
  if ((pa as any)?.last_error && (pa as any).last_error_at > since) {
    const key = `ie:parasut_auth:${String((pa as any).last_error_at).slice(0, 10)}:${hash(String((pa as any).last_error))}`;
    const { data: seen } = await sb.from("telegram_outbox").select("dedupe_key").eq("dedupe_key", key).limit(1);
    if (!(seen as any[])?.length) { lines.push(`✗ <b>Paraşüt bağlantısı</b>\n   ${short((pa as any).last_error)}`); keys.push(key); }
  }

  // c) Google Merchant gönderimi hatalı
  const { data: st } = await sb.from("settings").select("gmc_api_enabled").limit(1).maybeSingle();
  if (st?.gmc_api_enabled) {
    const { data: g } = await sb.from("gmc_offers").select("offer_id, error, sent_at").eq("ok", false).gt("sent_at", since).limit(50);
    if ((g as any[])?.length) lines.push(`✗ <b>Google Merchant</b>: ${(g as any[]).length} kalem reddedildi\n   ${(g as any[]).slice(0, 3).map((r) => `${esc(r.offer_id)} — ${short(r.error, 80)}`).join("\n   ")}`);
  }

  if (!lines.length) { await setState(sb, "integration_error_since", nowIso); return 0; }
  const text = ["⚠️ <b>Entegrasyon hatası</b>", "", ...lines.slice(0, 12), ...(lines.length > 12 ? [`… ve ${lines.length - 12} hata daha`] : [])].join("\n");
  await sendDirect(sb, cfg, "integration_error", text);
  // Sipariş hatalarını "bildirildi" işaretle (aynı hata bir daha gelmesin)
  if (keys.length) await sb.from("telegram_outbox").insert(keys.map((k) => ({ topic: "integration_error", status: "done", dedupe_key: k, done_at: nowIso })));
  await setState(sb, "integration_error_since", nowIso);
  return 1;
}

// ─── Günlük özet ────────────────────────────────────────────────────────────
const trDate = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(ms)); // YYYY-MM-DD
const trHour = (ms: number) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", hourCycle: "h23" }).format(new Date(ms)));
/** Türkiye saatiyle günün dakikası (08:30 → 510) */
const trMinuteOfDay = (ms: number) => trHour(ms) * 60 + new Date(ms).getUTCMinutes(); // TR = UTC+3, dakika aynı

export async function composeDailySummary(sb: SB): Promise<string> {
  const today = trDate(Date.now());
  const start = new Date(`${today}T00:00:00+03:00`).getTime() - 86400_000; // dün 00:00 (TR)
  const end = start + 86400_000;
  const yLabel = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", weekday: "long" }).format(new Date(start + 3600_000));
  const iso = (ms: number) => new Date(ms).toISOString();

  // Dünkü ciro (satış özetiyle aynı kural: ödemesi alınmış, iptal edilmemiş; iade düşülmüş)
  const { data: ords } = await sb.from("orders").select("channel, total_amount, refunded_amount, payment_status, status")
    .gte("created_at", iso(start)).lt("created_at", iso(end)).neq("status", "cancelled");
  const paid = ((ords as any[]) || []).filter((o) => ["paid", "partial_refund", "refunded"].includes(o.payment_status));
  const rev = (o: any) => Math.max(0, Number(o.total_amount || 0) - Math.min(Number(o.refunded_amount || 0), Number(o.total_amount || 0)));
  const byCh = new Map<string, { n: number; t: number }>();
  for (const o of paid) { const k = o.channel || "site"; const b = byCh.get(k) || { n: 0, t: 0 }; b.n++; b.t += rev(o); byCh.set(k, b); }
  const { data: chs } = await sb.from("sales_channels").select("code, label");
  const chLabel = (k: string) => ((chs as any[]) || []).find((c) => c.code === k)?.label || MP[k] || (k === "site" ? "YeriHisset" : k);
  const order = ["site", "trendyol", "hepsiburada"];
  const chRows = [...byCh.entries()].sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99))
    .map(([k, b]) => `   ${esc(chLabel(k))}: ${tl(b.t)} (${b.n})`);
  const unpaidNew = ((ords as any[]) || []).filter((o) => o.payment_status === "pending").length;

  // Bekleyen işler
  const cnt = async (q: any) => (await q).count ?? 0;
  const head = () => sb.from("orders").select("id", { count: "exact", head: true });
  const awaitingTransfer = await cnt(head().eq("payment_method", "bank_transfer").eq("payment_status", "pending").neq("status", "cancelled").is("import_source", null));
  const toShip = await cnt(head().in("payment_status", ["paid", "partial_refund"]).neq("status", "cancelled").in("shipment_status", ["waiting", "preparing"]).eq("channel", "site").is("import_source", null));
  const mpToShip = await cnt(head().neq("channel", "site").neq("status", "cancelled").in("shipment_status", ["waiting", "preparing"]).is("import_source", null));
  const openCases = await cnt(sb.from("order_cases").select("id", { count: "exact", head: true }).is("closed_at", null));
  const mpReturns = await cnt(head().in("mp_claim_state", ["in_transit", "arrived", "accepted"]));
  const unreadMsg = await cnt(sb.from("messages").select("id", { count: "exact", head: true }).eq("sender_role", "user").eq("is_read", false));
  const stockWaiting = await cnt(sb.from("stock_notifications").select("id", { count: "exact", head: true }).eq("status", "pending"));
  const stockNew = await cnt(sb.from("stock_notifications").select("id", { count: "exact", head: true }).gte("created_at", iso(start)).lt("created_at", iso(end)));
  const invErr = await cnt(head().not("parasut_error", "is", null).eq("invoice_status", "pending").neq("status", "cancelled"));

  let health = "";
  try {
    const { getServerHealth } = await import("@/lib/server-health");
    const h = await getServerHealth(sb);
    const bad = h.checks.filter((c: any) => c.status !== "ok");
    health = bad.length ? `🟠 Sunucu: ${bad.slice(0, 3).map((c: any) => esc(c.label)).join(", ")}${bad.length > 3 ? "…" : ""}` : "🟢 Sunucu: sağlıklı";
    // Sunucu işleri (yeniden başlat / gece güncellemesi hata — 2026-12-09): uyarı değil, özette iş satırı
    const tasks = h.checks.filter((c: any) => String(c.key).startsWith("task:"));
    if (tasks.length) health += `\n🛠 Sunucu işi: ${tasks.map((c: any) => esc(c.label)).join(", ")}`;
  } catch { /* sağlık okunamadı — özet yine gider */ }

  const todo = [
    awaitingTransfer && `💳 Ödemesi beklenen havale: <b>${awaitingTransfer}</b>`,
    toShip && `📦 Kargolanacak site siparişi: <b>${toShip}</b>`,
    mpToShip && `📦 Kargolanacak pazaryeri siparişi: <b>${mpToShip}</b>`,
    (openCases || mpReturns) && `↩️ Açık iade / değişim: <b>${openCases + mpReturns}</b>`,
    unreadMsg && `💬 Okunmamış müşteri mesajı: <b>${unreadMsg}</b>`,
    invErr && `🧾 Fatura hatası olan sipariş: <b>${invErr}</b>`,
  ].filter(Boolean) as string[];

  return [
    `☀️ <b>Günlük özet</b> · ${esc(yLabel)}`,
    "",
    `<b>Dünkü satış:</b> ${tl(paid.reduce((a, o) => a + rev(o), 0))} · ${paid.length} sipariş`,
    ...chRows,
    ...(unpaidNew ? [`   + ${unpaidNew} sipariş ödeme bekliyor`] : []),
    "",
    "<b>Bekleyen işler</b>",
    ...(todo.length ? todo : ["✓ Bekleyen iş yok"]),
    "",
    `🔔 Stok talebi: <b>${stockWaiting}</b> kişi bekliyor${stockNew ? ` (dün +${stockNew})` : ""}`,
    ...(health ? [health] : []),
    "",
    `<a href="${STORE_URL()}/admin">Panoyu aç</a>`,
  ].join("\n");
}

async function maybeDailySummary(sb: SB, cfg: TelegramConfig): Promise<number> {
  const now = Date.now();
  if (trMinuteOfDay(now) < cfg.dailyHour * 60 + cfg.dailyMinute) return 0;
  const today = trDate(now);
  if ((await getState(sb, "daily_summary_date")) === today) return 0;
  await setState(sb, "daily_summary_date", today); // önce işaretle: hata olsa da aynı gün tekrar tekrar denemesin
  await sendDirect(sb, cfg, "daily_summary", await composeDailySummary(sb), `daily:${today}`);
  return 1;
}

/** Sipariş mesajı. settled=false → pazaryeri / Google gönderimi sürüyor (mesaj sonra güncellenir). */
export async function composeOrderMessage(sb: SB, orderId: string, opts: { final?: boolean } = {}):
  Promise<{ text: string; settled: boolean; test: boolean } | null> {
  const { data: o } = await sb.from("orders")
    .select("id, order_number, external_order_number, channel, customer_name, customer_email, shipping_address, total_amount, payment_method, payment_status, user_id, created_at, stock_reduced_at")
    .eq("id", orderId).maybeSingle();
  if (!o) return null;

  const { data: itemRows } = await sb.from("order_items")
    .select("id, product_id, variant_id, quantity, unit_price, title, variant_name, stock_applied_at").eq("order_id", orderId);
  const items = (itemRows as any[]) || [];

  // Ürün adı + numara (site kalemlerinde başlık ürün tablosundan)
  const pids = [...new Set(items.map((i) => i.product_id).filter(Boolean))] as string[];
  const vids = [...new Set(items.map((i) => i.variant_id).filter(Boolean))] as string[];
  const pmap = new Map<string, any>();
  const vmap = new Map<string, any>();
  if (pids.length) ((await sb.from("products").select("id, title, stock").in("id", pids)).data || []).forEach((p: any) => pmap.set(p.id, p));
  if (vids.length) ((await sb.from("product_variants").select("id, stock, variant_options(value)").in("id", vids)).data || []).forEach((v: any) => vmap.set(v.id, v));

  // Test siparişi: @….test üye / müşteri e-postası ya da REGRESYON-TEST ürünü → gönderilmez
  let profile: any = null;
  if (o.user_id) profile = (await sb.from("profiles").select("first_name, last_name, email").eq("id", o.user_id).maybeSingle()).data;
  // Kalemsiz sipariş de gönderilmez (pazaryeri kalemleri henüz yazılmadıysa / test kaydı)
  const test = !items.length || isTestEmail(profile?.email) || isTestEmail(o.customer_email)
    || items.some((i) => /^REGRESYON-TEST/.test(String(pmap.get(i.product_id)?.title || i.title || "")));

  // Stok kaçtan kaça: siparişten sonraki ilk düşüm (stock_events), yoksa güncel stok + adet
  const since = new Date(new Date(o.created_at).getTime() - 2 * 60_000).toISOString();
  const evs: any[] = [];
  if (vids.length) evs.push(...(((await sb.from("stock_events").select("variant_id, product_id, old_stock, new_stock, delta, created_at")
    .in("variant_id", vids).lt("delta", 0).gte("created_at", since).order("created_at")).data) || []));
  const plainPids = items.filter((i) => !i.variant_id && i.product_id).map((i) => i.product_id);
  if (plainPids.length) evs.push(...(((await sb.from("stock_events").select("variant_id, product_id, old_stock, new_stock, delta, created_at")
    .in("product_id", plainPids).is("variant_id", null).lt("delta", 0).gte("created_at", since).order("created_at")).data) || []));
  const used = new Set<any>();

  const lines: string[] = [];
  for (const i of items) {
    const title = pmap.get(i.product_id)?.title || i.title || "Ürün";
    const size = vmap.get(i.variant_id)?.variant_options?.value || i.variant_name || "";
    const qty = Number(i.quantity || 0);
    let stockTxt: string;
    // Pazaryeri: kalem başına (stock_applied_at); site: sipariş başına (stock_reduced_at)
    if (!i.stock_applied_at && !((o.channel || "site") === "site" && o.stock_reduced_at)) stockTxt = "⚠️ stok düşülmedi";
    else {
      const ev = evs.find((e) => !used.has(e) && (i.variant_id ? e.variant_id === i.variant_id : e.product_id === i.product_id) && Number(e.delta) === -qty);
      if (ev) { used.add(ev); stockTxt = `stok ${ev.old_stock} → <b>${ev.new_stock}</b>`; }
      else {
        const cur = Number(i.variant_id ? vmap.get(i.variant_id)?.stock : pmap.get(i.product_id)?.stock);
        stockTxt = Number.isFinite(cur) ? `stok → <b>${cur}</b> (şu an)` : "";
      }
    }
    lines.push(`• ${esc(title)}${size ? ` · <b>${esc(size)}</b>` : ""} ×${qty}${Number(i.unit_price) === 0 ? " 🎁" : ""}${stockTxt ? `\n   ${stockTxt}` : ""}`);
  }

  // Entegrasyonlar: siparişin numaraları için pazaryeri stok kuyruğu + Google Merchant
  const created = new Date(o.created_at).getTime();
  const integ: string[] = [];
  let pending = false;
  if (vids.length) {
    const { data: rows } = await sb.from("marketplace_stock_sync")
      .select("channel, variant_id, status, last_sent_qty, error, sent_at").in("variant_id", vids);
    const byCh = new Map<string, any[]>();
    for (const r of (rows as any[]) || []) byCh.set(r.channel, [...(byCh.get(r.channel) || []), r]);
    for (const [ch, rs] of [...byCh.entries()].sort()) {
      const label = MP[ch] || ch;
      const failed = rs.find((r) => r.status === "failed");
      const busy = rs.filter((r) => ["pending", "sending", "sent"].includes(r.status));
      const done = rs.filter((r) => r.status === "ok" && r.sent_at && new Date(r.sent_at).getTime() >= created - 60_000);
      const sizeOf = (r: any) => vmap.get(r.variant_id)?.variant_options?.value;
      if (failed) integ.push(`✗ ${label}: hata — ${esc(String(failed.error || "gönderilemedi").slice(0, 120))}`);
      else if (busy.length) { pending = true; integ.push(`⏳ ${label}: gönderiliyor (${busy.length} numara)`); }
      else if (done.length) integ.push(`✓ ${label}: stok güncellendi (${done.map((r) => `${sizeOf(r) ? sizeOf(r) + "→" : ""}${r.last_sent_qty}`).join(", ")})`);
      else integ.push(`– ${label}: değişiklik gönderilmedi`);
    }
  }
  const { data: st } = await sb.from("settings").select("gmc_api_enabled").limit(1).maybeSingle();
  if (st?.gmc_api_enabled && pids.length) {
    const { count: queued } = await sb.from("gmc_sync_queue").select("product_id", { count: "exact", head: true }).in("product_id", pids);
    const { data: offers } = await sb.from("gmc_offers").select("ok, error, sent_at").in("product_id", pids);
    const recent = ((offers as any[]) || []).filter((x) => x.sent_at && new Date(x.sent_at).getTime() >= created - 60_000);
    const bad = recent.find((x) => x.ok === false);
    if (queued) { pending = true; integ.push("⏳ Google Merchant: sırada"); }
    else if (bad) integ.push(`✗ Google Merchant: ${esc(String(bad.error || "hata").slice(0, 120))}`);
    else if (recent.length) integ.push("✓ Google Merchant: güncellendi");
    else integ.push("– Google Merchant: değişiklik gönderilmedi");
  }
  const timedOut = Date.now() - created > SETTLE_MS;
  const settled = !pending || timedOut || !!opts.final;

  const ch = o.channel || "site";
  const { data: chRow } = await sb.from("sales_channels").select("label").eq("code", ch).maybeSingle();
  const chLabel = chRow?.label || MP[ch] || (ch === "site" ? "YeriHisset" : ch);
  const no = o.order_number ? `YH${o.order_number}` : o.external_order_number || o.id.slice(0, 8).toUpperCase();
  const addr = parseJson(o.shipping_address);
  const name = o.customer_name || addr?.name || [addr?.first_name, addr?.last_name].filter(Boolean).join(" ")
    || [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "—";
  const pay = ch === "site" ? `${PAY[o.payment_method] || o.payment_method || "—"} (${PAY_ST[o.payment_status] || o.payment_status || "—"})` : chLabel;
  const storeUrl = STORE_URL();

  const text = [
    `🛒 <b>Yeni sipariş</b> · ${esc(chLabel)}`,
    `<b>${esc(no)}</b> — ${esc(name)}`,
    `${tl(o.total_amount)} · ${esc(pay)}`,
    "",
    "<b>Ürünler</b>",
    ...(lines.length ? lines : ["—"]),
    "",
    "<b>Entegrasyonlar</b>",
    ...(integ.length ? integ : ["– Bağlı entegrasyon tetiklenmedi"]),
    ...(!settled ? ["", "<i>Gönderimler bitince bu mesaj güncellenir.</i>"] : pending ? ["", "<i>Bazı gönderimler hâlâ sürüyor — sipariş ekranından bak.</i>"] : []),
    "",
    `<a href="${storeUrl}/admin/orders?id=${o.id}">Siparişi aç</a>`,
  ].join("\n");
  return { text, settled, test };
}

// ─── Kuyruk işleyici ────────────────────────────────────────────────────────

const MIN_AGE_MS = 15_000; // pazaryeri siparişinde kalemler + stok düşümü yazılsın

/** holdOrders: yeni sipariş mesajlarını bu turda gönderme (dakikalık iş pazaryeri siparişini 30 dakikada bir toplu gönderir;
 *  site siparişi kickTelegram ile holdOrders olmadan hemen işlenir). */
export async function processTelegramOutbox(sb: SB = createAdminClient(), opts: { holdOrders?: boolean } = {}): Promise<{ sent: number; updated: number; skipped: number; errors: string[] }> {
  const out = { sent: 0, updated: 0, skipped: 0, errors: [] as string[] };
  const cfg = await getTelegramConfig(sb);
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  await sb.from("telegram_outbox").delete().lt("created_at", iso(now - 30 * 86400_000));

  // Kapalıyken biriken kayıt açılınca eski siparişleri yağdırmasın → atlanır
  const off = !cfg.enabled || !cfg.token || !cfg.chatId;
  const offTopics = TELEGRAM_TOPICS.map((t) => t.key).filter((k) => off || !cfg.topics?.[k]);
  if (offTopics.length) {
    const { data: sk } = await sb.from("telegram_outbox").update({ status: "skipped", error: off ? "Telegram kapalı" : "Konu kapalı", done_at: iso(now) })
      .eq("status", "pending").in("topic", offTopics).select("id");
    out.skipped += (sk as any[] | null)?.length || 0;
  }
  if (off) return out;

  // 1) Yeni kayıtlar → gönder
  let pq = sb.from("telegram_outbox").select("id, topic, ref_id, status, attempts")
    .or(`status.eq.pending,and(status.eq.sending,locked_at.lt.${iso(now - 5 * 60_000)})`)
    .lte("created_at", iso(now - MIN_AGE_MS));
  if (opts.holdOrders) pq = pq.neq("topic", "new_order");
  const { data: pend } = await pq.order("created_at").limit(20);
  for (const r of (pend as any[]) || []) {
    const { data: claimed } = await sb.from("telegram_outbox").update({ status: "sending", locked_at: iso(Date.now()) })
      .eq("id", r.id).eq("status", r.status).select("id");
    if (!claimed?.length) continue;
    try {
      const msg = r.ref_id ? await composeTopicMessage(sb, r.topic, r.ref_id) : null;
      if (!msg || msg.test) {
        await sb.from("telegram_outbox").update({ status: "skipped", error: !msg ? "Kayıt bulunamadı" : "Test kaydı", done_at: iso(Date.now()) }).eq("id", r.id);
        out.skipped++;
        continue;
      }
      const messageId = await tgSend(cfg, msg.text);
      await sb.from("telegram_outbox").update({
        status: msg.settled ? "done" : "sent", message_id: messageId, text: msg.text, error: null,
        sent_at: iso(Date.now()), ...(msg.settled ? { done_at: iso(Date.now()) } : {}),
      }).eq("id", r.id);
      out.sent++;
    } catch (e: any) {
      const attempts = Number(r.attempts || 0) + 1;
      await sb.from("telegram_outbox").update({ status: attempts >= 5 ? "failed" : "pending", attempts, error: String(e?.message || e).slice(0, 300) }).eq("id", r.id);
      out.errors.push(String(e?.message || e));
      if (/token|401/i.test(String(e?.message))) break; // yanlış token: kalanları boşuna deneme
    }
  }

  // 2) Gönderilmiş, entegrasyonu süren mesajlar → tamamlanınca güncelle
  const { data: open } = await sb.from("telegram_outbox").select("id, topic, ref_id, message_id, text")
    .eq("status", "sent").order("created_at").limit(30);
  for (const r of (open as any[]) || []) {
    try {
      const msg = r.topic === "new_order" && r.ref_id ? await composeOrderMessage(sb, r.ref_id) : null;
      if (!msg) { await sb.from("telegram_outbox").update({ status: "done", done_at: iso(Date.now()) }).eq("id", r.id); continue; }
      if (!msg.settled) continue;
      if (msg.text !== r.text && r.message_id) await tgEdit(cfg, Number(r.message_id), msg.text);
      await sb.from("telegram_outbox").update({ status: "done", text: msg.text, done_at: iso(Date.now()) }).eq("id", r.id);
      out.updated++;
    } catch (e: any) {
      out.errors.push(String(e?.message || e));
    }
  }

  // 3) Dönemsel: yönetici izleme (her zaman) + entegrasyon hataları (her çalışmada) + günlük özet (seçilen saatte, günde bir)
  try { out.sent += await scanAdminRoles(sb, cfg); } catch (e: any) { out.errors.push(`yönetici izleme: ${e?.message || e}`); }
  if (on(cfg, "integration_error")) {
    try { out.sent += await scanIntegrationErrors(sb, cfg); } catch (e: any) { out.errors.push(`entegrasyon hatası taraması: ${e?.message || e}`); }
  } else await sb.from("telegram_state").delete().eq("key", "integration_error_since"); // tekrar açılınca eski hatalar gelmesin
  if (on(cfg, "site_error")) {
    try { out.sent += await scanSiteErrors(sb, cfg); } catch (e: any) { out.errors.push(`site hatası taraması: ${e?.message || e}`); }
    try { out.sent += await maybeNoOrderAlarm(sb, cfg); } catch (e: any) { out.errors.push(`sipariş alarmı: ${e?.message || e}`); }
  } else await sb.from("telegram_state").delete().eq("key", "site_error_since"); // tekrar açılınca eski hatalar gelmesin
  if (on(cfg, "daily_summary")) {
    try { out.sent += await maybeDailySummary(sb, cfg); } catch (e: any) { out.errors.push(`günlük özet: ${e?.message || e}`); }
  }
  return out;
}

// Site siparişinden hemen sonra (cron'u beklemeden). Aynı anda tek çalışma.
let running = false;
export function kickTelegram(delayMs = MIN_AGE_MS + 2000) {
  setTimeout(async () => {
    if (running) return;
    running = true;
    try {
      const r = await processTelegramOutbox();
      if (r.errors.length) console.error("[telegram]", r.errors.join(" | "));
      // Entegrasyon sonucu için bir kez daha (pazaryeri yükleme sonucu birkaç saniye sürer)
      if (r.sent) setTimeout(() => kickTelegram(0), 45_000);
    } catch (e: any) {
      console.error("[telegram]", e?.message || e);
    } finally {
      running = false;
    }
  }, delayMs);
}
