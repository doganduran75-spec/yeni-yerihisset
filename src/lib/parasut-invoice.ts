/* eslint-disable @typescript-eslint/no-explicit-any */
// SİPARİŞ FATURASI — Paraşüt (kullanıcı kararları 2026-10-13):
//   * Şimdilik elle: siparişte "Faturayı kes (Paraşüt)". Adımlar kaldığı yerden devam eder (tekrar basılabilir).
//   * KDV: her kalemin Paraşüt ürün kaydındaki oran (ayakkabı %10, "Kargo" hizmeti %20). Site fiyatları KDV
//     dahil → KDV hariç birim fiyat = fiyat / (1 + oran), fatura kesildiği anda hesaplanır.
//   * Kupon indirimi + YeriHisset Kredisi ürün fiyatından düşer (3.500 − 300 kredi → 3.200 olarak gider);
//     kalemlere tutarlarıyla orantılı dağıtılır, kargoya dokunulmaz. Kargo ücreti varsa ayrı "Kargo" kalemi.
//   * Kanal ayarı (parasut_channel_settings): tahsilat hesabı + "tahsil edildi" (Trendyol → kasa "Trendyol").
//   * Alıcı e-Fatura kullanıcısıysa (VKN gelen kutusu) e-Fatura, değilse e-Arşiv (internet satışı + kargo
//     firması adı / VKN / tarih). İş arka planda → 10 dakikada bir takip (cron) → PDF özel depoya → "Faturalandı".
// İade faturası: refundInvoiceOrder (aşağıda) — siparişte "İade faturasını kes (Paraşüt)".

import { createAdminClient } from "@/lib/supabase-admin";
import { parasutCall, parasutConfig, ParasutError, isParasutUnavailable } from "@/lib/parasut";
import { pushInvoiceToMarketplace } from "@/lib/marketplace-invoice";
import { sendInvoiceEmail } from "@/lib/invoice-mail";
import { isTestOrder } from "@/lib/notifications";
import { autoInvoiceHere } from "@/lib/order-next-step";
import { getCompany } from "@/lib/static-pages";
import { microExportOf, MICRO_EXPORT_VAT_EXEMPTION, FOREIGN_TAX_NUMBER, MICRO_EXPORT_GTIP, MICRO_EXPORT_SHIPPING, MICRO_EXPORT_ORIGIN, deliveryTermFor, microExportNote } from "@/lib/micro-export";

type Sb = ReturnType<typeof createAdminClient>;
const MARKETPLACES = ["trendyol", "hepsiburada", "amazon"];
const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const day = (d: Date | string = new Date()) => new Date(d).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
// Sipariş / ödeme tarihi faturada bugünden ileri olamaz (Paraşüt reddeder) — eski Trendyol kayıtlarında saat +3 kaymıştı
const pastDay = (d: Date | string) => day(new Date(Math.min(new Date(d).getTime(), Date.now())));
const norm = (s: unknown) => String(s ?? "").toLocaleLowerCase("tr").replace(/[^a-z0-9çğıöşü]/g, "");
const parse = (v: any) => { try { return typeof v === "string" ? JSON.parse(v) : v || {}; } catch { return {}; } };

const ORDER_COLS = `id, order_number, external_order_number, channel, status, shipment_status, created_at, payment_method, payment_status, invoice_status,
  parasut_refund_id, parasut_refund_paid,
  total_amount, shipping_cost, coupon_discount, credit_used, extra_fee, import_source, billing_address, shipping_address, customer_name, customer_email, customer_phone,
  cargo_provider, kargonomi_provider, shipping_method, parasut_invoice_id, parasut_status, parasut_job_id, parasut_e_doc_id, parasut_e_doc_type,
  parasut_paid, parasut_diff_ok, refunded_amount, mx_micro:external_raw->micro, mx_country:external_raw->>orderCountryCode, mx_hs:external_raw->>hsCode,
  profiles(email, first_name, last_name, phone),
  order_items(id, quantity, returned_qty, unit_price, exchange_of, product_id, variant_id, variant_name, title, sku, barcode, products(title, parasut_product_id), product_variants(parasut_product_id))`;

async function loadOrder(sb: Sb, id: string) {
  const { data, error } = await (sb as any).from("orders").select(ORDER_COLS).eq("id", id).maybeSingle();
  if (error || !data) throw new ParasutError(404, "Sipariş bulunamadı.");
  return data;
}
const save = (sb: Sb, id: string, f: Record<string, unknown>) => (sb as any).from("orders").update(f).eq("id", id);

type Line = { productId: string; vat: number; qty: number; gross: number; title: string; sku?: string };

