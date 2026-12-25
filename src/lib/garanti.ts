/* eslint-disable @typescript-eslint/no-explicit-any */
// GARANTİ BBVA SANAL POS (kullanıcı 2026-12-16: "garanti için entegrasyon yaz").
// Model: 3D_OOS_PAY (Ortak Ödeme Sayfası) — kart bilgisi Garanti'nin sayfasında girilir, siteye hiç gelmez; 3D doğrulama
// ve tahsilat bankada biter, sonuç tarayıcıyla successurl / errorurl'e POST edilir (/api/checkout/garanti/callback).
// İade / iptal / sipariş sorgusu: sunucudan XML (VPServlet).
//
// Garanti'nin herkese açık test ortamında (sanalposprovtest) 2026-12-16'da denendi: form imzası kabul (PROVOOS),
// dönüş imzası = base64(SHA1(hashparams alanlarının değerleri + mağaza anahtarı)), sipariş sorgusu imzası (PROVAUT,
// kart no boş), iade / iptal imzası (PROVRFN) kabul; yanlış şifre → "0651 Kimlik doğrulama başarısız".
//
// Sunucu .env.local:
//   GARANTI_MODE=TEST | PROD                 (yoksa TEST)
//   GARANTI_MERCHANT_ID=…  GARANTI_TERMINAL_ID=…
//   GARANTI_STORE_KEY=…                      (panel › 3D Secure anahtarı)
//   GARANTI_PROVOOS_PASSWORD=…               (ortak ödeme sayfası — satış)
//   GARANTI_PROVAUT_PASSWORD=…               (sipariş sorgusu)
//   GARANTI_PROVRFN_PASSWORD=…               (iade / iptal)
//   GARANTI_3D_URL / GARANTI_API_URL         (isteğe bağlı; adresler değişirse)
import crypto from "node:crypto";

const TEST_HOST = "https://sanalposprovtest.garantibbva.com.tr";
const PROD_HOST = "https://sanalposprov.garanti.com.tr";

export type GarantiConfig = {
  mode: "TEST" | "PROD";
  merchantId: string;
  terminalId: string;
  storeKey: string;
  oosPassword: string;
  authPassword: string;
  refundPassword: string;
  formUrl: string;
  apiUrl: string;
};

export function garantiConfig(env: Record<string, string | undefined> = process.env): GarantiConfig | null {
  const mode = String(env.GARANTI_MODE || "TEST").toUpperCase() === "PROD" ? "PROD" : "TEST";
  const c = {
    mode: mode as "TEST" | "PROD",
    merchantId: String(env.GARANTI_MERCHANT_ID || "").trim(),
    terminalId: String(env.GARANTI_TERMINAL_ID || "").trim(),
    storeKey: String(env.GARANTI_STORE_KEY || ""),
    oosPassword: String(env.GARANTI_PROVOOS_PASSWORD || ""),
    authPassword: String(env.GARANTI_PROVAUT_PASSWORD || ""),
    refundPassword: String(env.GARANTI_PROVRFN_PASSWORD || ""),
    formUrl: env.GARANTI_3D_URL || `${mode === "PROD" ? PROD_HOST : TEST_HOST}/servlet/gt3dengine`,
    apiUrl: env.GARANTI_API_URL || `${mode === "PROD" ? PROD_HOST : TEST_HOST}/VPServlet`,
  };
  // Satış için zorunlular (iade / sorgu şifresi yoksa o işlemler açık hata verir, satış yine çalışır)
  if (!c.merchantId || !c.terminalId || !c.storeKey || !c.oosPassword) return null;
  return c;
}

const upperHex = (algo: "sha1" | "sha512", s: string) =>
  crypto.createHash(algo).update(Buffer.from(s, "latin1")).digest("hex").toUpperCase();

/** SHA1(şifre + 9 haneye sıfırla doldurulmuş terminal no), büyük harf */
export function hashedPassword(password: string, terminalId: string): string {
  return upperHex("sha1", password + terminalId.padStart(9, "0"));
}

/** Kuruş (tam sayı, nokta yok): 1.234,50 TL → "123450" */
export function toKurus(amount: number): string {
  return String(Math.round(Number(amount) * 100));
}

