import { randomBytes } from "crypto";
import { createMailTransport, isTestEmail, mailRedirectActive, TEMPLATE_HEADER } from "./mail-guard";
import { consentUrl } from "./marketing-consent";
import { fitBoxHtml, returnLineHtml } from "./after-sale";
import { afterSaleHere } from "./order-next-step";
import { cancelReason } from "./cancel-reasons";
import { applyHavalePending, orderStepsHtml } from "./havale-email";
import { customerCancelCheck } from "./customer-cancel-rule";
import { cancelUrl } from "./customer-cancel-link";
import { createAdminClient } from "./supabase-admin";
import { buildSmtpConfig } from "./smtp-config";
import { mailCooldownOk } from "./mail-cooldown";

export type NotificationTrigger =
  | "order_placed"
  | "order_paid"
  | "order_shipped"
  | "order_delivered"
  | "order_cancelled"
  | "admin_reply";

export interface NotificationContext {
  orderId: string;
  userId: string;
  trackingNumber?: string;
}

// --- Template rendering ---

/** Kullanıcıdan gelen metni HTML'e güvenle koy (ad, adres, mesaj, varyant…). */
export function escapeHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Değeri zaten güvenli HTML olan (bizim ürettiğimiz) değişkenler — kaçışlanmaz.
const HTML_VARS = new Set(["shipping_address"]);

/**
 * Şablon değişkenlerini doldurur. html=true (gövde) → değerler HTML-kaçışlanır
 * (müşteri adına <a>/<script> yazıp bizim domainimizden giden e-postaya link
 * enjekte edilemesin). "_html" ile biten ve HTML_VARS'taki anahtarlar hariç.
 * Konu satırı düz metindir → html=false.
 */
function replaceVariables(text: string, vars: Record<string, string>, html = true): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const v = vars[key];
    if (v === undefined) return `{{${key}}}`;
    if (!html || key.endsWith("_html") || HTML_VARS.has(key)) return v;
    return escapeHtml(v);
  });
}

/** href'lerdeki linklere UTM parametreleri ekler */
function addUtmTracking(html: string, campaign: string): string {
  return html.replace(/href="(https?:\/\/[^"]+)"/g, (_, url: string) => {
    const separator = url.includes("?") ? "&" : "?";
    return `href="${url}${separator}utm_source=email&utm_medium=transactional&utm_campaign=${campaign}"`;
  });
}