/** Faturadan önce her şeyi denetle (Paraşüt'e bir şey yazmadan): eşleşme, KDV, tutar, kargo firması, hesap */
async function prepare(sb: Sb, o: any) {
  const s = sb as any;
  const channel = o.channel || "site";
  const errs: string[] = [];
  if (o.status === "cancelled") errs.push("İptal edilmiş sipariş faturalanmaz.");
  if (!["paid", "partial_refund"].includes(o.payment_status)) errs.push("Ödemesi alınmamış sipariş faturalanmaz.");
  if (o.invoice_status && o.invoice_status !== "pending") errs.push(`Fatura durumu “${o.invoice_status}” — zaten faturalanmış.`);

  const items = (o.order_items as any[]) || [];
  const pids = [...new Set(items.map((i) => i.product_variants?.parasut_product_id || i.products?.parasut_product_id).filter(Boolean))];
  const { data: pps } = pids.length ? await s.from("parasut_products").select("parasut_id, vat_rate").in("parasut_id", pids) : { data: [] };
  const vat = new Map(((pps as any[]) || []).map((p) => [p.parasut_id, p.vat_rate == null ? null : Number(p.vat_rate)]));

  // Mikro ihracat (Trendyol yurtdışı): tüm kalemler %0 KDV, e-Arşiv 301 istisna (kullanıcı 2026-11-26)
  const abroad = MARKETPLACES.includes(channel) ? microExportOf({ micro: o.mx_micro, orderCountryCode: o.mx_country, hsCode: o.mx_hs }) : null;
  const lines: Line[] = [];
  for (const i of items) {
    // Geri gelen adet faturalanmaz (değişimde tutulmayan numara / kısmi iade — fatura karar netleşince kesilir)
    const qty = Number(i.quantity) - Number(i.returned_qty || 0);
    if (qty <= 0) continue;
    const title = `${i.products?.title ?? i.title ?? "Ürün"}${i.variant_name ? ` — ${i.variant_name}` : ""}`;
    // Pazaryeri satırı sitedeki ürüne hiç bağlanmamışsa (gelirken eşleşmedi) sorun Paraşüt'te değil, satırda
    if (!i.variant_id && !i.product_id) { errs.push(`Satır sitedeki ürüne bağlı değil: ${title} — siparişte o satırın SKU kutusuna sitedeki SKU'yu (ya da barkodu) gir, sonra yeniden dene.`); continue; }
    const pid = i.product_variants?.parasut_product_id || i.products?.parasut_product_id;
    if (!pid) { errs.push(`Paraşüt ürünüyle eşleşmemiş: ${title} (Paraşüt ürün eşleştirme sayfası)`); continue; }
    const v = vat.get(pid);
    if (v == null) { errs.push(`Paraşüt'te KDV oranı yok: ${title} — ürünleri yeniden çek`); continue; }
    lines.push({ productId: pid, vat: abroad ? 0 : v, qty, gross: r2(Number(i.unit_price) * qty), title, sku: i.sku || undefined });
  }

  // Kupon + kredi (yalnız site) → ürün kalemlerine orantılı; kuruş farkı en büyük kaleme.
  // Eski siteden (WooCommerce) aktarılan siparişte satır fiyatı ZATEN kupon düşülmüş gelir → ikinci kez düşülmez
  // (2026-10-31: "Kalemler 2799.2 TL sipariş tutarıyla 3149.1 TL tutmuyor").
  // Kendi web sitemiz (YeriHisset + eski siteden aktarılan attipas.com.tr): kargo ücreti ve WooCommerce ek ücreti / indirimi
  // (fee_lines → extra_fee, ör. havale indirimi eksi tutar) faturaya girer; pazaryerinde kargo bizim faturamızda değil.
  // (2026-11-09 Attipas siparişi: "Kalemler 1099 TL sipariş tutarıyla 1142.5 TL tutmuyor" — kargo kalemi eklenmiyordu.)
  const ownWeb = !MARKETPLACES.includes(channel);
  const fee = ownWeb && o.import_source ? r2(Number(o.extra_fee || 0)) : 0;
  const disc = r2((channel === "site" && !o.import_source ? Number(o.coupon_discount || 0) + Number(o.credit_used || 0) : 0) - fee);
  const base = lines.reduce((a, l) => a + l.gross, 0);
  if (disc !== 0 && base > 0) {
    let left = disc;
    const order = [...lines].sort((a, b) => b.gross - a.gross);
    for (const l of order.slice(1)) { const d = r2((disc * l.gross) / base); l.gross = r2(l.gross - d); left = r2(left - d); }
    order[0].gross = r2(order[0].gross - left);
    if (lines.some((l) => l.gross < 0)) errs.push("İndirim ürün tutarından büyük.");
  }

  // Kargo ücreti → ayrı kalem (Paraşüt "Kargo" hizmeti; KDV oranı onun kaydından, genelde %20)
  const ship = ownWeb ? r2(Number(o.shipping_cost || 0)) : 0;
  if (ship > 0) {
    const { data: st } = await s.from("settings").select("parasut_shipping_product_id").order("id").limit(1).maybeSingle();
    const sp = String(st?.parasut_shipping_product_id || "");
    const { data: spp } = sp ? await s.from("parasut_products").select("vat_rate").eq("parasut_id", sp).maybeSingle() : { data: null };
    if (!sp) errs.push("Siparişte kargo ücreti var: Paraşüt'te “Kargo” hizmetini Ayarlar › Paraşüt'te seç.");
    else if (spp?.vat_rate == null) errs.push("“Kargo” hizmetinin KDV oranı Paraşüt'te yok — ürünleri yeniden çek.");
    else lines.push({ productId: sp, vat: Number(spp.vat_rate), qty: 1, gross: ship, title: "Kargo" });
  }

  const total = r2(lines.reduce((a, l) => a + l.gross, 0));
  const expected = r2(Number(o.total_amount) - Number(o.refunded_amount || 0));
  if (lines.length && Math.abs(total - expected) > 0.01)
    errs.push(`Kalemler (${total} TL) sipariş tutarıyla (${expected} TL${Number(o.refunded_amount || 0) > 0 ? ", iade düşülmüş" : ""}) tutmuyor.`);

  // Alıcı
  const bill = { ...parse(o.shipping_address), ...parse(o.billing_address) };
  const p = o.profiles || {};
  // Vergi kimliği: VKN (10, şirket) ya da TCKN (11, şahıs şirketi / kimlik numarasını veren kişi). Fatura adresinde yoksa
  // pazaryerinin gönderdiği TC kimlik (Hepsiburada identity_no); o da yoksa e-Arşiv'de 11111111111.
  const rawTax = String(bill.tax_number || "").replace(/\D/g, "");
  const rawId = String(bill.identity_no || "").replace(/\D/g, "");
  const taxNo = abroad ? "" : rawTax.length === 10 || rawTax.length === 11 ? rawTax : rawId.length === 11 && rawId !== "11111111111" ? rawId : "";
  const corporate = taxNo.length === 10;
  // Şahıs şirketi (TCKN + vergi dairesi / ünvan): fatura ünvanla kesilir; e-fatura mükellefiyse e-fatura gider
  const business = corporate || (taxNo.length === 11 && !!(bill.is_corporate || bill.company_name || bill.tax_office));
  const name = String((business ? bill.company_name || bill.company : null) || bill.name || o.customer_name || [p.first_name, p.last_name].filter(Boolean).join(" ")).trim();
  if (!name) errs.push("Alıcı adı yok (fatura adresi).");
  if (!bill.city || !bill.address) errs.push("Fatura adresinde il / açık adres eksik.");

  // Kanal ayarı + kargo firması (e-Arşiv internet satışı)
  const { data: ch } = await s.from("parasut_channel_settings").select("*").eq("channel", channel).maybeSingle();
  if (!ch) errs.push(`“${channel}” kanalı için Paraşüt ayarı yok.`);
  else if (ch.mark_paid && !ch.account_id) errs.push(`“${channel}” kanalının tahsilat hesabı seçilmemiş (Ayarlar › Paraşüt).`);
  const carrierName = o.kargonomi_provider || o.cargo_provider || null;
  let carrier: { name: string; vkn: string } | null = null;
  // Kargo firması HER ZAMAN okunur (2026-12-12, YH38953): eskiden VKN'li alıcıda hiç okunmuyordu ("şirket = e-Fatura"
  // varsayımı) — e-Fatura mükellefi olmayan şirket e-Arşiv'e düşünce "Kargo firması / VKN eksik" hatası veriyordu.
  // Şirkette eksik kargo bilgisi faturayı baştan durdurmaz (e-Fatura giderse gerekmez); e-Arşiv adımında sorulur.
  let carrierErr: string | null = null;
  {
    const { data: cs } = await s.from("cargo_carriers").select("name, vkn");
    const want = norm(carrierName);
    const c = ((cs as any[]) || []).find((x) => want && (want.startsWith(norm(x.name).slice(0, 4)) || norm(x.name).startsWith(want.slice(0, 4))));
    // Elden teslim (kullanıcı 2026-12-18, YH40069: "kargo firması olarak elden teslim tanımlı değil … vkn giremiyorum"):
    // kargo yok — malı satıcı kendisi teslim ettiği için e-Arşiv gönderim bilgisinde taşıyıcı SATICININ KENDİSİ
    // (Ayarlar › Sayfalar › Şirket künyesi: unvan + vergi no). Kargo firmaları listesine eklemek gerekmez.
    if (norm(carrierName).startsWith("elden")) {
      const co = await getCompany().catch(() => null);
      const vkn = String(co?.taxNumber || "").replace(/\D/g, "");
      if (co?.title && /^\d{10,11}$/.test(vkn)) carrier = { name: co.title, vkn };
      else carrierErr = "Elden teslim: şirket unvanı / vergi numarası eksik (Ayarlar › Sayfalar › Şirket künyesi).";
    }
    else if (!carrierName) carrierErr = "Kargo firması belli değil — e-Arşiv için gerekli (önce kargoya ver).";
    else if (!c?.vkn) carrierErr = `“${carrierName}” kargo firmasının VKN'si girilmemiş (Ayarlar › Paraşüt › Kargo firmaları).`;
    else carrier = { name: c.name, vkn: c.vkn };
    if (carrierErr && !corporate) errs.push(carrierErr);
  }

  return { errs, abroad, lines, total, bill, taxNo, corporate, business, name, email: o.customer_email || p.email || null, phone: bill.phone || o.customer_phone || p.phone || null, ch, carrier, carrierErr, channel };
}