/** Garanti sipariş numarası: harf / rakam, en çok 36. Her ödeme denemesi ayrı sipariş olduğundan tekil. */
export function garantiOrderId(orderNumber: number | string | null | undefined, uuid: string): string {
  const tail = Date.now().toString(36).toUpperCase();
  const head = orderNumber ? `YH${orderNumber}` : `YH${uuid.replace(/-/g, "").slice(0, 12).toUpperCase()}`;
  return `${head}T${tail}`.replace(/[^A-Za-z0-9]/g, "").slice(0, 36);
}

/** Ortak ödeme sayfasına giden form (tarayıcı bu alanlarla formUrl'e POST eder) */
export function buildOosForm(c: GarantiConfig, o: {
  orderId: string; amount: number; email: string; ip: string; successUrl: string; errorUrl: string; installments?: string;
}): { action: string; fields: Record<string, string> } {
  const amount = toKurus(o.amount);
  const installment = o.installments ?? "";
  const type = "sales";
  const currency = "949";
  const secure3dhash = upperHex("sha512",
    c.terminalId + o.orderId + amount + currency + o.successUrl + o.errorUrl + type + installment + c.storeKey
    + hashedPassword(c.oosPassword, c.terminalId));
  return {
    action: c.formUrl,
    fields: {
      mode: c.mode,
      apiversion: "512",
      secure3dsecuritylevel: "3D_OOS_PAY",
      terminalprovuserid: "PROVOOS",
      terminaluserid: "PROVOOS",
      terminalmerchantid: c.merchantId,
      terminalid: c.terminalId,
      orderid: o.orderId,
      successurl: o.successUrl,
      errorurl: o.errorUrl,
      customeremailaddress: (o.email || "").slice(0, 64),
      customeripaddress: (o.ip || "127.0.0.1").slice(0, 20),
      companyname: "YERIHISSET",
      lang: "tr",
      txntimestamp: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
      refreshtime: "1",
      secure3dhash,
      txnamount: amount,
      txntype: type,
      txncurrencycode: currency,
      txninstallmentcount: installment,
    },
  };
}

/** Dönüş imzası: base64(SHA1 | SHA512 (hashparams'taki alanların değerleri + mağaza anahtarı)). oid imzada olmalı. */
export function verifyReturnHash(p: Record<string, string>, storeKey: string): boolean {
  const names = String(p.hashparams || "").split(":").filter(Boolean);
  if (!names.length || !p.hash || !storeKey) return false;
  if (!names.includes("oid") && !names.includes("orderid")) return false;
  const val = names.map((k) => p[k] ?? "").join("");
  if (p.hashparamsval && p.hashparamsval !== val) return false;
  const src = Buffer.from(val + storeKey, "latin1");
  const want = String(p.hash).trim();
  return ["sha1", "sha512"].some((a) => {
    const h = crypto.createHash(a).update(src).digest();
    return h.toString("base64") === want || h.toString("hex").toUpperCase() === want.toUpperCase();
  });
}

/** Dönüşteki alanlara göre ödeme onaylandı mı (3D doğrulama 1–4 + banka onayı 00) */
export function returnApproved(p: Record<string, string>): boolean {
  const md = String(p.mdstatus ?? "");
  const mdOk = md === "" ? false : ["1", "2", "3", "4"].includes(md);
  return mdOk && p.procreturncode === "00" && /^approved$/i.test(String(p.response || ""));
}

/**
 * GarantiPay (YH41807, 2026-12-25): müşteri bankanın sayfasında kart yazmak yerine Garanti uygulamasından onaylar; 3D adımı
 * olmadığından dönüşte mdstatus gelmez. Ortak ödeme sayfasında tahsilatı banka yapar → İMZALI alanlar "00 / Approved" +
 * provizyon no diyorsa para çekilmiştir. mdstatus imzada olmadığından yalnız hiç gelmediğinde bu kurala bakılır (gelip de
 * başarısızsa değil). Çağıran önce verifyReturnHash ile imzayı doğrular.
 */