/** Email ürün satırları HTML'i */
function buildOrderItemsHtml(
  items: Array<{ title: string; quantity: number; unit_price: number; variantLabel?: string | null; sku?: string | null }>
): string {
  if (!items.length) return "";
  const rows = items
    .map(
      (item) => {
      const meta = [item.variantLabel, item.sku ? `Stok Kodu: ${item.sku}` : ""].filter(Boolean).join(" · ");
      const metaHtml = meta ? `<div style="font-size:12px;color:#94a3b8;margin-top:3px;font-family:monospace">${escapeHtml(meta)}</div>` : "";
      return `
      <tr>
        <td style="padding:8px 12px;font-size:14px;color:#334155;border-bottom:1px solid #e2e8f0;">${escapeHtml(item.title)}${metaHtml}</td>
        <td style="padding:8px 12px;font-size:14px;color:#64748b;text-align:center;border-bottom:1px solid #e2e8f0;">${item.quantity}</td>
        <td style="padding:8px 12px;font-size:14px;color:#334155;text-align:right;border-bottom:1px solid #e2e8f0;">₺${(item.unit_price * item.quantity).toFixed(2)}</td>
      </tr>`;
    })
    .join("");
  return `
    <table style="width:100%;border-collapse:collapse;margin-bottom:24px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
      <thead>
        <tr style="background:#f8fafc;">
          <th style="padding:10px 12px;font-size:12px;font-weight:700;color:#64748b;text-align:left;text-transform:uppercase;letter-spacing:0.05em;">Ürün</th>
          <th style="padding:10px 12px;font-size:12px;font-weight:700;color:#64748b;text-align:center;text-transform:uppercase;letter-spacing:0.05em;">Adet</th>
          <th style="padding:10px 12px;font-size:12px;font-weight:700;color:#64748b;text-align:right;text-transform:uppercase;letter-spacing:0.05em;">Tutar</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

/**
 * Sipariş kalemlerini e-posta için zenginleştir: ürün başlığı + numara/varyant
 * (variantLabel) + stok kodu (sku). Embed'siz, ayrı sorgularla (self-host PostgREST).
 */
async function fetchOrderLineItems(
  supabase: any,
  orderId: string
): Promise<Array<{ title: string; quantity: number; unit_price: number; variantLabel: string | null; sku: string | null }>> {
  const { data: oiRows } = await supabase
    .from("order_items")
    .select("quantity, unit_price, product_id, variant_id")
    .eq("order_id", orderId);
  const oi = (oiRows as any[]) || [];
  if (!oi.length) return [];

  const productIds = [...new Set(oi.map((i) => i.product_id).filter(Boolean))];
  const variantIds = [...new Set(oi.map((i) => i.variant_id).filter(Boolean))];

  const titleMap = new Map<string, string>();
  if (productIds.length) {
    const { data: ps } = await supabase.from("products").select("id, title").in("id", productIds);
    for (const p of (ps as any[]) || []) titleMap.set(p.id, p.title ?? "Ürün");
  }

  const vMap = new Map<string, { sku: string | null; optId: string | null }>();
  if (variantIds.length) {
    const { data: vs } = await supabase.from("product_variants").select("id, sku, variant_option_id").in("id", variantIds);
    for (const v of (vs as any[]) || []) vMap.set(v.id, { sku: v.sku ?? null, optId: v.variant_option_id ?? null });
  }

  const optIds = [...new Set([...vMap.values()].map((v) => v.optId).filter(Boolean))];
  const optMap = new Map<string, string>();
  if (optIds.length) {
    const { data: opts } = await supabase.from("variant_options").select("id, value, variant_groups(name)").in("id", optIds);
    for (const o of (opts as any[]) || []) {
      const gn = o.variant_groups?.name;
      optMap.set(o.id, gn ? `${gn}: ${o.value}` : (o.value ?? ""));
    }
  }

  return oi.map((i) => {
    const v = i.variant_id ? vMap.get(i.variant_id) : null;
    return {
      title: titleMap.get(i.product_id) ?? "Ürün",
      quantity: i.quantity,
      unit_price: i.unit_price,
      variantLabel: v?.optId ? (optMap.get(v.optId) ?? null) : null,
      sku: v?.sku ?? null,
    };
  });
}

/** Tam email HTML dokümanı (wrapper) */
export function buildEmailDocument(bodyHtml: string, storeName: string): string {
  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>${storeName}</title>
</head>
<body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background:#f1f5f9;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:40px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.1);">

          <!-- Header -->
          <tr>
            <td style="background:#536430;padding:28px 40px;text-align:center;">
              <span style="font-size:26px;font-weight:900;color:#ffffff;letter-spacing:-1px;">
                Yeri<span style="color:#c6c8b8;">Hisset</span>
              </span>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:36px 40px;">
              ${bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8fafc;padding:24px 40px;text-align:center;border-top:1px solid #e2e8f0;">
              <p style="margin:0 0 4px 0;color:#94a3b8;font-size:12px;">
                Bu e-posta <strong>${storeName}</strong> tarafından otomatik olarak gönderilmiştir.
              </p>
              <p style="margin:0;color:#cbd5e1;font-size:11px;">
                © ${new Date().getFullYear()} ${storeName}. Tüm hakları saklıdır.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * HTML gövdeyi düz metne çevirir (multipart text/plain alternatifi için).
 * HTML-only mailler spam filtresinde puan kaybeder; text alternatifi eklemek
 * teslim edilebilirliği artırır.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2: $1")
    .replace(/<\/(p|div|tr|h[1-6]|li)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .split("\n").map((l) => l.trim()).filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n")
    .trim();
}

/**
 * Toplu/pazarlama maillerine List-Unsubscribe başlığı (Gmail/Yahoo toplu-gönderim
 * kuralları + itibar için). İşlemsel maillerde (sipariş/şifre) KULLANILMAZ.
 * Not: tam tek-tık abonelikten çıkış (URL + suppression listesi) go-live işi.
 */
function listUnsubHeader(settings: any): Record<string, string> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const addr = settings?.smtp_from_email || settings?.contact_email;
  return addr ? { "List-Unsubscribe": `<mailto:${addr}?subject=unsubscribe>` } : {};
}

/**
 * Teslimat adresini okunur HTML'e çevirir. Adres JSON string olarak saklanıyor
 * ({name, phone, address, district, city}); düz metinse aynen döner.
 */
function formatAddressHtml(raw: any): string { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!raw) return "";
  let a: any = raw;
  if (typeof raw === "string") {
    const s = raw.trim();
    if (s.startsWith("{")) { try { a = JSON.parse(s); } catch { return escapeHtml(s).replace(/\n/g, "<br>"); } }
    else return escapeHtml(s).replace(/\n/g, "<br>");
  }
  const esc = escapeHtml;
  const line1 = [a.name].filter(Boolean).map(esc).join("");
  const line2 = esc(a.address);
  const line3 = [a.district, a.city].filter(Boolean).map(esc).join(" / ");
  const line4 = a.phone ? `Tel: ${esc(a.phone)}` : "";
  return [line1, line2, line3, line4].filter(Boolean).join("<br>");
}

// --- Ana fonksiyon ---

/** Regresyon test siparişi mi? (müşterinin e-postası @…test) → yöneticiye bildirim/uyarı üretilmez */
export async function isTestOrder(supabase: any, userId?: string | null): Promise<boolean> {
  if (!userId) return false;
  const { data } = await supabase.from("profiles").select("email").eq("id", userId).maybeSingle();
  return isTestEmail(data?.email);
}

/**
 * Doğrulanmamış üye için doğrulama kutusu (yoksa ""). Mevcut doğrulama bağlantısı varsa onu kullanır
 * (önceki e-postadaki bağlantı geçersiz olmasın); yoksa yenisini üretir. Misafir (şifresiz) hesaba
 * gösterilmez — onlar hesap aktivasyonuyla (şifre belirleme) doğrulanır.
 */
async function buildVerifyBoxHtml(supabase: any, userId: string, storeUrl: string): Promise<string> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const { data: state } = await supabase.rpc("member_account_state", { p_user: userId });
  if (state !== "unverified") return "";
  const { data: p } = await supabase.from("profiles").select("email_verify_token").eq("id", userId).maybeSingle();
  let token: string | null = p?.email_verify_token ?? null;
  if (!token) {
    token = randomBytes(32).toString("hex");
    await supabase.from("profiles").update({ email_verify_token: token, email_verify_sent_at: new Date().toISOString() }).eq("id", userId);
  }
  const url = `${storeUrl}/eposta-onay?token=${token}`;
  return `
    <div style="margin:22px 0 4px;padding:14px 16px;border:1px solid #fde68a;background:#fffbeb;border-radius:12px">
      <p style="margin:0 0 8px;font-size:14px;color:#78350f;line-height:1.5"><b>E-posta adresini doğrula</b> — hoş geldin kuponun, Fırsatlar ve satış ortaklığı açılsın. Tek tık yeterli:</p>
      <a href="${url}" style="display:inline-block;background:#d97706;color:#fff;text-decoration:none;padding:10px 20px;border-radius:10px;font-weight:700;font-size:14px">Adresimi doğrula</a>
    </div>`;
}

/** İptal e-postasındaki açıklama kutusu — ödeme / iade durumuna göre (senaryo matrisi). */
function buildCancelInfoHtml(order: any, storeUrl: string): string {
  const money = (n: number) => `₺${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const refunded = Number(order.refunded_amount || 0);
  const credit = Number(order.credit_used || 0);
  const lines: string[] = [];
  let tone: "green" | "slate" = "slate";
  // Neden + yöneticinin müşteriye notu en üstte (kullanıcı 2026-11-06: e-postada neden iptal edildiği yoktu)
  const reason = cancelReason(order.cancel_reason);
  if (reason?.customer) lines.push(reason.customer);
  if (order.cancel_customer_note) lines.push(escapeHtml(String(order.cancel_customer_note)).replace(/\n/g, "<br>"));
  const reasonLines = lines.length;

  if (refunded > 0) {
    tone = "green";
    const m = String(order.refund_method || "");
    if (m === "iyzico" || m === "garanti" || m === "card") {
      lines.push(`<b>${money(refunded)}</b> tutarındaki kart ödemen iade edildi. Tutar, bankana bağlı olarak genellikle <b>1–14 iş günü</b> içinde kartına yansır.`);
    } else if (m === "bank_transfer") {
      lines.push(`<b>${money(refunded)}</b> tutarındaki ödemen banka hesabına havale/EFT ile iade edildi. Bankana bağlı olarak genellikle <b>1–3 iş günü</b> içinde hesabında görünür.`);
    } else if (m === "cash") {
      lines.push(`<b>${money(refunded)}</b> tutarındaki ödemen nakit olarak iade edildi.`);
    } else {
      lines.push(`<b>${money(refunded)}</b> tutarındaki ödemen iade edildi.`);
    }
  }
  // Ücret iadesi bekleyen iptal (müşteri iptali: havaleyle ödenmiş / kart iadesi otomatik yapılamamış — 2026-11-12)
  const paidLeft = ["paid", "partial_refund"].includes(order.payment_status) ? Math.round((Number(order.total_amount || 0) - refunded) * 100) / 100 : 0;
  if (paidLeft > 0) {
    lines.push(`<b>${money(paidLeft)}</b> tutarındaki ödemenin iadesini en kısa sürede ${order.payment_method === "bank_transfer" ? "bildirdiğin IBAN'a" : "kartına"} yapacağız.`);
  }
  if (credit > 0) {
    tone = "green";
    lines.push(`Siparişte kullandığın <b>${money(credit)}</b> YeriHisset Kredisi hesabına geri yüklendi.`);
  }
  if (lines.length === reasonLines) {
    lines.push(order.auto_expired
      ? "Ödemen belirtilen süre içinde bize ulaşmadığı için sipariş iptal edildi. Senden herhangi bir ödeme alınmadı."
      : "Bu sipariş için senden herhangi bir ödeme alınmadı; bir iade işlemi gerekmiyor.");
    lines.push(`Ürünler hâlâ ilgini çekiyorsa <a href="${storeUrl}/magaza" style="color:#4d7c0f;font-weight:700">mağazadan</a> tekrar sipariş verebilirsin.`);
  }
  const c = tone === "green"
    ? { bg: "#f0fdf4", border: "#bbf7d0", text: "#166534" }
    : { bg: "#f8fafc", border: "#e2e8f0", text: "#334155" };
  return `<div style="background:${c.bg};border:1px solid ${c.border};border-radius:8px;padding:14px 16px;margin:0 0 20px">
    ${lines.map((l) => `<p style="margin:0 0 6px;color:${c.text};font-size:14px;line-height:1.6">${l}</p>`).join("")}
  </div>`;
}

export async function sendOrderNotification(
  trigger: NotificationTrigger,
  context: NotificationContext
): Promise<{ channel: "email" | "push" | "skipped"; status: "sent" | "failed" | "skipped"; error?: string }> {
  const supabase = createAdminClient();

  // 1. Sipariş + ilişkileri EMBED'SİZ getir (self-host PostgREST embed kırılgan)
  const { data: order, error: orderError } = await (supabase
    .from("orders")
    .select("id, order_number, total_amount, status, created_at, shipping_address, payment_method, user_id, channel, payment_status, refunded_amount, refund_method, credit_used, auto_expired, import_source, kargonomi_shipment_id, kargonomi_tracking_code, delivered_at, fit_status, cancel_reason, cancel_customer_note, iyzico_payment_id, shipment_status, cargo_tracking_number, parasut_pdf_path, parasut_invoice_no, invoice_emailed_at")
    .eq("id", context.orderId)
    .maybeSingle() as any) as { data: any; error: any };

  if (orderError || !order) {
    return { channel: "skipped", status: "failed", error: "Sipariş bulunamadı" };
  }
  // Pazaryeri (Trendyol/Hepsiburada) siparişine bizden e-posta GİTMEZ — müşteriyle pazaryeri iletişim kurar
  if (order.channel && order.channel !== "site") {
    return { channel: "skipped", status: "skipped", error: "Pazaryeri siparişi — e-posta gönderilmez" };
  }

  // Müşteri (profil)
  const uid = order.user_id || context.userId;
  let profile: any = null;
  if (uid) {
    const { data: p } = await (supabase as any).from("profiles")
      .select("first_name, last_name, email, marketing_consent").eq("id", uid).maybeSingle();
    profile = p ?? null;
  }
  const customerName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "Değerli Müşterimiz";
  const customerEmail = profile?.email;

  // Kalemler + ürün başlığı + numara/varyant + stok kodu (ayrı sorgularla)
  const orderItems = await fetchOrderLineItems(supabase, context.orderId);

  // 2. Mağaza ayarlarını getir (SMTP + GA + mağaza adı + ödeme bilgileri)
  const { data: settings } = await (supabase.from("settings").select("*").single() as any) as { data: any };
  const storeName = settings?.store_name || "YeriHisset";
  const storeEmail = settings?.contact_email || "";
  const storeUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";

  // 3. Push token var mı?
  const { data: pushToken } = await supabase
    .from("push_tokens")
    .select("token, platform")
    .eq("user_id", context.userId)
    .limit(1)
    .single();

  // 4. Değişkenler (şablon olsa da olmasa da lazım). Sipariş no: YH<sayı>.
  const shortId = (order as any).order_number ? `YH${(order as any).order_number}` : order.id.slice(0, 8).toUpperCase();
  const trackingHtml = context.trackingNumber
    ? `<div style="background:#f4f4ef;border:1px solid #c6c8b8;border-radius:8px;padding:16px;margin:0 0 24px 0;">
         <p style="margin:0 0 4px 0;color:#3d4a22;font-size:13px;font-weight:700;">🚚 Kargo Takip No</p>
         <p style="margin:0;color:#536430;font-size:16px;font-weight:700;">${escapeHtml(context.trackingNumber)}</p>
       </div>`
    : "";

  // Havale/EFT siparişlerinde banka bilgisi bloğu (KRİTİK)
  const isBankTransfer = (order as any).payment_method === "bank_transfer";
  const bankInfo: string = settings?.bank_transfer_info ?? "";
  const bankInfoHtml =
    isBankTransfer && bankInfo
      ? `<div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;padding:16px;margin:0 0 24px 0;">
           <p style="margin:0 0 8px 0;color:#92400e;font-size:13px;font-weight:700;">🏦 Havale / EFT Banka Bilgileri</p>
           <pre style="margin:0;color:#78350f;font-size:13px;font-family:monospace;white-space:pre-wrap;">${bankInfo}</pre>
           <p style="margin:12px 0 0 0;color:#92400e;font-size:12px;">Açıklama kısmına sipariş numaranızı (<strong>${shortId}</strong>) yazmayı unutmayın.</p>
         </div>`
      : "";

  // ÖDEME BEKLEYEN HAVALE (kullanıcı 2026-11-12): "Siparişiniz başarıyla oluşturuldu!" + yeşil tutar, ödeme yapılmış
  // gibi okunuyordu; müşteriler çok okumuyor. Başlık / konu "ödemeni bekliyoruz" olur, en üstte adımlar + son ödeme
  // zamanı + banka bilgisi. Süre: expire_unpaid_orders (havale 24 saat, MIG 20261139) — orası değişirse burası da.
  const havalePending = trigger === "order_placed" && isBankTransfer && (order as any).payment_status !== "paid";
  const BANK_TRANSFER_HOURS = 24;
  const payDeadline = new Date(new Date(order.created_at).getTime() + BANK_TRANSFER_HOURS * 3600_000)
    .toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const havaleTopHtml = havalePending ? `
    ${orderStepsHtml(["Sipariş oluşturuldu", "Ödeme bekleniyor", "Hazırlanıyor", "Kargoda"], 1)}
    <div style="background:#fffbeb;border:2px solid #f59e0b;border-radius:10px;padding:16px;margin:0 0 20px 0;">
      <p style="margin:0 0 8px 0;color:#92400e;font-size:16px;font-weight:800;">⏳ Ödemen henüz bize ulaşmadı</p>
      <p style="margin:0 0 8px 0;color:#78350f;font-size:14px;line-height:1.6;">Siparişinin hazırlanması için <b>₺${Number(order.total_amount).toFixed(2)}</b> tutarını
        aşağıdaki hesaba havale / EFT ile gönder. Açıklamaya <b>${shortId}</b> yaz.<br>Son ödeme zamanı: <b>${payDeadline}</b></p>
      <p style="margin:0 0 12px 0;color:#92400e;font-size:13px;line-height:1.6;">Ödemen ulaşınca sana e-postayla haber vereceğiz.
        Bu süre içinde ödeme gelmezse sipariş kendiliğinden iptal olur.</p>
      ${bankInfo ? `<div style="background:#ffffff;border:1px solid #fcd34d;border-radius:8px;padding:12px 14px;">
        <p style="margin:0 0 6px 0;color:#92400e;font-size:13px;font-weight:700;">🏦 Havale / EFT Banka Bilgileri</p>
        <pre style="margin:0;color:#78350f;font-size:13px;font-family:monospace;white-space:pre-wrap;">${bankInfo}</pre>
      </div>` : ""}
    </div>` : "";

  const addressHtml = formatAddressHtml((order as any).shipping_address);

  // İPTAL e-postası: siparişin GERÇEK durumuna göre açıklama (eskiden şablonda sabit
  // "Ödeme yapıldıysa 3-5 iş günü içinde iadeniz…" yazıyordu)
  const cancelInfoHtml = trigger === "order_cancelled" ? buildCancelInfoHtml(order, storeUrl) : "";

  const vars: Record<string, string> = {
    customer_name: customerName,
    order_id: shortId,
    order_date: new Date(order.created_at).toLocaleDateString("tr-TR"),
    order_total: `₺${Number(order.total_amount).toFixed(2)}`,
    order_items_html: buildOrderItemsHtml(orderItems),
    shipping_address: addressHtml,
    tracking_html: trackingHtml,
    // Ödeme bekleyen havalede banka bilgisi en üstteki "ödemeni bekliyoruz" kutusunda (aşağıda) — şablonda tekrarlanmasın
    bank_info_html: havalePending ? "" : bankInfoHtml,
    cancel_info_html: cancelInfoHtml,
    store_name: storeName,
    store_email: storeEmail,
    store_url: storeUrl,
  };

  // 5. Şablon getir — varsa kullan; YOKSA/PASİFSE yerleşik varsayılan
  // (özellikle havale sipariş onayı banka bilgisiyle GARANTİ gitsin).
  const { data: template } = await supabase
    .from("email_templates")
    .select("subject, body_html, is_active")
    .eq("trigger", trigger)
    .maybeSingle();

  let subject: string;
  let bodyHtml: string;
  if (template?.is_active) {
    // {{order_total}} zaten "₺" ile gelir — şablonda önünde ₺ varsa çift olmasın ("₺₺3499.00", 2026-11-06)
    const noDup = (t: string) => String(t || "").replace(/₺\s*\{\{order_total\}\}/g, "{{order_total}}");
    subject = replaceVariables(noDup(template.subject), vars, false);
    bodyHtml = addUtmTracking(replaceVariables(noDup(template.body_html), vars), trigger);
    // Şablon {{cancel_info_html}} içermiyorsa (elle düzenlenmiş eski şablon) açıklamayı sona ekle
    if (cancelInfoHtml && !template.body_html.includes("{{cancel_info_html}}")) bodyHtml += cancelInfoHtml;
  } else if (trigger === "order_cancelled") {
    subject = `${storeName} — Siparişin iptal edildi ${shortId}`;
    bodyHtml = `
      <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 12px">Siparişin iptal edildi</h1>
      <p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 16px">Merhaba ${customerName}, <b>${shortId}</b> numaralı siparişin iptal edildi.</p>
      ${cancelInfoHtml}
      ${buildOrderItemsHtml(orderItems)}
      <p style="font-size:13px;color:#64748b;margin:16px 0 0">Sorun olursa ${storeEmail ? `<a href="mailto:${storeEmail}">${storeEmail}</a>` : "bize"} yazabilirsin.</p>`;
  } else {
    const addrBlock = addressHtml
      ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;margin:0 0 20px;font-size:13px;color:#475569"><b>Teslimat Adresi</b><br>${addressHtml}</div>`
      : "";
    const intro = trigger === "order_placed"
      ? (isBankTransfer
          ? "Siparişini aldık! Aşağıdaki banka bilgileriyle havale/EFT ödemeni yaptıktan sonra siparişini hazırlayıp kargoya vereceğiz."
          : "Siparişini aldık! En kısa sürede hazırlayıp kargoya vereceğiz.")
      : "Sipariş durumun güncellendi.";
    subject = `${storeName} — Siparişiniz alındı ${shortId}`;
    bodyHtml = `
      <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 12px">Siparişiniz alındı 🎉</h1>
      <p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 8px">Merhaba ${customerName}, ${intro}</p>
      <p style="font-size:14px;color:#6b7280;margin:0 0 16px">Sipariş No: <b>${shortId}</b> · Toplam: <b style="color:#166534">₺${Number(order.total_amount).toFixed(2)}</b></p>
      ${buildOrderItemsHtml(orderItems)}
      ${havalePending ? "" : bankInfoHtml}
      ${addrBlock}
      ${trackingHtml}`;
  }

  // Ödeme bekleyen havale: şablon (panelden düzenlenmiş olsa da) ilk başlığı "ödemeni bekliyoruz" olur, hemen altına
  // adımlar + ödeme kutusu; "hazırlanmaya başlanacaktır" gibi ödeme yapılmış izlenimi veren cümle çıkar; konu değişir.
  if (havalePending) {
    const r = applyHavalePending(subject, bodyHtml, havaleTopHtml, shortId);
    subject = r.subject;
    bodyHtml = r.bodyHtml;
  }

  // Havale sipariş onayında banka bilgisi GARANTİ: şablon {{bank_info_html}}
  // içermiyorsa (metinde blok yoksa) sona ekle — müşteri ödeme bilgisini alsın.
  if (trigger === "order_placed" && isBankTransfer && bankInfoHtml && !bodyHtml.includes("Havale / EFT Banka Bilgileri")) {
    bodyHtml += `
      <p style="font-size:14px;color:#374151;margin:20px 0 8px"><b>Ödemeni tamamlamak için</b> aşağıdaki hesaba havale/EFT yapabilirsin. Ödemen onaylanınca siparişin hazırlanır.</p>
      ${bankInfoHtml}`;
  }

  // E-postası doğrulanmamış üye (şifreli hesap): sipariş e-postasında tek tıkla doğrulama kutusu.
  // E-postayı aldıysa adres onundur → bağlantıya tıklaması yeterli (ayrı e-posta gitmez).
  if (uid && ["order_placed", "order_paid", "order_shipped"].includes(trigger)) {
    bodyHtml += await buildVerifyBoxHtml(supabase, uid, storeUrl).catch(() => "");
  }
  // Teslim edildi: "acele yok, evde dene — oldu mu?" + Oldu / Değişim / İade (site siparişi; src/lib/after-sale.ts)
  // (E-posta denemesinde eski siteden aktarılmış sipariş seçilse de kutu görünür — gerçek site siparişindeki hâli)
  // Yalnız denenecek ürün (ayakkabı) varsa (fit_status 'trial' — teslim tetikleyicisi, MIG 20261213); yalnız YeriHisset
  // ürünü olan siparişte "oldu mu?" sorulmaz, kısa iade / değişim satırı (kullanıcı 2026-11-30)
  if (trigger === "order_delivered" && (afterSaleHere(order) || ((order.channel || "site") === "site" && mailRedirectActive()))) {
    bodyHtml += (order.fit_status === "trial" || (!afterSaleHere(order) && mailRedirectActive())) ? fitBoxHtml(order.id) : returnLineHtml(order.id);
  }
  // Mesafeli Sözleşmeler Yönetmeliği: sözleşme + ön bilgilendirme tüketiciye kalıcı veri saklayıcısıyla (e-posta)
  // iletilmeli → site siparişinin onay e-postasına sözleşme bağlantıları (docs/HUKUKI-METINLER-NOTLAR.md C4)
  if (trigger === "order_placed" && (order.channel || "site") === "site" && !order.import_source) {
    // Sadeleştirildi (kullanıcı 2026-11-12): uzun paragraf yerine tek küçük satır — yasal iletim (kalıcı veri
    // saklayıcısı = e-posta) için bağlantılar kalır; aynı bağlantılar Hesabım › Siparişlerim › Detaylar'da da var
    bodyHtml += `
    <p style="margin:18px 0 0;font-size:11px;color:#94a3b8;line-height:1.6;text-align:center">
      <a href="${storeUrl}/mesafeli-satis#on-bilgilendirme" style="color:#94a3b8">Ön Bilgilendirme Formu</a> ·
      <a href="${storeUrl}/mesafeli-satis" style="color:#94a3b8">Mesafeli Satış Sözleşmesi</a> ·
      <a href="${storeUrl}/iade-degisim" style="color:#94a3b8">İade ve değişim</a></p>`;
  }
  // Vazgeçti mi? (2026-11-12) — kargoya hazırlanmamış siparişte e-postadan tek tıkla iptal sayfası (mesaj / e-posta yok)
  if (["order_placed", "order_paid"].includes(trigger) && customerCancelCheck(order).ok) {
    bodyHtml += `
    <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;line-height:1.6;text-align:center">Vazgeçtin mi? Siparişin kargoya hazırlanmadan
      <a href="${cancelUrl(order.id)}" style="color:#64748b;text-decoration:underline">buradan iptal edebilirsin</a>.</p>`;
  }
  // Kampanya e-postası izni yoksa sipariş onayında kısa davet (izin, açılan sayfadaki düğmeyle verilir)
  if (uid && trigger === "order_placed" && profile && profile.marketing_consent === false) {
    bodyHtml += `
    <p style="margin:18px 0 0;font-size:13px;color:#64748b;line-height:1.5">Kampanya ve indirimlerden ilk sen haberdar olmak ister misin?
      <a href="${consentUrl(uid, false, "order_email")}" style="color:#4d7c0f;font-weight:700">Evet, kampanya e-postası almak istiyorum</a></p>`;
  }

  // --- Push bildirimi ---
  if (pushToken?.token) {
    try {
      const res = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          to: pushToken.token,
          title: subject,
          body: `Sipariş ${shortId}`,
          data: { orderId: context.orderId, trigger },
        }),
      });

      if (!res.ok) throw new Error(`Expo push hatası: ${res.status}`);

      await logNotification(supabase, { ...context, trigger, channel: "push", status: "sent", recipient: pushToken.token });
      return { channel: "push", status: "sent" };
    } catch (err: any) {
      // Push başarısız → email'e düş
      console.error("Push notification failed, falling back to email:", err);
    }
  }

  // --- Email gönderimi ---
  if (!customerEmail) {
    await logNotification(supabase, { ...context, trigger, channel: "skipped", status: "skipped", recipient: "" });
    return { channel: "skipped", status: "skipped" };
  }

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });

  if (!smtpConfig.host || !smtpConfig.auth.user) {
    await logNotification(supabase, { ...context, trigger, channel: "email", status: "failed", recipient: customerEmail, error: "SMTP ayarları eksik" });
    return { channel: "email", status: "failed", error: "SMTP ayarları yapılandırılmamış" };
  }

  // Fatura sevkiyatta kesilir (C2, 2026-11-14): PDF hazırsa ve müşteriye henüz gitmediyse "Kargoya verildi" e-postasının
  // ekinde gider (ayrı fatura e-postası yok). Hazır değilse PDF gelince ayrı e-posta gider (parasut-invoice › checkInvoice).
  const attachments: { filename: string; content: Buffer; contentType: string }[] = [];
  if (trigger === "order_shipped" && (order.channel || "site") === "site" && !order.import_source && order.parasut_pdf_path && !order.invoice_emailed_at) {
    try {
      const { data: file } = await (supabase as any).storage.from("invoices").download(order.parasut_pdf_path);
      if (file) {
        attachments.push({ filename: `${order.parasut_invoice_no || shortId}.pdf`, content: Buffer.from(await file.arrayBuffer()), contentType: "application/pdf" });
        bodyHtml += `
    <p style="margin:16px 0 0;font-size:14px;color:#374151;line-height:1.6">🧾 Faturan${order.parasut_invoice_no ? ` (<b>${escapeHtml(order.parasut_invoice_no)}</b>)` : ""} bu e-postanın ekinde.</p>`;
      }
    } catch { /* PDF okunamazsa e-posta faturasız gider; fatura sonra ayrı gönderilebilir */ }
  }

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      headers: { [TEMPLATE_HEADER]: trigger }, // e-posta onayı türü (mail-guard)
      to: customerEmail,
      subject,
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
      ...(attachments.length ? { attachments } : {}),
    });
    if (attachments.length && !mailRedirectActive()) {
      await (supabase as any).from("orders").update({ invoice_emailed_at: new Date().toISOString() }).eq("id", order.id);
      await (supabase as any).from("order_events").insert({ order_id: order.id, type: "note", note: "Fatura “Kargoya verildi” e-postasının ekinde gönderildi" });
    }

    await logNotification(supabase, { ...context, trigger, channel: "email", status: "sent", recipient: customerEmail });
    return { channel: "email", status: "sent" };
  } catch (err: any) {
    const error = err?.message || "Bilinmeyen hata";
    await logNotification(supabase, { ...context, trigger, channel: "email", status: "failed", recipient: customerEmail, error });
    return { channel: "email", status: "failed", error };
  }
}