async function findOrCreateContact(sb: Sb, x: Awaited<ReturnType<typeof prepare>>) {
  const filter = x.taxNo ? `filter[tax_number]=${encodeURIComponent(x.taxNo)}` : x.email ? `filter[email]=${encodeURIComponent(x.email)}` : null;
  if (filter) {
    const j = await parasutCall(sb, "GET", `/contacts?${filter}&page[size]=5`);
    const hit = ((j?.data as any[]) || []).find((c) => !c.attributes?.archived);
    if (hit) return String(hit.id);
  }
  const j = await parasutCall(sb, "POST", "/contacts", { data: { type: "contacts", attributes: {
    name: x.name, contact_type: x.corporate ? "company" : "person", account_type: "customer",
    ...(x.email ? { email: x.email } : {}), ...(x.taxNo ? { tax_number: x.taxNo } : {}), ...(x.bill.tax_office ? { tax_office: x.bill.tax_office } : {}),
    city: x.bill.city, district: x.bill.district || undefined, address: x.bill.address, ...(x.phone ? { phone: String(x.phone) } : {}),
    ...(x.abroad ? { is_abroad: true, country: x.abroad.country } : {}),
  } } });
  return String(j?.data?.id);
}

/** Faturayı kes / kaldığı yerden devam et */
/** Paraşüt bakımda / ulaşılamıyorken kesilemeyen fatura bu kadar saat kendiliğinden yeniden denenir (pollParasut, 10 dk'da bir);
 *  süre dolunca "error" olur → sipariş yöneticinin işine düşer (kullanıcı 2026-11-25). */
export const PARASUT_RETRY_HOURS = 12;
/** Fatura Paraşüt kesintisi yüzünden kesilemedi; sipariş "retry" durumunda, sistem kendiliğinden yeniden deneyecek */
export class ParasutRetry extends ParasutError {
  constructor(message: string) { super(503, message); }
}

export async function invoiceOrder(sb: Sb, orderId: string, opts: { acceptDiff?: boolean; carrier?: string } = {}) {
  try {
    const r = await invoiceOrderSteps(sb, orderId, opts);
    await (sb as any).from("orders").update({ parasut_retry_since: null }).eq("id", orderId).not("parasut_retry_since", "is", null);
    return r;
  } catch (e: any) {
    if (!isParasutUnavailable(e)) throw e;
    // Paraşüt bakımda / ulaşılamıyor: istek işlenmedi → "retry" (yöneticiden iş yok), süre dolunca "error"
    const { data: cur } = await (sb as any).from("orders").select("parasut_retry_since").eq("id", orderId).maybeSingle();
    const since = cur?.parasut_retry_since || new Date().toISOString();
    const expired = Date.now() - new Date(since).getTime() > PARASUT_RETRY_HOURS * 3600_000;
    const why = String(e?.message || e).slice(0, 160);
    const msg = expired
      ? `Paraşüt ${PARASUT_RETRY_HOURS} saattir yanıt vermiyor (bakım / kesinti) — Paraşüt açılınca “yeniden dene”. Son yanıt: ${why}`
      : `Paraşüt şu an bakımda / ulaşılamıyor — fatura 10 dakikada bir kendiliğinden yeniden denenecek, senden iş yok. (${why})`;
    await save(sb, orderId, { parasut_status: expired ? "error" : "retry", parasut_error: msg, parasut_retry_since: expired ? null : since });
    throw expired ? new ParasutError(503, msg) : new ParasutRetry(msg);
  }
}