export function returnApprovedNo3d(p: Record<string, string>): boolean {
  const signed = String(p.hashparams || "").split(":");
  return String(p.mdstatus ?? "") === "" && ["procreturncode", "response", "authcode"].every((k) => signed.includes(k))
    && p.procreturncode === "00" && /^approved$/i.test(String(p.response || "")) && String(p.authcode || "").trim() !== "";
}

/** Dönüşteki sipariş numarası */
export function returnOrderId(p: Record<string, string>): string {
  return String(p.oid || p.orderid || "").trim();
}

// ── XML (VPServlet) ──────────────────────────────────────────────────────────
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function tag(xml: string, name: string): string {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim() : "";
}

export type GvpsResult = {
  ok: boolean;            // Transaction/Response/Code = 00
  code: string;
  reasonCode: string;
  message: string;        // anlaşılır hata (ErrorMsg › SysErrMsg › Message)
  retref: string;
  xml: string;
};

async function gvps(c: GarantiConfig, o: {
  type: "orderinq" | "refund" | "void"; user: "PROVAUT" | "PROVRFN"; password: string;
  orderId: string; amount: string; ip: string; email?: string; originalRetref?: string;
}): Promise<GvpsResult> {
  if (!o.password) return { ok: false, code: "", reasonCode: "", message: `Sunucuda ${o.user} şifresi tanımlı değil (GARANTI_${o.user}_PASSWORD)`, retref: "", xml: "" };
  const hash = upperHex("sha512", o.orderId + c.terminalId + "" + o.amount + "949" + hashedPassword(o.password, c.terminalId));
  const extra = o.type === "orderinq" ? "<ListPageNum>0</ListPageNum>" : "";
  const orig = o.type === "void" && o.originalRetref ? `<OriginalRetrefNum>${esc(o.originalRetref)}</OriginalRetrefNum>` : "";
  const xml = `<?xml version="1.0" encoding="UTF-8"?><GVPSRequest><Mode>${c.mode}</Mode><Version>512</Version>`
    + `<Terminal><ProvUserID>${o.user}</ProvUserID><HashData>${hash}</HashData><UserID>${o.user}</UserID><ID>${esc(c.terminalId)}</ID><MerchantID>${esc(c.merchantId)}</MerchantID></Terminal>`
    + `<Customer><IPAddress>${esc((o.ip || "127.0.0.1").slice(0, 20))}</IPAddress><EmailAddress>${esc((o.email || "").slice(0, 64))}</EmailAddress></Customer>`
    + `<Order><OrderID>${esc(o.orderId)}</OrderID><GroupID></GroupID></Order>`
    + `<Transaction><Type>${o.type}</Type>${extra}<Amount>${o.amount}</Amount><CurrencyCode>949</CurrencyCode>${orig}`
    + `<CardholderPresentCode>0</CardholderPresentCode><MotoInd>N</MotoInd></Transaction></GVPSRequest>`;
  let text = "";
  try {
    const r = await fetch(c.apiUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "data=" + encodeURIComponent(xml),
      signal: AbortSignal.timeout(20000),
    });
    text = await r.text();
  } catch (e: any) {
    return { ok: false, code: "", reasonCode: "", message: `Garanti'ye bağlanılamadı (${e?.message || e})`, retref: "", xml: "" };
  }
  const resp = tag(tag(text, "Transaction"), "Response") || tag(text, "Response");
  const code = tag(resp, "Code");
  const message = tag(resp, "ErrorMsg") || tag(resp, "SysErrMsg") || tag(resp, "ErrorMessage") || tag(resp, "Message") || "yanıt okunamadı";
  return { ok: code === "00", code, reasonCode: tag(resp, "ReasonCode"), message, retref: tag(tag(text, "Transaction"), "RetrefNum"), xml: text };
}

export type GarantiInquiry =
  | { reachable: false; error: string }
  | { reachable: true; approved: boolean; status: string; code: string; authAmountKurus: number; retref: string; authCode: string };

/**
 * Sorgu cevabına göre para KESİN çekildi mi: onaylı + provizyon no + tutar birebir. GarantiPay'de müşteri henüz onaylamadan da
 * bankada "GarantiPay İstek — Başarılı" kaydı oluşur; provizyon no'su olmayan / tutarı tutmayan cevap ödeme sayılmaz.
 */