async function logNotification(
  supabase: ReturnType<typeof createAdminClient>,
  data: {
    orderId: string;
    userId: string;
    trigger: string;
    channel: string;
    status: string;
    recipient: string;
    error?: string;
  }
) {
  if (mailRedirectActive()) return; // e-posta denemesi: müşterinin bildirim kaydına yazma
  await supabase.from("notification_log").insert({
    order_id: data.orderId,
    user_id: data.userId,
    trigger: data.trigger,
    channel: data.channel,
    status: data.status,
    recipient: data.recipient,
    error_message: data.error ?? null,
  });
}

/** Bir üyeye kupon atandığında "Yeni Kupon Tanımlandı" e-postası gönderir */
export async function sendCouponAssignedNotification(
  userId: string,
  couponId: string
): Promise<{ status: "sent" | "failed" | "skipped"; error?: string }> {
  const supabase = createAdminClient();

  const [{ data: profile }, { data: coupon }, { data: settings }, { data: template }] = await Promise.all([
    (supabase as any).from("profiles").select("first_name, last_name, email").eq("id", userId).maybeSingle(),
    (supabase as any).from("coupons").select("*").eq("id", couponId).maybeSingle(),
    (supabase as any).from("settings").select("*").limit(1).maybeSingle(),
    (supabase as any).from("email_templates").select("subject, body_html, is_active").eq("trigger", "coupon_assigned").maybeSingle(),
  ]);

  if (!profile?.email) return { status: "skipped", error: "Üye e-postası yok" };
  if (!coupon) return { status: "failed", error: "Kupon bulunamadı" };
  if (!template?.is_active) return { status: "skipped", error: "coupon_assigned şablonu pasif/yok" };

  const storeName = settings?.store_name || "YeriHisset";
  const storeUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
  const customerName = [profile.first_name, profile.last_name].filter(Boolean).join(" ") || "Değerli Müşterimiz";

  const couponValue =
    coupon.type === "percentage" ? `%${coupon.amount} indirim`
      : coupon.type === "fixed" ? `₺${Number(coupon.amount).toFixed(2)} indirim`
      : coupon.type === "free_shipping" ? "Ücretsiz kargo"
      : "";

  const vars: Record<string, string> = {
    customer_name: customerName,
    coupon_code: coupon.code || "",
    coupon_name: coupon.name || "",
    coupon_description: coupon.description || "",
    coupon_value: couponValue,
    coupon_expires: coupon.expires_at ? new Date(coupon.expires_at).toLocaleDateString("tr-TR") : "",
    store_name: storeName,
    store_url: storeUrl,
  };

  const subject = replaceVariables(template.subject, vars, false);
  let bodyHtml = replaceVariables(template.body_html, vars);
  bodyHtml = addUtmTracking(bodyHtml, "coupon_assigned");

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      to: profile.email,
      subject,
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
      headers: { ...listUnsubHeader(settings), [TEMPLATE_HEADER]: "coupon_assigned" }, // + e-posta onayı türü (mail-guard)
    });
    return { status: "sent" };
  } catch (err: unknown) {
    return { status: "failed", error: err instanceof Error ? err.message : "Email gönderim hatası" };
  }
}