async function invoiceOrderSteps(sb: Sb, orderId: string, opts: { acceptDiff?: boolean; carrier?: string }) {
  const c = await parasutConfig(sb);
  if (!c.enabled) throw new ParasutError(400, "Paraşüt kapalı (Ayarlar › Entegrasyonlar).");
  let o = await loadOrder(sb, orderId);
  // Pazaryerinden ürünsüz gelmiş satır (geldiği anda kod sitede yoktu, sonradan girildi): faturadan önce SKU / barkodla
  // sitedeki numaraya bağla (büyük / küçük harf yok sayılır). Stoğa DOKUNMAZ — not düşer.
  if (!o.parasut_invoice_id) {
    let linked = 0;
    for (const it of (o.order_items as any[]) || []) {
      if (it.variant_id || it.product_id) continue;
      const code = String(it.sku || it.barcode || "").trim().replace(/[%_,()]/g, "");
      if (!code) continue;
      const { data: v } = await (sb as any).from("product_variants").select("id, product_id")
        .or(`sku.ilike.${code},barcode.ilike.${code}`).limit(1).maybeSingle();
      if (!v) continue;
      await (sb as any).from("order_items").update({ variant_id: v.id, product_id: v.product_id }).eq("id", it.id).is("variant_id", null);
      await (sb as any).from("order_events").insert({ order_id: orderId, type: "note", note: `Satır "${code}" koduyla sitedeki ürüne bağlandı (fatura için; stok değişmedi)` });
      linked++;
    }
    if (linked) o = await loadOrder(sb, orderId);
  }
  if (o.parasut_status === "done") return { status: "done" };
  // Entegrasyon dışı gönderim: siparişte kargo firması yoksa panelde seçilen firma (Kargo firmaları listesinden) kaydedilir
  if (opts.carrier && !o.kargonomi_provider && !o.cargo_provider) {
    const { data: known } = await (sb as any).from("cargo_carriers").select("name").eq("name", opts.carrier).maybeSingle();
    if (!known) throw new ParasutError(400, `“${opts.carrier}” Kargo firmaları listesinde yok.`);
    await save(sb, orderId, { cargo_provider: known.name });
    o = { ...o, cargo_provider: known.name };
  }
  if (opts.acceptDiff) { await save(sb, orderId, { parasut_diff_ok: true }); o = { ...o, parasut_diff_ok: true }; }
  // Hatalı fatura Paraşüt'te silindiyse (işletme kuralı: e-belge oluşmadan hata → Paraşüt'te sil, "yeniden dene")
  // kaldığı yerden devam edilemez → kayıt sıfırlanır, fatura güncel bilgilerle BAŞTAN kesilir.
  if (o.parasut_invoice_id && !o.parasut_e_doc_id) {
    try { await parasutCall(sb, "GET", `/sales_invoices/${o.parasut_invoice_id}`); }
    catch (e: any) {
      // Bakım sayfası da 404 dönebiliyor (2026-11-25) → o durumda fatura SİLİNMİŞ sayılmaz (baştan kesilirse çift fatura)
      if (!(e instanceof ParasutError && e.status === 404 && !isParasutUnavailable(e))) throw e;
      const reset = { parasut_invoice_id: null, parasut_status: null, parasut_job_id: null, parasut_paid: false, parasut_error: null };
      await save(sb, orderId, reset);
      await (sb as any).from("order_events").insert({ order_id: orderId, type: "note", note: `Paraşüt faturası (${o.parasut_invoice_id}) Paraşüt'te silinmiş — baştan kesiliyor` });
      o = { ...o, ...reset };
    }
  }
  const x = await prepare(sb, o);
  // Fatura açılmadıysa önce her şey tutmalı; açıldıysa (devam) yalnız tahsilat / e-belge adımları
  if (!o.parasut_invoice_id && x.errs.length) throw new ParasutError(422, x.errs.join("\n"));

  const fail = async (msg: string) => { await save(sb, orderId, { parasut_status: "error", parasut_error: msg }); throw new ParasutError(422, msg); };
  try {
    // 1) Satış faturası
    if (!o.parasut_invoice_id) {
      await save(sb, orderId, { parasut_status: "creating", parasut_error: null });
      if (x.abroad) await ensureGtip(sb, orderId, x.lines.map((l) => l.productId));
      const contactId = await findOrCreateContact(sb, x);
      const no = o.channel === "site" || !o.channel ? (o.order_number ? `YH${o.order_number}` : o.id.slice(0, 8)) : String(o.external_order_number || o.order_number || o.id.slice(0, 8));
      const j = await parasutCall(sb, "POST", "/sales_invoices", { data: { type: "sales_invoices", attributes: {
        item_type: "invoice", description: no, // fatura adı yalnız sipariş numarası (ör. YH24127)
        issue_date: day(), due_date: day(), currency: "TRL", shipment_included: c.shipmentIncluded,
        billing_address: x.bill.address, billing_phone: x.phone ? String(x.phone) : undefined, city: x.bill.city, district: x.bill.district || undefined,
        tax_number: x.abroad ? FOREIGN_TAX_NUMBER : x.taxNo || "11111111111", ...(x.bill.tax_office ? { tax_office: x.bill.tax_office } : {}),
        ...(x.abroad ? { is_abroad: true, country: x.abroad.country, invoice_note: microExportNote(x.abroad, x.lines.map((l) => ({ title: l.title, sku: l.sku, qty: l.qty }))) } : {}),
        order_no: no, order_date: pastDay(o.created_at),
      }, relationships: {
        contact: { data: { id: contactId, type: "contacts" } },
        // Kanalın fatura kategorisi (Ayarlar › Paraşüt › Satış kanalına göre); seçilmemişse kategorisiz
        ...(x.ch?.category_id ? { category: { data: { id: String(x.ch.category_id), type: "item_categories" } } } : {}),
        details: { data: x.lines.map((l) => ({ type: "sales_invoice_details", attributes: {
          quantity: l.qty, vat_rate: l.vat, unit_price: r4(l.gross / l.qty / (1 + l.vat / 100)),
          // Mikro ihracat: Türkçe tanım + ürün kodu + menşei (Trendyol listesi), gönderim şekli + ülkeye göre teslim şartı
          description: x.abroad ? `${l.title}${l.sku ? ` · Ürün kodu ${l.sku}` : ""} · Menşei: ${MICRO_EXPORT_ORIGIN}` : l.title,
          ...(x.abroad ? { shipping_method: MICRO_EXPORT_SHIPPING, delivery_method: deliveryTermFor(x.abroad.countryCode) } : {}),
        }, relationships: { product: { data: { id: l.productId, type: "products" } } } })) },
      } } });
      const inv = j?.data;
      o.parasut_invoice_id = String(inv?.id);
      const net = Number(inv?.attributes?.net_total);
      await save(sb, orderId, { parasut_invoice_id: o.parasut_invoice_id, parasut_status: "created" });
      // Paraşüt toplamı sipariş tutarından 10 kuruştan fazla saparsa durup sor (yuvarlama dışı bir sorun olabilir)
      if (Number.isFinite(net) && Math.abs(net - x.total) > 0.1 && !o.parasut_diff_ok)
        await fail(`Paraşüt fatura toplamı ${net} TL, sipariş ${x.total} TL — Paraşüt'te faturayı kontrol et, doğruysa “Tutarı onayla ve devam et”.`);
    }

    // 2) Tahsilat (kanal ayarı)
    if (x.ch?.mark_paid && x.ch.account_id && !o.parasut_paid) {
      const pdate = o.payment_method === "bank_transfer" ? day() : pastDay(o.created_at);
      // Tutar = faturanın Paraşüt'teki KALAN tutarı (KDV hariç birim fiyattan hesaplanan toplam kuruş farkıyla
      // sipariş tutarından küçük olabilir → "amount can not be bigger than remaining"; daha önce tahsil edildiyse 0)
      const cur = await parasutCall(sb, "GET", `/sales_invoices/${o.parasut_invoice_id}`);
      const rem = Number(cur?.data?.attributes?.remaining);
      const amount = Number.isFinite(rem) ? r2(Math.min(rem, x.total)) : x.total;
      if (amount > 0) {
        await parasutCall(sb, "POST", `/sales_invoices/${o.parasut_invoice_id}/payments`, { data: { type: "payments", attributes: {
          account_id: Number(x.ch.account_id), date: pdate, amount,
        } } });
      }
      await save(sb, orderId, { parasut_paid: true });
    }

    // 3) e-Fatura (alıcı e-Fatura kullanıcısı) / e-Arşiv
    if (!o.parasut_job_id && !o.parasut_e_doc_id) {
      let inbox: string | null = null;
      if (x.business) { // şirket (VKN) ya da şahıs şirketi (TCKN) — e-fatura mükellefi mi?
        const j = await parasutCall(sb, "GET", `/e_invoice_inboxes?filter[vkn]=${x.taxNo}`);
        inbox = ((j?.data as any[]) || [])[0]?.attributes?.e_invoice_address ?? null;
      }
      let job: any;
      if (inbox) {
        job = await parasutCall(sb, "POST", "/e_invoices", { data: { type: "e_invoices", attributes: { scenario: "basic", to: inbox },
          relationships: { invoice: { data: { id: o.parasut_invoice_id, type: "sales_invoices" } } } } });
      } else {
        if (!x.carrier) await fail(`${x.business ? "Alıcı e-Fatura kullanıcısı değil, e-Arşiv kesilecek: " : ""}${x.carrierErr || "Kargo firması / VKN eksik (e-Arşiv)."}`);
        const card = o.payment_method !== "bank_transfer";
        job = await parasutCall(sb, "POST", "/e_archives", { data: { type: "e_archives", attributes: {
          // Mikro ihracat: %0 KDV'nin istisna sebebi 301 (11/1-a mal ihracatı) — Trendyol bu kodla e-Arşiv ister
          ...(x.abroad ? { vat_exemption_reason_code: MICRO_EXPORT_VAT_EXEMPTION } : {}),
          internet_sale: {
            url: x.ch?.internet_url || "https://yerihisset.com",
            payment_type: x.ch?.payment_type || (card ? "KREDIKARTI/BANKAKARTI" : "EFT/HAVALE"),
            // Kanalda ödeme tipi sabit değilse (site / attipas: ödeme yönteminden) havalede platform "Banka" — kanalın "iyzico"su değil
            payment_platform: x.ch?.payment_type ? x.ch?.payment_platform || "Banka" : card ? (o.payment_method === "garanti" ? "Garanti BBVA" : x.ch?.payment_platform || "iyzico") : "Banka",
            payment_date: o.payment_method === "bank_transfer" ? day() : pastDay(o.created_at),
          },
          shipment: { title: x.carrier!.name, vkn: x.carrier!.vkn, date: day() },
        }, relationships: { sales_invoice: { data: { id: o.parasut_invoice_id, type: "sales_invoices" } } } } });
      }
      await save(sb, orderId, { parasut_job_id: String(job?.data?.id ?? ""), parasut_e_doc_type: inbox ? "e_invoice" : "e_archive", parasut_status: "job_pending", parasut_error: null });
    }
  } catch (e: any) {
    if (e instanceof ParasutError && e.status === 422) throw e;
    if (!isParasutUnavailable(e)) await save(sb, orderId, { parasut_status: "error", parasut_error: e?.message || String(e) }); // kesintide: invoiceOrder "retry" yazar
    throw e;
  }
  return checkInvoice(sb, orderId);
}