export function inquiryCaptured(inq: GarantiInquiry, amount: number): boolean {
  return inq.reachable && inq.approved && inq.authCode !== "" && String(inq.authAmountKurus) === toKurus(amount);
}

/** Sipariş sorgusu: banka bu siparişi gerçekten onayladı mı, hangi tutarla (dönüşün doğrulaması) */
export async function garantiInquiry(c: GarantiConfig, orderId: string, amount: number, ip: string): Promise<GarantiInquiry> {
  const r = await gvps(c, { type: "orderinq", user: "PROVAUT", password: c.authPassword, orderId, amount: toKurus(amount), ip });
  // "İşlem bulunamadı" (kullanıcı 2026-12-16, YH39926): bankada bu siparişe ait işlem YOK — Garanti isteği ödeme sayfasını
  // açmadan geri çevirmiş, para çekilmemiş. Bu kesin cevaptır ("sorgu yapılamadı" değil) → dönüş "başarısız" işlenir.
  if (!r.ok && r.code === "92" && /bulunamad/i.test(r.message))
    return { reachable: true, approved: false, status: "NOT_FOUND", code: r.code, authAmountKurus: 0, retref: "", authCode: "" };
  if (!r.ok) return { reachable: false, error: `${r.code || "?"} ${r.message}`.trim() };
  const inq = tag(r.xml, "OrderInqResult");
  if (!inq) return { reachable: false, error: "sorgu sonucu boş" };
  const status = tag(inq, "Status");
  const code = tag(inq, "Code");
  return {
    reachable: true,
    // Panelden iptal / iade edilmiş işlem onaylı sayılmaz (durum adı belgede sayılmadığından kelimeyle)
    approved: (code === "00" || /^APPROVED$/i.test(status)) && !/void|cancel|refund|declin|iptal|iade|red/i.test(status),
    status, code,
    authAmountKurus: Number(tag(inq, "AuthAmount") || 0),
    retref: tag(inq, "RetrefNum"),
    authCode: tag(inq, "AuthCode"),
  };
}

/**
 * Para iadesi. Siparişin tamamı ve önce hiç iade yapılmadıysa önce İPTAL (void — aynı gün, gün sonundan önce: karta
 * hiç yansımaz) denenir; olmazsa (gün sonu geçmiş) İADE (refund). Kısmi tutar doğrudan iade.
 */
export async function garantiRefund(o: {
  orderId: string; amount: number; ip: string; fullAndFirst: boolean; retref?: string | null; email?: string;
}): Promise<{ ok: true; kind: "void" | "refund" } | { ok: false; error: string }> {
  const c = garantiConfig();
  if (!c) return { ok: false, error: "Garanti sanal POS ayarları sunucuda tanımlı değil" };
  if (o.fullAndFirst) {
    const v = await gvps(c, { type: "void", user: "PROVRFN", password: c.refundPassword, orderId: o.orderId, amount: toKurus(o.amount), ip: o.ip, email: o.email, originalRetref: o.retref || undefined });
    if (v.ok) return { ok: true, kind: "void" };
    console.error("[garanti-refund] iptal olmadı, iade deneniyor:", JSON.stringify({ code: v.code, reason: v.reasonCode, msg: v.message }));
  }
  const r = await gvps(c, { type: "refund", user: "PROVRFN", password: c.refundPassword, orderId: o.orderId, amount: toKurus(o.amount), ip: o.ip, email: o.email });
  if (r.ok) return { ok: true, kind: "refund" };
  console.error("[garanti-refund] iade:", JSON.stringify({ code: r.code, reason: r.reasonCode, msg: r.message }));
  return { ok: false, error: `Garanti iadeyi kabul etmedi: ${r.message}${r.reasonCode ? ` (${r.reasonCode})` : ""} — “Ücret iadesi yap” ile yeniden deneyebilir ya da Garanti sanal POS panelinden yapıp “panelden kendim yaptım”ı seçebilirsin.` };
}