/**
 * email_templates'ten bir trigger'ı render eder (aktifse). Cron e-postalarını
 * (sepet-terk, sipariş kurtarma) admin panelinden düzenlenebilir kılar.
 * Aktif şablon yoksa null döner → çağıran hardcoded içeriğe düşer.
 */
export async function renderEmailTemplate(
  trigger: string,
  vars: Record<string, string>
): Promise<{ subject: string; html: string } | null> {
  try {
    const supabase = createAdminClient();
    const { data: tpl } = await (supabase as any)
      .from("email_templates").select("subject, body_html, is_active").eq("trigger", trigger).maybeSingle();
    if (!tpl?.is_active) return null;
    const storeName = vars.store_name || "YeriHisset";
    return {
      subject: replaceVariables(tpl.subject, vars, false),
      html: buildEmailDocument(replaceVariables(tpl.body_html, vars), storeName) + `<!--yh-tpl:${trigger}-->`, // e-posta onayı türü
    };
  } catch {
    return null;
  }
}

/**
 * Sipariş-bağlantılı mesajlaşma bildirimi. Müşteri yazınca ADMİN'e, admin
 * yazınca MÜŞTERİ'ye gider. İçerikte tüm yazışma + son mesaj vurgulu + "Yanıtla"
 * butonu (ilgili konuşmaya derin link).
 */