/** Mikro ihracat: Paraşüt ürün kaydında GTİP boşsa yaz (faturada GTİP sütunu ürün kaydından gelir). Hata faturayı durdurmaz. */
async function ensureGtip(sb: Sb, orderId: string, productIds: string[]) {
  const done: string[] = [];
  for (const id of [...new Set(productIds)]) {
    try {
      const j = await parasutCall(sb, "GET", `/products/${id}`);
      const a = j?.data?.attributes || {};
      if (a.gtip) continue;
      await parasutCall(sb, "PUT", `/products/${id}`, { data: { id: String(id), type: "products", attributes: { name: a.name, gtip: MICRO_EXPORT_GTIP } } });
      done.push(String(a.name || id));
    } catch (e: any) {
      if (isParasutUnavailable(e)) throw e;
      await (sb as any).from("order_events").insert({ order_id: orderId, type: "note", note: `Paraşüt ürününe GTİP yazılamadı (${id}): ${String(e?.message || e).slice(0, 160)}` });
    }
  }
  if (done.length) await (sb as any).from("order_events").insert({ order_id: orderId, type: "note", note: `Paraşüt ürününe GTİP ${MICRO_EXPORT_GTIP} yazıldı: ${done.join(", ")}` });
}

/** FATURAYI YENİDEN KES (kullanıcı 2026-11-26, mikro ihracat ilk faturası eksik bilgiyle kesildi): yönetici Paraşüt'te
 *  e-belgeyi iptal edip faturayı siler (ya da iptal eder), pazaryerinde eski faturayı siler → burada kayıt sıfırlanır,
 *  fatura güncel kurallarla baştan kesilir ve pazaryerine yeniden yüklenir. Paraşüt'te fatura hâlâ geçerliyse REDDEDİLİR
 *  (çift fatura olmasın). */
export async function redoInvoiceOrder(sb: Sb, orderId: string) {
  const o = await loadOrder(sb, orderId);
  if (!o.parasut_invoice_id) throw new ParasutError(409, "Bu siparişin sistemden kesilmiş Paraşüt faturası yok.");
  let gone = false;
  try {
    const j = await parasutCall(sb, "GET", `/sales_invoices/${o.parasut_invoice_id}`);
    const a = j?.data?.attributes || {};
    gone = a.item_type === "cancelled" || a.archived === true;
  } catch (e: any) {
    if (!(e instanceof ParasutError && e.status === 404 && !isParasutUnavailable(e))) throw e;
    gone = true;
  }
  if (!gone) throw new ParasutError(409, `Paraşüt'te fatura (${o.parasut_invoice_no || o.parasut_invoice_id}) hâlâ geçerli — önce Paraşüt'te e-Arşiv'i iptal et ve faturayı sil, sonra yeniden dene.`);
  await save(sb, orderId, {
    parasut_invoice_id: null, parasut_status: null, parasut_job_id: null, parasut_e_doc_id: null, parasut_e_doc_type: null,
    parasut_invoice_no: null, parasut_pdf_path: null, parasut_paid: false, parasut_diff_ok: false, parasut_error: null,
    parasut_invoiced_at: null, invoice_status: "pending", mp_invoice_sent_at: null, mp_invoice_error: null,
  });
  await (sb as any).from("order_events").insert({ order_id: orderId, type: "note", note: `Fatura ${o.parasut_invoice_no || o.parasut_invoice_id} Paraşüt'te iptal / silinmiş — yeniden kesiliyor` });
  return invoiceOrder(sb, orderId);
}

// ── İADE FATURASI (kullanıcı 2026-11-04) ─────────────────────────────────────────────────────────────────────────
// Paraşüt'te "iade" türünde alış kaydı (purchase_bills, item_type refund) = Paraşüt'teki "İade Faturası" (Trendyol iadesi
// elle böyle girildi: aynı müşteri + kategori, iade gelen kalemler, giriş deposu, ödendi). Kalemler satış faturasından
// kopyalanır (aynı ürün, KDV hariç birim fiyat, KDV oranı, depo) → tutar satıştakiyle birebir. Yalnız iade gelen adet;
// iptal / tamamı geri gelen siparişte (adet işaretlenmemişse) faturanın tamamı (kargo kalemi dahil).
// Asıl faturaya bağlama API belgesinde yok → kayıt bağlantısız (Paraşüt'te "İade edilen faturaya git" çıkmaz).
// Adımlar kaldığı yerden devam eder: iade kaydı → ödeme (kanal hesabı) → sipariş "İade faturası kesildi".
export async function refundInvoiceOrder(sb: Sb, orderId: string) {
  const c = await parasutConfig(sb);
  if (!c.enabled) throw new ParasutError(400, "Paraşüt kapalı (Ayarlar › Entegrasyonlar).");
  const o = await loadOrder(sb, orderId);
  if (o.invoice_status === "return_invoiced") return { status: "done" };
  if (o.invoice_status !== "invoiced") throw new ParasutError(409, "Satış faturası kesilmemiş sipariş — iade faturası gerekmez.");
  if (!o.parasut_invoice_id) throw new ParasutError(409, "Satış faturası bu sistemden (Paraşüt bağlantısıyla) kesilmemiş — iade faturasını Paraşüt'te elle kes, sonra “İade faturası kesildi”.");
  const channel = o.channel || "site";
  const no = channel === "site" ? (o.order_number ? `YH${o.order_number}` : o.id.slice(0, 8)) : String(o.external_order_number || o.order_number || o.id.slice(0, 8));
  const { data: ch } = await (sb as any).from("parasut_channel_settings").select("*").eq("channel", channel).maybeSingle();

  let refundId: string | null = o.parasut_refund_id || null;
  let paid = !!o.parasut_refund_paid;
  // Paraşüt'te elle silindiyse baştan
  if (refundId) {
    try { await parasutCall(sb, "GET", `/purchase_bills/${refundId}`); }
    catch (e: any) {
      if (!(e instanceof ParasutError && e.status === 404)) throw e;
      refundId = null; paid = false;
      await save(sb, orderId, { parasut_refund_id: null, parasut_refund_paid: false });
    }
  }

  if (!refundId) {
    // Paraşüt ilişkinin kimliğini (relationships.x.data) yalnız include'da istenince döndürür — müşteri + kategori de istenir
    // (YH Trendyol 11763872499: yalnız details istenince "müşteri yok" hatası).
    const inv = await parasutCall(sb, "GET", `/sales_invoices/${o.parasut_invoice_id}?include=contact,category,details,details.product,details.warehouse`);
    const inc = ((inv?.included as any[]) || []);
    const details = inc.filter((x) => x.type === "sales_invoice_details");
    const rel = inv?.data?.relationships || {};
    const contactId = rel.contact?.data?.id || inc.find((x) => x.type === "contacts")?.id;
    const categoryId = rel.category?.data?.id || inc.find((x) => x.type === "item_categories")?.id || ch?.category_id;
    if (!contactId || !details.length) throw new ParasutError(422, `Satış faturası Paraşüt'te okunamadı (${!contactId ? "müşteri" : ""}${!contactId && !details.length ? " / " : ""}${!details.length ? "kalem" : ""} yok).`);

    // İade gelen adet (Paraşüt ürünü başına)
    const want = new Map<string, number>();
    const errs: string[] = [];
    // Değişim çifti (asıl + exchange_of ile bağlı alternatif): değişimde ücretsiz giden çift satış faturasına hiç girmedi
    // (fatura değişim bitince, geri gelen düşülerek kesilir) → o çiftin geri gelişi iade faturasında aranmaz (2026-11-14)
    const allItems = (o.order_items as any[]) || [];
    const exPid = new Set<string>();
    for (const i of allItems) {
      if (!(i.exchange_of || allItems.some((x) => x.exchange_of === i.id))) continue;
      const p = i.product_variants?.parasut_product_id || i.products?.parasut_product_id;
      if (p) exPid.add(String(p));
    }
    for (const i of allItems) {
      const q = Number(i.returned_qty || 0);
      if (q <= 0) continue;
      const pid = i.product_variants?.parasut_product_id || i.products?.parasut_product_id;
      if (!pid) { errs.push(`Paraşüt ürünüyle eşleşmemiş: ${i.products?.title ?? i.title ?? "Ürün"}${i.variant_name ? ` — ${i.variant_name}` : ""}`); continue; }
      want.set(String(pid), (want.get(String(pid)) || 0) + q);
    }
    const whole = !want.size && !errs.length && (o.status === "cancelled" || o.shipment_status === "returned" || o.payment_status === "refunded");
    if (!want.size && !whole && !errs.length) errs.push("İade gelen ürün işaretlenmemiş — önce siparişte iadeyi işle.");

    const lines: any[] = [];
    for (const d of details) {
      const pid = String(d.relationships?.product?.data?.id || "");
      const a = d.attributes || {};
      const full = Number(a.quantity) || 0;
      const qty = whole ? full : Math.min(want.get(pid) || 0, full);
      if (qty <= 0) continue;
      if (!whole) want.set(pid, (want.get(pid) || 0) - qty);
      const wh = d.relationships?.warehouse?.data?.id;
      lines.push({ src: String(d.id), type: "purchase_bill_details", attributes: {
        quantity: qty, unit_price: Number(a.unit_price), vat_rate: Number(a.vat_rate), ...(a.description ? { description: a.description } : {}),
        ...(Number(a.discount_value) ? { discount_type: a.discount_type, discount_value: a.discount_type === "amount" ? r2((Number(a.discount_value) * qty) / full) : Number(a.discount_value) } : {}),
      }, relationships: {
        product: { data: { id: pid, type: "products" } },
        ...(wh ? { warehouse: { data: { id: String(wh), type: "warehouses" } } } : {}),
      } });
    }
    for (const [pid, q] of want) if (q > 0 && !exPid.has(pid)) errs.push(`İade gelen ${q} adet (Paraşüt ürün ${pid}) satış faturasında yok.`);
    if (errs.length || !lines.length) throw new ParasutError(422, (errs.length ? errs : ["İade edilecek kalem bulunamadı."]).join("\n"));

    const j = await createRefundBill(sb, { no, contactId: String(contactId), categoryId: categoryId ? String(categoryId) : null, invoiceId: String(o.parasut_invoice_id), lines, orderId });
    refundId = String(j?.data?.id || "");
    if (!refundId) throw new ParasutError(502, "Paraşüt iade kaydının numarası dönmedi — Paraşüt'te kontrol et.");
    await save(sb, orderId, { parasut_refund_id: refundId });
    await (sb as any).from("order_events").insert({ order_id: orderId, type: "note", note: `Paraşüt iade faturası oluşturuldu (${no}, ${lines.length} kalem)` });
  }

  // Ödeme: kanal "tahsil edildi" ise iade tutarı aynı hesaptan ödendi sayılır (Paraşüt'te "Ödendi")
  if (ch?.mark_paid && ch.account_id && !paid) {
    const cur = await parasutCall(sb, "GET", `/purchase_bills/${refundId}`);
    const rem = r2(Number(cur?.data?.attributes?.remaining) || 0);
    if (rem > 0) {
      await parasutCall(sb, "POST", `/purchase_bills/${refundId}/payments`, { data: { type: "payments", attributes: {
        account_id: Number(ch.account_id), date: day(), amount: rem,
      } } });
    }
    await save(sb, orderId, { parasut_refund_paid: true });
  }

  await save(sb, orderId, { invoice_status: "return_invoiced" });
  await (sb as any).from("order_events").insert({ order_id: orderId, type: "note", note: "İade faturası kesildi (Paraşüt)" });
  return { status: "done", refundId };
}