export async function sendMessageNotification(
  orderId: string,
  senderRole: "user" | "admin"
): Promise<{ status: "sent" | "failed" | "skipped"; error?: string }> {
  const supabase = createAdminClient();
  const { data: order } = await (supabase as any)
    .from("orders").select("id, order_number, user_id").eq("id", orderId).maybeSingle();
  if (!order) return { status: "skipped", error: "Sipariş bulunamadı" };

  const [{ data: profile }, { data: settings }, { data: msgs }] = await Promise.all([
    (supabase as any).from("profiles").select("first_name, last_name, email").eq("id", order.user_id).maybeSingle(),
    (supabase.from("settings").select("*").single() as any),
    (supabase as any).from("messages").select("content, sender_role, created_at").eq("order_id", orderId).order("created_at", { ascending: true }),
  ]);

  const storeName = settings?.store_name || "YeriHisset";
  const storeUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
  const orderLabel = order.order_number ? `YH${order.order_number}` : `#${order.id.slice(0, 8)}`;
  const customerName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "Müşteri";
  const customerNameHtml = escapeHtml(customerName); // konu satırı düz metin, gövde kaçışlı
  const thread = (msgs as any[]) || [];

  // Yazışma balonları (rol etiketli — alıcıdan bağımsız net). Son balon vurgulu.
  const bubbles = thread.map((m: any, i: number) => {
    const isAdmin = m.sender_role === "admin";
    const isLast = i === thread.length - 1;
    const who = isAdmin ? "Destek Ekibi" : "Müşteri";
    // Son mesaj farklı arka plan (açık zeytin); diğerleri rol rengine göre
    const bg = isLast ? "#e9f2d6" : (isAdmin ? "#eef4ff" : "#f1f5f9");
    const border = isLast ? "border:1px solid #cfe0a8;" : "";
    const align = isAdmin ? "right" : "left";
    const time = new Date(m.created_at).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    return `<tr><td style="padding:3px 0" align="${align}">
      <div style="display:inline-block;max-width:85%;text-align:left;background:${bg};${border}border-radius:12px;padding:9px 13px">
        <div style="font-size:11px;font-weight:700;color:#64748b;margin-bottom:2px">${who} · ${time}</div>
        <div style="font-size:14px;color:#1e293b;white-space:pre-wrap">${escapeHtml(m.content || "")}</div>
      </div></td></tr>`;
  }).join("");

  const toAdmin = senderRole === "user";
  const to = toAdmin
    ? (settings?.admin_notify_email || settings?.contact_email || settings?.smtp_from_email || settings?.smtp_user)
    : profile?.email;
  if (!to) return { status: "skipped", error: "Alıcı e-posta yok" };

  const cta = toAdmin ? `${storeUrl}/admin/messages?order=${orderId}` : `${storeUrl}/account?tab=orders&msg=${orderId}`;
  const subject = toAdmin
    ? `💬 Yeni mesaj — ${orderLabel} · ${customerName}`
    : `${storeName} — ${orderLabel} siparişinize yanıt`;
  const intro = toAdmin
    ? `<b>${customerNameHtml}</b>, <b>${orderLabel}</b> siparişi için yeni bir mesaj gönderdi.`
    : `Merhaba <b>${customerNameHtml}</b>, <b>${orderLabel}</b> siparişinizle ilgili destek ekibimiz yanıt verdi.`;

  const bodyHtml = `
    <div style="color:#334155">
      <h2 style="font-size:20px;font-weight:800;color:#1e293b;margin:0 0 10px">Sipariş ${orderLabel} — Mesajlar</h2>
      <p style="font-size:15px;margin:0 0 18px">${intro}</p>
      <p style="font-size:12px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em;margin:0 0 6px">Yazışma</p>
      <table style="width:100%;border-collapse:collapse;margin:0 0 22px">${bubbles}</table>
      <div style="text-align:center">
        <a href="${cta}" style="display:inline-block;background:#4d7c0f;color:#fff;text-decoration:none;padding:13px 30px;border-radius:12px;font-weight:800;font-size:15px">Yanıtla</a>
      </div>
    </div>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "", smtp_port: settings?.smtp_port, smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user, smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      headers: { [TEMPLATE_HEADER]: "message_reply" }, // e-posta onayı türü (mail-guard)
      to, subject, html: buildEmailDocument(bodyHtml, storeName), text: htmlToText(bodyHtml),
    });
    return { status: "sent" };
  } catch (err: any) {
    return { status: "failed", error: err?.message || "Email gönderim hatası" };
  }
}

/**
 * Lead-magnet (Fırsat) e-postası: kupon + şifre belirleme bağlantısı.
 * mode 'created' → yeni şifresiz üye (set-password linki gönderilir)
 * mode 'existing' → zaten üye (giriş linki + kupon hesabında bilgisi)
 */
export async function sendLeadMagnetWelcome(params: {
  to: string;
  name?: string | null;
  couponCode?: string | null;
  couponValue?: string | null;
  actionUrl?: string | null; // set-password veya giriş linki
  mode: "created" | "existing";
}): Promise<{ status: "sent" | "failed" | "skipped"; error?: string }> {
  const supabase = createAdminClient();
  const { data: settings } = await (supabase as any).from("settings").select("*").limit(1).maybeSingle();
  const storeName = settings?.store_name || "YeriHisset";
  const storeUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
  const name = escapeHtml((params.name || "").trim() || "Merhaba");

  // Kod GÖSTERİLMEZ (müşteri kod yazmıyor; kodlar tahmin edilemez ve yenilenebilir) — kupon hesabında hazır
  const couponBlock = params.couponCode
    ? `<div style="margin:24px 0;padding:20px;border:2px dashed #6b7f3a;border-radius:16px;text-align:center;background:#f7f9f0">
         <p style="margin:0 0 6px;font-size:13px;color:#6b7280;text-transform:uppercase;letter-spacing:1px">Hesabında hazır</p>
         <p style="margin:0;font-size:26px;font-weight:800;color:#4d5e2a">${escapeHtml(params.couponValue || "Ücretsiz kargo")}</p>
         <p style="margin:8px 0 0;font-size:13px;color:#6b7f3a">Giriş yaptığında sepetinde seçili gelir.</p>
       </div>`
    : "";

  const cta = params.actionUrl
    ? `<div style="text-align:center;margin:28px 0">
         <a href="${params.actionUrl}" style="display:inline-block;background:#6b7f3a;color:#fff;text-decoration:none;padding:14px 32px;border-radius:14px;font-weight:800;font-size:15px">
           ${params.mode === "created" ? "Şifre belirle" : "Giriş yap"}
         </a>
       </div>`
    : "";

  const intro = params.mode === "created"
    ? `Tebrikler ${name}! Ücretsiz kargo fırsatın hesabına tanımlandı. Kullanmak için tek yapman gereken şifreni belirleyip giriş yapmak.`
    : `Merhaba ${name}, bu e-posta zaten kayıtlı. Ücretsiz kargo kuponun hesabına tanımlandı — giriş yapıp alışverişte kullanabilirsin.`;

  const bodyHtml = `
    <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 12px">🎉 Ücretsiz Kargo Senin Oldu!</h1>
    <p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 8px">${intro}</p>
    ${couponBlock}
    ${cta}
    <p style="font-size:13px;color:#9ca3af;line-height:1.6;margin:16px 0 0">
      Bu e-postayı ${storeName} kampanyasına e-posta adresini bıraktığın için aldın.
    </p>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      to: params.to,
      subject: "Ücretsiz kargo kuponunuz hazır 🎁",
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
      headers: { ...listUnsubHeader(settings), [TEMPLATE_HEADER]: "lead_magnet_welcome" }, // + e-posta onayı türü (mail-guard)
    });
    return { status: "sent" };
  } catch (err: any) {
    return { status: "failed", error: err?.message || "Email gönderim hatası" };
  }
}

/**
 * ADMIN'e "Stok 0 oldu" uyarısı — bir ürün/varyant satışla 0'a düşünce, satış
 * noktaları entegrasyonu gelene kadar admin ELDEN kapatabilsin diye.
 */