// İade kaydı asıl satış faturasına (ve her kalem asıl kalemine) bağlı olmalı — Paraşüt 422: "İadeye konu olan fatura
// doldurulmalı; Details refund of doldurulmalı; category type_should_match" (2026-11-05). Bu alanlar API belgesinde yok →
// iki olası biçim sırayla denenir (reddedilen istek Paraşüt'te kayıt açmaz): A) refund_of ilişkisi, B) refund_of_id
// alanı. Bağ tamam da yalnız kategori tutmuyorsa kategorisiz denenir (Paraşüt satış faturasınınkini kullanır).
// Hepsi reddedilirse Paraşüt'te elle girilmiş son iade faturasının alan adları siparişe not düşülür (bir sonraki düzeltme için).
async function createRefundBill(sb: Sb, x: { no: string; contactId: string; categoryId: string | null; invoiceId: string; lines: any[]; orderId: string }) {
  const linkErr = (m: string) => /iadeye konu|refund.?of/i.test(m);
  const body = (shape: "rel" | "attr", withCat: boolean) => ({ data: { type: "purchase_bills", attributes: {
    item_type: "refund", description: x.no, invoice_no: x.no, issue_date: day(), due_date: day(), currency: "TRL",
    ...(shape === "attr" ? { refund_of_id: Number(x.invoiceId) } : {}),
  }, relationships: {
    supplier: { data: { id: x.contactId, type: "contacts" } },
    ...(withCat && x.categoryId ? { category: { data: { id: x.categoryId, type: "item_categories" } } } : {}),
    ...(shape === "rel" ? { refund_of: { data: { id: x.invoiceId, type: "sales_invoices" } } } : {}),
    details: { data: x.lines.map(({ src, ...l }) => shape === "rel"
      ? { ...l, relationships: { ...l.relationships, refund_of: { data: { id: src, type: "sales_invoice_details" } } } }
      : { ...l, attributes: { ...l.attributes, refund_of_id: Number(src) } }) },
  } } });
  const tried: string[] = [];
  for (const shape of ["rel", "attr"] as const) {
    for (const withCat of [true, false]) {
      try { return await parasutCall(sb, "POST", "/purchase_bills", body(shape, withCat)); }
      catch (e: any) {
        if (!(e instanceof ParasutError) || ![400, 422].includes(e.status)) throw e;
        tried.push(`${shape}${withCat ? "" : "-kategorisiz"}: ${e.message}`);
        // Bağ kabul edildi, yalnız kategori kaldı → aynı biçimi kategorisiz dene; bağ hâlâ yoksa sonraki biçime geç
        if (linkErr(e.message) || !/category/i.test(e.message)) break;
      }
    }
  }
  let probe = "";
  try {
    const l = await parasutCall(sb, "GET", "/purchase_bills?filter[item_type]=refund&sort=-id&page[size]=1&include=details");
    const b = (l?.data as any[])?.[0];
    if (b) {
      const det = ((l?.included as any[]) || []).find((i) => i.type === "purchase_bill_details");
      const rels = (r: any) => Object.entries(r || {}).map(([k, v]: [string, any]) => `${k}${v?.data ? `→${Array.isArray(v.data) ? "[]" : v.data.type}` : ""}`).join(", ");
      probe = `Paraşüt'teki son iade faturası #${b.id} alanları: ${Object.keys(b.attributes || {}).join(", ")} | ilişkiler: ${rels(b.relationships)}`
        + (det ? ` | kalem alanları: ${Object.keys(det.attributes || {}).join(", ")} | kalem ilişkileri: ${rels(det.relationships)}` : "");
    }
  } catch { /* yalnız tanı */ }
  await (sb as any).from("order_events").insert({ order_id: x.orderId, type: "note", note: ["Paraşüt iade faturası denemeleri reddedildi:", ...tried, ...(probe ? [probe] : [])].join("\n") });
  throw new ParasutError(422, `Paraşüt iade faturasını kabul etmedi (${tried.length} biçim denendi; ayrıntı siparişin notlarında). Son hata: ${tried[tried.length - 1]?.replace(/^[a-z-]+: /, "") || "?"}`);
}

/** YeriHisset siparişinde faturayı kendiliğinden kes: "Paket hazır" anında (2026-11-14, C2 — fatura sevkiyatta).
 *  Eski çağrılar (müşteri "oldu" / "oldu say" / değişim tamam) yedek olarak kalır: fatura paketlemede kesilemediyse
 *  (Paraşüt kapalı / hata) ya da C2'den önce paketlenmiş siparişte o anda keser; kesilmişse hiçbir şey yapmaz. Paraşüt kapalıysa ya da sipariş uygun değilse sessizce geçer; hata siparişe yazılır (parasut_error)
 *  ve sipariş ekranında "Paraşüt — yeniden dene" görünür. Hata fırlatmaz (çağıran beklemek zorunda değil). */
export async function autoInvoiceSiteOrder(sb: Sb, orderId: string, why: string): Promise<{ status: string; error?: string }> {
  try {
    const { data: o } = await (sb as any).from("orders").select("channel, import_source, created_at, status, payment_status, invoice_status, parasut_status, user_id").eq("id", orderId).maybeSingle();
    if (!o || !autoInvoiceHere(o) || o.status === "cancelled") return { status: "skipped" };
    // Regresyon test siparişi (@….test üye): Paraşüt'te GERÇEK fatura kesilmesin
    if (await isTestOrder(sb, o.user_id)) return { status: "test" };
    if ((o.invoice_status || "pending") !== "pending" || o.parasut_status === "done" || !["paid", "partial_refund"].includes(o.payment_status)) return { status: "skipped" };
    const c = await parasutConfig(sb);
    if (!c.enabled) return { status: "off" };
    await (sb as any).from("order_events").insert({ order_id: orderId, type: "note", note: `Fatura otomatik kesiliyor (${why})` });
    const r = await invoiceOrder(sb, orderId);
    return { status: String(r.status || "") };
  } catch (e: any) {
    const msg = String(e?.message || e);
    if (e instanceof ParasutRetry) return { status: "retry", error: msg }; // invoiceOrder "retry" yazdı; cron yeniden dener
    try { await save(sb, orderId, { parasut_status: "error", parasut_error: msg.slice(0, 500) }); } catch { /* yut */ }
    return { status: "error", error: msg };
  }
}

/** Etiket basılınca: tetikleyici (MIG 20261165) siparişi "Kargo hazırlandı" yaptıysa faturayı da kes (ship-flow "Paket hazır"
 *  ile aynı sonuç; kullanıcı 2026-11-15). Kargo hazırlanmadıysa (kod entegrasyonun değil, ödeme yok…) hiçbir şey yapmaz. */
export async function invoiceIfPacked(sb: Sb, orderId: string, why: string): Promise<{ status: string; error?: string }> {
  const { data: o } = await (sb as any).from("orders").select("packed_at").eq("id", orderId).maybeSingle();
  if (!o?.packed_at) return { status: "not_packed" };
  return autoInvoiceSiteOrder(sb, orderId, why);
}

/** e-belge işini ve PDF'i takip et (cron + "Şimdi sorgula") */
export async function checkInvoice(sb: Sb, orderId: string) {
  const o = await loadOrder(sb, orderId);
  if (!o.parasut_invoice_id || o.parasut_status === "done") return { status: o.parasut_status };
  if (o.parasut_status === "job_pending" && o.parasut_job_id) {
    try {
      const j = await parasutCall(sb, "GET", `/trackable_jobs/${o.parasut_job_id}`);
      const st = j?.data?.attributes?.status;
      if (st === "error") {
        const msg = ((j?.data?.attributes?.errors as string[]) || []).join("; ") || "e-belge oluşturulamadı";
        await save(sb, orderId, { parasut_status: "error", parasut_error: `${msg} — e-belge oluşmadı: sebebi düzelt, Paraşüt'te bu taslak faturayı (ve tahsilatını) sil, sonra “yeniden dene” (fatura baştan kesilir)`, parasut_job_id: null });
        return { status: "error", error: msg };
      }
      if (st !== "done") return { status: "job_pending" };
    } catch (e: any) {
      // İş kimliği 15 dk geçerli; süresi dolduysa doğrudan faturaya bak
      if (!(e instanceof ParasutError && e.status === 404)) throw e;
    }
  }
  // e-belge + fatura no
  const inv = await parasutCall(sb, "GET", `/sales_invoices/${o.parasut_invoice_id}?include=active_e_document`);
  const doc = ((inv?.included as any[]) || []).find((d) => d.type === "e_archives" || d.type === "e_invoices");
  if (!doc) return { status: o.parasut_status };
  const type = doc.type === "e_invoices" ? "e_invoice" : "e_archive";
  const invoiceNo = doc.attributes?.invoice_number || inv?.data?.attributes?.invoice_no || null;
  // e-belge oluştu (numara geldi) = fatura RESMÎ → sipariş hemen "Faturalandı" (kullanıcı 2026-10-31: numara geldiği hâlde
  // "Bekleniyor" kalıyordu; PDF gecikirse / inemezse takılıyordu). PDF + pazaryerine yükleme + e-posta arkadan (cron).
  await save(sb, orderId, { parasut_e_doc_id: String(doc.id), parasut_e_doc_type: type, parasut_invoice_no: invoiceNo, parasut_status: "pdf_pending",
    ...(o.invoice_status && o.invoice_status !== "pending" ? {} : { invoice_status: "invoiced", parasut_invoiced_at: new Date().toISOString() }) });

  // PDF (204 = henüz yok; bağlantı 1 saat geçerli → indirip özel depoya)
  const pdf = await parasutCall(sb, "GET", `/${type === "e_invoice" ? "e_invoices" : "e_archives"}/${doc.id}/pdf`);
  const url = pdf?.data?.attributes?.url;
  if (!url) return { status: "pdf_pending", invoiceNo };
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), cache: "no-store" });
  if (!res.ok) return { status: "pdf_pending", invoiceNo };
  const path = `${orderId}.pdf`;
  const up = await (sb as any).storage.from("invoices").upload(path, Buffer.from(await res.arrayBuffer()), { contentType: "application/pdf", upsert: true });
  if (up.error) throw new ParasutError(500, `PDF kaydedilemedi: ${up.error.message}`);
  await save(sb, orderId, { parasut_pdf_path: path, parasut_status: "done", parasut_error: null, parasut_invoiced_at: new Date().toISOString(), invoice_status: "invoiced" });
  // Trendyol / Hepsiburada siparişi: faturayı pazaryerine de yükle (olmazsa hata siparişe yazılır, "Trendyol'a yükle" ile yeniden)
  if (o.channel === "trendyol" || o.channel === "hepsiburada") await pushInvoiceToMarketplace(sb, orderId).catch(() => {});
  // Site siparişi: PDF müşteriye bizden (bir kez). Henüz kargoya verilmediyse ayrı e-posta GİTMEZ — "Kargoya verildi"
  // e-postasının ekinde gider (src/lib/notifications.ts; gece paketlenen siparişe gece e-posta gitmesin, tek e-posta)
  if ((o.channel || "site") === "site" && ["shipped", "delivered", "undelivered", "returned"].includes(o.shipment_status || ""))
    await sendInvoiceEmail(sb, orderId).catch(() => {});
  return { status: "done", invoiceNo };
}

/** Cron (10 dakikada bir): e-belge / PDF bekleyen siparişler + Paraşüt kesintisinde kesilemeyen faturalar ("retry") */
export async function pollParasut(sb: Sb = createAdminClient()) {
  const { data } = await (sb as any).from("orders").select("id")
    .in("parasut_status", ["job_pending", "pdf_pending"]).gte("updated_at", new Date(Date.now() - 3 * 86400_000).toISOString()).limit(20);
  const rows = (data as any[]) || [];
  const errors: string[] = [];
  let done = 0;
  for (const r of rows) {
    try { if ((await checkInvoice(sb, r.id)).status === "done") done++; }
    catch (e: any) { errors.push(e?.message || String(e)); if (e instanceof ParasutError && ([0, 401].includes(e.status) || isParasutUnavailable(e))) break; }
  }
  const retried = await retryUnavailable(sb).catch((e: any) => { errors.push(e?.message || String(e)); return 0; });
  return { checked: rows.length + retried, done, errors };
}

/** Paraşüt kesintisinde kesilemeyen faturaları yeniden dene (sırayla; Paraşüt hâlâ kapalıysa ilkinde durur — yük bindirme).
 *  Sipariş bu arada iptal edildiyse / fatura elle kesildiyse yeniden denenmez, durum temizlenir. */
async function retryUnavailable(sb: Sb) {
  const { data } = await (sb as any).from("orders").select("id, status, invoice_status")
    .eq("parasut_status", "retry").order("parasut_retry_since").limit(10);
  let n = 0;
  for (const o of (data as any[]) || []) {
    if (o.status === "cancelled" || (o.invoice_status || "pending") !== "pending") {
      await save(sb, o.id, { parasut_status: null, parasut_error: null, parasut_retry_since: null });
      continue;
    }
    n++;
    try { await invoiceOrder(sb, o.id); }
    catch (e: any) { if (e instanceof ParasutRetry) break; /* başka hata siparişe "error" olarak yazıldı */ }
  }
  return n;
}

/** Yöneticiye 10 dk geçerli PDF bağlantısı */
export async function invoicePdfUrl(sb: Sb, orderId: string) {
  const { data: o } = await (sb as any).from("orders").select("parasut_pdf_path").eq("id", orderId).maybeSingle();
  if (!o?.parasut_pdf_path) throw new ParasutError(404, "Fatura PDF'i henüz yok.");
  const { data, error } = await (sb as any).storage.from("invoices").createSignedUrl(o.parasut_pdf_path, 600);
  if (error) throw new ParasutError(500, error.message);
  return data.signedUrl as string;
}