export async function sendAdminOutOfStockAlert(
  items: Array<{ title: string; variantLabel?: string | null; sku?: string | null; barcode?: string | null }>
): Promise<{ status: "sent" | "failed" | "skipped"; error?: string }> {
  if (!items.length) return { status: "skipped" };
  const supabase = createAdminClient();
  const { data: settings } = await (supabase.from("settings").select("*").limit(1).maybeSingle() as any) as { data: any };
  const storeName = settings?.store_name || "YeriHisset";
  const to = settings?.admin_notify_email || settings?.contact_email || settings?.smtp_from_email || settings?.smtp_user;
  if (!to) return { status: "skipped", error: "Admin e-posta adresi ayarlı değil" };

  const rows = items.map((i) => {
    const label = [i.title, i.variantLabel].filter(Boolean).join(" · ");
    const sku = i.sku ? ` <span style="font-family:monospace;color:#94a3b8">(${i.sku})</span>` : "";
    const barcode = i.barcode ? `<div style="font-size:12px;color:#94a3b8;font-family:monospace;margin-top:2px">Barkod: ${i.barcode}</div>` : "";
    return `<li style="margin:0 0 8px;font-size:14px;color:#334155"><b>${label}</b>${sku}${barcode}</li>`;
  }).join("");

  const bodyHtml = `
    <h1 style="font-size:22px;font-weight:800;color:#b91c1c;margin:0 0 12px">⚠️ Stok 0 oldu</h1>
    <p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 12px">
      Aşağıdaki ürün(ler) son satışla <b>tükendi</b>. Satış noktalarında (Trendyol, Instagram vb.)
      <b>ürünü kapatmayı</b> unutma — aksi halde olmayan stoktan sipariş gelebilir.
    </p>
    <ul style="margin:0 0 16px;padding-left:20px">${rows}</ul>
    <p style="font-size:13px;color:#9ca3af;margin:0">Stok girişi yaptığında bekleyenlere otomatik "stok geldi" e-postası gider.</p>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "", smtp_port: settings?.smtp_port, smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user, smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      to,
      subject: `⚠️ Stok 0 — ${items.length} ürün tükendi, satış noktalarında kapat`,
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
    });
    return { status: "sent" };
  } catch (err: any) {
    return { status: "failed", error: err?.message || "Email gönderim hatası" };
  }
}

/**
 * Bir siparişin kalemlerinden stoğu 0'a düşenleri bulup admin'e uyarı gönderir.
 * reduce_order_stock çağrıldıktan SONRA çağrılmalı (stok güncel).
 */
export async function alertOutOfStockForOrder(orderId: string): Promise<void> {
  const supabase = createAdminClient();
  const { data: ord } = await (supabase as any).from("orders").select("user_id").eq("id", orderId).maybeSingle();
  if (await isTestOrder(supabase, ord?.user_id)) return; // regresyon test siparişi — uyarı yok
  const { data: oi } = await (supabase as any).from("order_items")
    .select("product_id, variant_id").eq("order_id", orderId);
  const items = (oi as any[]) || [];
  if (!items.length) return;

  const out: Array<{ title: string; variantLabel?: string | null; sku?: string | null; barcode?: string | null }> = [];

  const variantIds = [...new Set(items.filter((i) => i.variant_id).map((i) => i.variant_id))];
  const productIds = [...new Set(items.map((i) => i.product_id).filter(Boolean))];

  // Ürün başlıkları (tüm kalemler için)
  const titleMap = new Map<string, string>();
  if (productIds.length) {
    const { data: ps } = await (supabase as any).from("products").select("id, title, stock").in("id", productIds);
    for (const p of (ps as any[]) || []) {
      titleMap.set(p.id, p.title ?? "Ürün");
      // Varyantsız ürün: stoğu 0 ise ekle
      if (items.some((i) => i.product_id === p.id && !i.variant_id) && Number(p.stock ?? 0) <= 0) {
        out.push({ title: p.title ?? "Ürün", variantLabel: null, sku: null });
      }
    }
  }

  if (variantIds.length) {
    // Varyantlar (embed'siz) — stok 0 olanları bul
    const { data: vs } = await (supabase as any).from("product_variants")
      .select("id, stock, sku, barcode, product_id, variant_option_id").in("id", variantIds);
    const zeroVs = ((vs as any[]) || []).filter((v) => Number(v.stock ?? 0) <= 0);
    // Varyant değer + grup adı ayrı çek
    const optIds = [...new Set(zeroVs.map((v) => v.variant_option_id).filter(Boolean))];
    const optMap = new Map<string, string>();
    if (optIds.length) {
      const { data: opts } = await (supabase as any).from("variant_options")
        .select("id, value, variant_groups(name)").in("id", optIds);
      for (const o of (opts as any[]) || []) {
        const gn = o.variant_groups?.name; // tek seviye embed genelde çalışır; yoksa değer yeterli
        optMap.set(o.id, gn ? `${gn}: ${o.value}` : (o.value ?? ""));
      }
    }
    for (const v of zeroVs) {
      out.push({ title: titleMap.get(v.product_id) ?? "Ürün", variantLabel: optMap.get(v.variant_option_id) ?? null, sku: v.sku, barcode: v.barcode ?? null });
    }
  }

  if (out.length) await sendAdminOutOfStockAlert(out);
}

/**
 * ADMIN'e "Yeni Sipariş" bildirimi — sipariş oluşunca mağaza sahibine gider.
 * Alıcı: settings.admin_notify_email varsa o, yoksa settings.contact_email.
 * İşlemseldir (abonelik çıkışı yok). Müşteriye giden order_placed'den ayrıdır.
 */
export async function sendAdminNewOrderNotification(
  orderId: string
): Promise<{ status: "sent" | "failed" | "skipped"; error?: string }> {
  const supabase = createAdminClient();

  // EMBED YOK — self-host PostgREST embed'leri kırılgan; ilişkileri ayrı çek.
  const { data: order } = await (supabase
    .from("orders")
    .select("id, order_number, total_amount, status, created_at, shipping_address, payment_method, user_id")
    .eq("id", orderId)
    .maybeSingle() as any) as { data: any };

  if (!order) return { status: "skipped", error: "Sipariş bulunamadı" };
  if (await isTestOrder(supabase, order.user_id)) return { status: "skipped", error: "Test siparişi (regresyon) — bildirim yok" };

  const { data: settings } = await (supabase.from("settings").select("*").limit(1).maybeSingle() as any) as { data: any };
  const storeName = settings?.store_name || "YeriHisset";
  const storeUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
  const to = settings?.admin_notify_email || settings?.contact_email || settings?.smtp_from_email || settings?.smtp_user;
  if (!to) return { status: "skipped", error: "Admin e-posta adresi ayarlı değil" };

  // Müşteri (profil)
  let profile: any = null;
  if (order.user_id) {
    const { data: p } = await (supabase as any).from("profiles")
      .select("first_name, last_name, email, phone").eq("id", order.user_id).maybeSingle();
    profile = p ?? null;
  }
  const customerName = escapeHtml([profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "—");

  // Sipariş kalemleri + ürün başlığı + numara/varyant + stok kodu (ayrı sorgularla)
  const items = await fetchOrderLineItems(supabase, orderId);
  const shortId = (order as any).order_number ? `YH${(order as any).order_number}` : order.id.slice(0, 8).toUpperCase();
  const payLabel = order.payment_method === "bank_transfer" ? "Havale/EFT" : order.payment_method === "garanti" ? "Kart (Garanti)" : "Kart (iyzico)";

  const bodyHtml = `
    <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 12px">🛒 Yeni Sipariş — ${shortId}</h1>
    <table style="width:100%;font-size:14px;color:#374151;margin:0 0 16px">
      <tr><td style="padding:3px 0;color:#6b7280">Müşteri</td><td style="padding:3px 0;font-weight:700">${customerName}</td></tr>
      <tr><td style="padding:3px 0;color:#6b7280">E-posta</td><td style="padding:3px 0">${escapeHtml(profile?.email ?? "—")}</td></tr>
      <tr><td style="padding:3px 0;color:#6b7280">Telefon</td><td style="padding:3px 0">${escapeHtml(profile?.phone ?? "—")}</td></tr>
      <tr><td style="padding:3px 0;color:#6b7280">Ödeme</td><td style="padding:3px 0;font-weight:700">${payLabel}</td></tr>
      <tr><td style="padding:3px 0;color:#6b7280">Tutar</td><td style="padding:3px 0;font-weight:800;color:#166534">₺${Number(order.total_amount).toFixed(2)}</td></tr>
    </table>
    ${buildOrderItemsHtml(items)}
    ${formatAddressHtml(order.shipping_address) ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;margin:0 0 16px;font-size:13px;color:#475569"><b>Teslimat:</b><br>${formatAddressHtml(order.shipping_address)}</div>` : ""}
    <div style="text-align:center;margin:8px 0 0">
      <a href="${storeUrl}/admin/orders" style="display:inline-block;background:#536430;color:#fff;text-decoration:none;padding:12px 28px;border-radius:12px;font-weight:800;font-size:14px">Siparişi Yönet</a>
    </div>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      to,
      subject: `🛒 Yeni Sipariş ${shortId} — ₺${Number(order.total_amount).toFixed(2)} (${payLabel})`,
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
    });
    return { status: "sent" };
  } catch (err: any) {
    return { status: "failed", error: err?.message || "Email gönderim hatası" };
  }
}

/**
 * E-posta doğrulama (onay) e-postası — app SMTP ile. Kendi token'ımızla
 * çalışır (GoTrue'ya bağlı değil). Link tıklanınca profiles.email_verified true.
 */
export async function sendEmailVerification(params: {
  to: string;
  name?: string | null;
  verifyUrl: string;
}): Promise<{ status: "sent" | "failed"; error?: string }> {
  const supabase = createAdminClient();
  const { data: settings } = await (supabase as any).from("settings").select("*").limit(1).maybeSingle();
  const storeName = settings?.store_name || "YeriHisset";
  const name = escapeHtml((params.name || "").trim() || "Merhaba");

  const bodyHtml = `
    <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 12px">E-postanı Onayla</h1>
    <p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 8px">
      ${name}, ${storeName} hesabın oluşturuldu. Sipariş ve kargo bildirimlerini doğru adresine iletebilmemiz için e-postanı onaylaman yeterli.
    </p>
    <div style="text-align:center;margin:28px 0">
      <a href="${params.verifyUrl}" style="display:inline-block;background:#6b7f3a;color:#fff;text-decoration:none;padding:14px 34px;border-radius:14px;font-weight:800;font-size:15px">
        E-postamı Onayla
      </a>
    </div>
    <p style="font-size:13px;color:#9ca3af;line-height:1.6;margin:16px 0 0">
      Alışverişe devam etmek için onay şart değil; istediğin zaman onaylayabilirsin. Bu hesabı sen oluşturmadıysan bu e-postayı yok say.
    </p>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      headers: { [TEMPLATE_HEADER]: "email_verification" }, // e-posta onayı türü (mail-guard)
      to: params.to,
      subject: `${storeName} — E-postanı onayla`,
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
    });
    return { status: "sent" };
  } catch (err: any) {
    return { status: "failed", error: err?.message || "Email gönderim hatası" };
  }
}

/**
 * Şifre sıfırlama e-postası — uygulama SMTP'si (nodemailer) ile gönderilir.
 * GoTrue'nun kendi SMTP'sine (auth/v1/recover) bağımlı DEĞİL; recovery linki
 * admin.generateLink ile üretilir, markalı e-postayla bu fonksiyon gönderir.
 */
export async function sendPasswordRecoveryEmail(params: {
  to: string;
  name?: string | null;
  actionUrl: string;
}): Promise<{ status: "sent" | "failed"; error?: string }> {
  const supabase = createAdminClient();
  const { data: settings } = await (supabase as any).from("settings").select("*").limit(1).maybeSingle();
  const storeName = settings?.store_name || "YeriHisset";
  const name = escapeHtml((params.name || "").trim() || "Merhaba");

  const bodyHtml = `
    <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 12px">Şifre Sıfırlama</h1>
    <p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 8px">
      Merhaba ${name}, hesabın için şifre sıfırlama talebi aldık. Yeni şifreni oluşturmak için aşağıdaki butona tıklaman yeterli.
    </p>
    <div style="text-align:center;margin:28px 0">
      <a href="${params.actionUrl}" style="display:inline-block;background:#536430;color:#fff;text-decoration:none;padding:14px 36px;border-radius:14px;font-weight:800;font-size:15px">
        Yeni Şifre Oluştur
      </a>
    </div>
    <p style="font-size:13px;color:#9ca3af;line-height:1.6;margin:16px 0 0">
      Bu talebi sen yapmadıysan bu e-postayı yok sayabilirsin; şifren değişmez. Güvenliğin için bu bağlantı kısa süre sonra geçerliliğini yitirir.
    </p>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      headers: { [TEMPLATE_HEADER]: "password_recovery" }, // e-posta onayı türü (mail-guard)
      to: params.to,
      subject: `${storeName} — Şifre sıfırlama bağlantın`,
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
    });
    return { status: "sent" };
  } catch (err: any) {
    return { status: "failed", error: err?.message || "Email gönderim hatası" };
  }
}

/**
 * MİSAFİR SİPARİŞİ → HESAP AKTİVASYONU. Misafir checkout'ta şifresiz hesap
 * açılır; bu e-posta şifre belirleme bağlantısı (kendi domainimizde, recovery
 * token) gönderir. Tıklayınca şifresini belirler, giriş yapmış olur ve
 * siparişlerini takip eder. Bağlantı e-posta sahipliğini de doğrular.
 */
export async function sendGuestActivationEmail(params: {
  email: string;
  name?: string | null;
  orderLabel?: string | null;
  stamp?: boolean; // false: çağıran 60 sn beklemesini zaten kontrol etti (Tekrar gönder)
}): Promise<{ status: "sent" | "failed"; error?: string }> {
  const supabase = createAdminClient();
  // İlk gönderim de 60 sn beklemeyi başlatır — sipariş ekranındaki "Tekrar gönder" hemen yeni bağlantı üretmesin (2026-12-07)
  if (params.stamp !== false) await mailCooldownOk(supabase, "guest", params.email);
  const storeUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
  const { data: settings } = await (supabase as any).from("settings").select("*").limit(1).maybeSingle();
  const storeName = settings?.store_name || "YeriHisset";

  const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
    type: "recovery",
    email: params.email,
    options: { redirectTo: `${storeUrl}/sifre-belirle` },
  } as any);
  const hashedToken = (linkData as any)?.properties?.hashed_token;
  if (linkErr || !hashedToken) return { status: "failed", error: linkErr?.message || "Bağlantı üretilemedi" };
  const actionUrl = `${storeUrl}/sifre-belirle?token_hash=${hashedToken}&type=recovery`;

  const name = escapeHtml((params.name || "").trim() || "Merhaba");
  const li = (t: string) => `<li style="margin:0 0 6px">${t}</li>`;
  const bodyHtml = `
    <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 12px">Siparişini takip etmek için hesabını aktifleştir</h1>
    <p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 8px">
      ${name === "Merhaba" ? "Merhaba" : `Merhaba ${name}`}, ${params.orderLabel ? `<b>${params.orderLabel}</b> numaralı ` : ""}siparişini aldık. Siparişinle birlikte bu e-posta adresine bir ${storeName} hesabı açıldı. Şifreni belirlemen yeterli:
    </p>
    <div style="text-align:center;margin:26px 0">
      <a href="${actionUrl}" style="display:inline-block;background:#4d7c0f;color:#fff;text-decoration:none;padding:14px 36px;border-radius:14px;font-weight:800;font-size:15px">
        Şifremi Belirle
      </a>
    </div>
    <p style="font-size:14px;color:#374151;font-weight:700;margin:0 0 8px">Hesabınla neler yapabilirsin?</p>
    <ul style="margin:0 0 16px;padding:0 0 0 18px;font-size:14px;color:#475569;line-height:1.5">
      ${li("Siparişini ve kargo takip numaranı görebilirsin")}
      ${li("İade / değişim talebi açıp bizimle doğrudan yazışabilirsin")}
      ${li("Kayıtlı adresinle bir sonraki alışverişini hızlıca tamamlarsın")}
      ${li("Favorilerini saklar, tükenen ürün için “stok gelince haber ver” diyebilirsin")}
      ${li("Satış ortağı olup YeriHisset Kredisi kazanabilirsin")}
    </ul>
    <p style="font-size:12px;color:#9ca3af;line-height:1.6;margin:16px 0 0">
      Güvenliğin için bu bağlantı kısa süre sonra geçerliliğini yitirir; süresi dolarsa giriş ekranındaki “Şifremi unuttum” ile yenisini alabilirsin. Bu siparişi sen vermediysen bu e-postayı yok sayabilirsin.
    </p>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      headers: { [TEMPLATE_HEADER]: "guest_activation" }, // e-posta onayı türü (mail-guard)
      to: params.email,
      subject: `${storeName} — Siparişini takip et: şifreni belirle`,
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
    });
    return { status: "sent" };
  } catch (err: any) {
    return { status: "failed", error: err?.message || "Email gönderim hatası" };
  }
}

/**
 * Stok bildirimi KAYIT ONAYI — kişi ilk kez "stok gelince haber ver" deyip
 * e-posta bırakınca ANINDA gider. Ürün fotosu + kısa barefoot tanıtımı +
 * "listemize kaydoldunuz" mesajı. (Stok gelince giden bildirimden ayrıdır.)
 */
export async function sendStockNotifySignupWelcome(params: {
  to: string;
  name?: string | null;
  productTitle: string;
  productUrl: string;
  productImage?: string | null;
  variantLabel?: string | null;
}): Promise<{ status: "sent" | "failed"; error?: string }> {
  const supabase = createAdminClient();
  const { data: settings } = await (supabase as any).from("settings").select("*").limit(1).maybeSingle();
  const storeName = settings?.store_name || "YeriHisset";
  const name = escapeHtml((params.name || "").trim() || "Merhaba");
  const forWhat = params.variantLabel
    ? `<b>${params.productTitle}</b> (${params.variantLabel})`
    : `<b>${params.productTitle}</b>`;

  const imageBlock = params.productImage
    ? `<div style="text-align:center;margin:8px 0 20px">
         <img src="${params.productImage}" alt="${params.productTitle}" width="260"
           style="max-width:260px;width:100%;border-radius:16px;border:1px solid #eef1e6" />
       </div>`
    : "";

  const bodyHtml = `
    <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 12px">Listemize kaydoldunuz 🌱</h1>
    <p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 12px">
      ${name}, ${forWhat} için stok bildirimi talebinizi aldık. Ürün <b>stoğa girer girmez ilk siz haberdar olacaksınız</b> — kaçırmazsınız.
    </p>
    ${imageBlock}
    <div style="background:#f7f9f0;border:1px solid #e6ecd3;border-radius:16px;padding:16px 18px;margin:0 0 8px">
      <p style="font-size:14px;color:#4d5e2a;font-weight:800;margin:0 0 6px">Barefoot (çıplak ayak) nedir?</p>
      <p style="font-size:13px;color:#5b6b3a;line-height:1.6;margin:0">
        Geniş burun, sıfır topuk farkı ve esnek ince taban ile ayağın doğal hareketini destekleyen ayakkabılardır.
        Ayak parmakları rahatça yayılır, duruş ve denge güçlenir — âdeta yalınayak yürüyormuş hissi verir.
      </p>
    </div>
    <div style="text-align:center;margin:24px 0 6px">
      <a href="${params.productUrl}" style="display:inline-block;background:#6b7f3a;color:#fff;text-decoration:none;padding:13px 30px;border-radius:14px;font-weight:800;font-size:15px">
        Ürünü İncele
      </a>
    </div>
    <p style="font-size:13px;color:#9ca3af;line-height:1.6;margin:16px 0 0">
      Bu e-postayı, ${storeName}'te bu ürün için "stok gelince haber ver" talebinde bulunduğunuz için aldınız.
    </p>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      to: params.to,
      subject: `Kaydınız alındı: ${params.productTitle} stoğa girince haber vereceğiz`,
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
      headers: { ...listUnsubHeader(settings), [TEMPLATE_HEADER]: "stock_notify_signup" }, // + e-posta onayı türü (mail-guard)
    });
    return { status: "sent" };
  } catch (err: any) {
    return { status: "failed", error: err?.message || "Email gönderim hatası" };
  }
}

/**
 * "Stok geldi" bildirimi — beklediği ürün tekrar stoğa girince müşteriye gider.
 */
export async function sendBackInStockNotification(params: {
  to: string;
  name?: string | null;
  productTitle: string;
  productUrl: string;
  productImage?: string | null;   // ürün fotoğrafı (kullanıcı isteği 2026-10-25)
  variantLabel?: string | null;   // beklenen numara
}): Promise<{ status: "sent" | "failed"; error?: string }> {
  const supabase = createAdminClient();
  const { data: settings } = await (supabase as any).from("settings").select("*").limit(1).maybeSingle();
  const storeName = settings?.store_name || "YeriHisset";
  const name = escapeHtml((params.name || "").trim() || "Merhaba");

  const bodyHtml = `
    <h1 style="font-size:22px;font-weight:800;color:#111827;margin:0 0 12px">🎉 İyi haber! Ürün tekrar stokta</h1>
    <p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 8px">
      ${name}, beklediğin <b>${escapeHtml(params.productTitle)}</b>${params.variantLabel ? ` (<b>${escapeHtml(params.variantLabel)}</b> numara)` : ""} yeniden stoklarımızda. Stoklar sınırlı olabilir — kaçırmadan göz at.
    </p>
    ${params.productImage ? `<div style="text-align:center;margin:20px 0 8px">
      <a href="${params.productUrl}"><img src="${params.productImage}" alt="${escapeHtml(params.productTitle)}" width="300"
        style="max-width:300px;width:100%;border-radius:16px;border:1px solid #eef1e6" /></a>
    </div>` : ""}
    <div style="text-align:center;margin:28px 0">
      <a href="${params.productUrl}" style="display:inline-block;background:#6b7f3a;color:#fff;text-decoration:none;padding:14px 32px;border-radius:14px;font-weight:800;font-size:15px">
        Ürüne Git
      </a>
    </div>
    <p style="font-size:13px;color:#9ca3af;line-height:1.6;margin:16px 0 0">
      Bu e-postayı, ${storeName}'te bu ürün için "stok gelince haber ver" talebinde bulunduğun için aldın.
    </p>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };

  try {
    const transporter = createMailTransport(smtpConfig);
    await transporter.sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      to: params.to,
      subject: `Tekrar stokta: ${params.productTitle}`,
      html: buildEmailDocument(bodyHtml, storeName),
      text: htmlToText(bodyHtml),
      headers: { ...listUnsubHeader(settings), [TEMPLATE_HEADER]: "back_in_stock" }, // + e-posta onayı türü (mail-guard)
    });
    return { status: "sent" };
  } catch (err: any) {
    return { status: "failed", error: err?.message || "Email gönderim hatası" };
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * ADMIN'e SUNUCU UYARISI — scripts/server-health.sh → /api/cron/server-health.
 * Alıcı: settings.admin_notify_email || contact_email (yeni sipariş bildirimiyle aynı).
 * problems boşsa "sorunlar giderildi" e-postası. fresh: bu e-postada yeni çıkan sorunlar.
 */
export async function sendAdminSystemAlert(
  subject: string,
  problems: { key: string; label: string; status: string; value: string; hint: string }[],
  fresh: string[] = []
): Promise<{ status: "sent" | "failed" | "skipped"; error?: string }> {
  const supabase = createAdminClient();
  const { data: settings } = await (supabase.from("settings").select("*").limit(1).maybeSingle() as any) as { data: any };
  const storeName = settings?.store_name || "YeriHisset";
  const storeUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
  const to = settings?.admin_notify_email || settings?.contact_email || settings?.smtp_from_email || settings?.smtp_user;
  if (!to) return { status: "skipped", error: "Admin e-posta adresi ayarlı değil" };

  const rows = problems.map((p) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;vertical-align:top;font-size:16px">${p.status === "fail" ? "🔴" : "🟠"}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #f1f5f9">
          <div style="font-weight:800;color:#111827">${escapeHtml(p.label)}${fresh.includes(p.key) ? ' <span style="font-size:11px;color:#b91c1c">YENİ</span>' : ""}</div>
          <div style="color:#374151;font-size:13px">${escapeHtml(p.value)}</div>
          ${p.hint ? `<div style="color:#6b7280;font-size:12px;margin-top:2px">→ ${escapeHtml(p.hint)}</div>` : ""}
        </td>
      </tr>`).join("");
  const bodyHtml = problems.length
    ? `<h1 style="font-size:20px;font-weight:800;color:#111827;margin:0 0 8px">⚠️ Sunucu uyarısı</h1>
       <p style="font-size:14px;color:#374151;margin:0 0 14px">Otomatik sağlık kontrolü şu sorunları buldu. Ne yapacağından emin değilsen bu e-postayı olduğu gibi Claude'a ilet.</p>
       <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px">${rows}</table>`
    : `<h1 style="font-size:20px;font-weight:800;color:#166534;margin:0 0 8px">✅ Sunucu sorunları giderildi</h1>
       <p style="font-size:14px;color:#374151;margin:0 0 14px">Önceki uyarıdaki sorunların hepsi düzeldi; tüm kontroller sağlıklı.</p>`;
  const html = `${bodyHtml}
    <div style="text-align:center;margin:8px 0 0">
      <a href="${storeUrl}/admin" style="display:inline-block;background:#536430;color:#fff;text-decoration:none;padding:12px 28px;border-radius:12px;font-weight:800;font-size:14px">Dashboard'u aç</a>
    </div>`;

  const smtpConfig = buildSmtpConfig({
    smtp_host: settings?.smtp_host || "",
    smtp_port: settings?.smtp_port,
    smtp_secure: settings?.smtp_secure,
    smtp_user: settings?.smtp_user,
    smtp_password: settings?.smtp_password,
  });
  if (!smtpConfig.host || !smtpConfig.auth.user) return { status: "failed", error: "SMTP ayarları eksik" };
  try {
    await createMailTransport(smtpConfig).sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      to,
      subject: `${subject} — ${storeName}`,
      html: buildEmailDocument(html, storeName),
      text: htmlToText(html),
    });
    return { status: "sent" };
  } catch (err: any) {
    console.error("[server-health alert]", err?.message || err);
    return { status: "failed", error: err?.message || "Bilinmeyen hata" };
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * MÜŞTERİYE E-POSTA GİDEMEDİ → sipariş Süreç Takibi'ne not + yöneticiye e-posta.
 * (Sipariş onayı / hesap aktivasyonu.) Test ortamındaki e-posta kilidi engellemesi
 * beklenen bir durum → yalnız not düşülür, yöneticiye e-posta atılmaz.
 */
export async function reportCustomerEmailFailure(params: {
  orderId: string;
  email: string | null;
  kind: "sipariş onayı" | "hesap aktivasyonu";
  reason?: string | null;
}): Promise<void> {
  try {
    const supabase = createAdminClient();
    const reason = (params.reason || "bilinmeyen hata").slice(0, 300);
    const locked = /E-posta kilidi/i.test(reason);
    await (supabase as any).from("order_events").insert({
      order_id: params.orderId,
      type: "note",
      note: `⚠ Müşteriye ${params.kind} e-postası gönderilemedi${params.email ? ` (${params.email})` : ""}: ${reason}`,
    });
    if (locked) return;

    const { data: settings } = await (supabase.from("settings").select("*").limit(1).maybeSingle() as any) as { data: any };
    const { data: order } = await (supabase as any).from("orders").select("order_number").eq("id", params.orderId).maybeSingle();
    const storeName = settings?.store_name || "YeriHisset";
    const storeUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://yerihisset.com";
    const to = settings?.admin_notify_email || settings?.contact_email || settings?.smtp_from_email || settings?.smtp_user;
    if (!to) return;
    const label = order?.order_number ? `YH${order.order_number}` : params.orderId.slice(0, 8).toUpperCase();
    const html = `
      <h1 style="font-size:20px;font-weight:800;color:#111827;margin:0 0 8px">⚠️ Müşteriye e-posta gönderilemedi</h1>
      <p style="font-size:14px;color:#374151;margin:0 0 12px;line-height:1.6">
        <b>${escapeHtml(label)}</b> numaralı siparişin <b>${escapeHtml(params.kind)}</b> e-postası
        ${params.email ? `<b>${escapeHtml(params.email)}</b> adresine` : ""} gönderilemedi.
      </p>
      <p style="font-size:13px;color:#6b7280;margin:0 0 14px">Sebep: ${escapeHtml(reason)}</p>
      <p style="font-size:14px;color:#374151;margin:0 0 14px">Sipariş sisteme kaydedildi. Müşteriye telefonla ulaşabilir ya da sipariş detayından durumu kontrol edebilirsin. Hata sürekli tekrarlanıyorsa e-posta (SMTP) ayarlarını kontrol et.</p>
      <div style="text-align:center;margin:8px 0 0">
        <a href="${storeUrl}/admin/orders" style="display:inline-block;background:#536430;color:#fff;text-decoration:none;padding:12px 28px;border-radius:12px;font-weight:800;font-size:14px">Siparişleri aç</a>
      </div>`;
    const smtpConfig = buildSmtpConfig({
      smtp_host: settings?.smtp_host || "",
      smtp_port: settings?.smtp_port,
      smtp_secure: settings?.smtp_secure,
      smtp_user: settings?.smtp_user,
      smtp_password: settings?.smtp_password,
    });
    if (!smtpConfig.host || !smtpConfig.auth.user) return;
    await createMailTransport(smtpConfig).sendMail({
      from: `"${settings?.smtp_from_name || storeName}" <${settings?.smtp_from_email || smtpConfig.auth.user}>`,
      to,
      subject: `Müşteriye e-posta gönderilemedi (${label}) — ${storeName}`,
      html: buildEmailDocument(html, storeName),
      text: htmlToText(html),
    });
  } catch (e: any) {
    console.error("[customer-email-failure]", e?.message || e);
  }
}
