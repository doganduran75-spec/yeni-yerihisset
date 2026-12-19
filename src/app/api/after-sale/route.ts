import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { rateLimited, clientIp, TOO_MANY } from "@/lib/rate-limit";
import { loadAfterSale, verifyAfterSaleToken, verifyAfterSaleAdmin, exchangeOptions, validIban } from "@/lib/after-sale";
import { ibanNameMatches } from "@/lib/name-match";
import { parseShip } from "@/lib/affiliate-commission";
import { sendAdminCaseEmail, sendReturnRequestedEmail, sendExchangeAgreedEmail, sendExchangeTalkEmail, RETURN_METHOD_LABEL } from "@/lib/after-sale-mail";
import { caseReasonLabel, contactPrefLabel, CONTACT_PREF_LABEL } from "@/lib/order-next-step";
import { autoInvoiceSiteOrder } from "@/lib/parasut-invoice";
import { notifyFitOk } from "@/lib/telegram";

/* eslint-disable @typescript-eslint/no-explicit-any */

// SATIŞ SONRASI — müşteri tarafı (/deneme-sonucu). Giriş gerekmez: r = imzalı bağlantı (teslim e-postası).
// Üye Hesabım'dan da gelebilir: ?order=<id> + oturum (kendi siparişi).
//   GET  ?r=…                         → sipariş + açık talep
//   GET  ?r=…&options=1&item=…&dir=up|down|same → değişim önerileri
//   POST { r|order, action: "ok" | "talk" | "exchange" | "return" | "keep" | "none", … }
//   "talk" = müşterinin "Olmadı" notu (2026-12-20); "exchange" (numara seçerek) yalnız yönetici "müşteri adına" bağlantısında
//   y = yönetici "müşteri adına" imzası (src/lib/after-sale.ts afterSaleAdminUrl) → süre sınırı yok
async function resolveOrderId(req: NextRequest, r?: string | null, order?: string | null): Promise<string | null> {
  if (r) return verifyAfterSaleToken(r);
  if (!order) return null;
  const user = await getAuthUserFromRequest(req);
  if (!user) return null;
  const { data } = await (createAdminClient() as any).from("orders").select("id").eq("id", order).eq("user_id", user.id).maybeSingle();
  return data?.id ?? null;
}

export async function GET(req: NextRequest) {
  if (rateLimited("after-sale", clientIp(req), 120, 600000)) return NextResponse.json(TOO_MANY, { status: 429 });
  const sp = new URL(req.url).searchParams;
  const orderId = await resolveOrderId(req, sp.get("r"), sp.get("order"));
  if (!orderId) return NextResponse.json({ error: "Bağlantı geçersiz" }, { status: 400 });
  if (sp.get("options")) {
    const dir = (["up", "down", "same"].includes(sp.get("dir") || "") ? sp.get("dir") : "same") as "up" | "down" | "same";
    const opts = await exchangeOptions(orderId, sp.get("item") || "", dir);
    return opts ? NextResponse.json({ ok: true, ...opts }) : NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
  }
  const view = await loadAfterSale(orderId, verifyAfterSaleAdmin(orderId, sp.get("y")));
  if (!view) {
    // Neden açılmadı (2026-11-09: yönetici "müşteri adına" açınca yalnız "bağlantı geçersiz" görüyordu)
    const { data: o } = await (createAdminClient() as any).from("orders").select("channel, import_source").eq("id", orderId).maybeSingle();
    const why = !o ? "Sipariş bulunamadı."
      : (o.channel || "site") !== "site" ? "Pazaryeri siparişinin değişim / iadesi pazaryerinden yapılır."
      : o.import_source ? "Bu sipariş eski sitede teslim edilmiş; değişim / iade bu sayfadan açılamıyor — siparişte “İade gelecek” ya da elle değişim."
      : "Sipariş bulunamadı.";
    return NextResponse.json({ error: why }, { status: 404 });
  }
  return NextResponse.json({ ok: true, ...view });
}

export async function POST(req: NextRequest) {
  if (rateLimited("after-sale-post", clientIp(req), 30, 600000)) return NextResponse.json(TOO_MANY, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as any;
  const orderId = await resolveOrderId(req, body.r, body.order);
  if (!orderId) return NextResponse.json({ error: "Bağlantı geçersiz" }, { status: 400 });
  const view = await loadAfterSale(orderId, verifyAfterSaleAdmin(orderId, body.y));
  if (!view) return NextResponse.json({ error: "Sipariş bulunamadı" }, { status: 404 });
  const sb = createAdminClient() as any;
  const now = new Date().toISOString();
  const note = String(body.note || "").trim().slice(0, 1000) || null;
  const itemById = new Map(view.items.map((i) => [i.id, i]));
  const label = (id: string) => { const i = itemById.get(id); return i ? `${i.title}${i.size ? ` (${i.size})` : ""}` : "?"; };

  // ── Oldu ──
  if (body.action === "ok") {
    if (!view.canAnswer) return NextResponse.json({ error: "Bu sipariş için cevap verilemiyor" }, { status: 400 });
    await sb.from("orders").update({ fit_status: "ok", fit_answered_at: now }).eq("id", orderId);
    await sb.from("order_events").insert({ order_id: orderId, type: "note", note: "Müşteri: ayakkabı oldu 👍" });
    // Karar net → fatura kendiliğinden (müşteri beklemesin; hata siparişe yazılır)
    void autoInvoiceSiteOrder(sb, orderId, "müşteri “oldu” dedi");
    // Telegram: "👍 Oldu" (yönetici müşteri adına işaretlediyse gönderilmez)
    if (!view.admin) void notifyFitOk(sb, orderId);
    return NextResponse.json({ ok: true, fitStatus: "ok" });
  }

  // ── Olmadı (kullanıcı 2026-12-20: "müşteri iade etmeden ürün alabilmeyi hakkı olarak düşünebilir"): müşteri numara seçmez;
  //    sorunu + nasıl ulaşılacağını yazar → yöneticiye iş (Acil › Değişim — senin adımın), konuşup "Değişim başlat" ──
  if (body.action === "talk") {
    if (!view.canAnswer) return NextResponse.json({ error: "Bu sipariş için talep açılamıyor" }, { status: 400 });
    const itemId = String(body.item || "");
    if (!itemById.has(itemId)) return NextResponse.json({ error: "Olmayan ürünü seç" }, { status: 400 });
    const reason = ["small", "big", "narrow", "discomfort", "other"].includes(body.reason) ? body.reason : null;
    if (!reason) return NextResponse.json({ error: "Nasıl olduğunu seç" }, { status: 400 });
    const pref = CONTACT_PREF_LABEL[body.contact] ? String(body.contact) : null;
    if (!pref) return NextResponse.json({ error: "Sana nasıl ulaşalım?" }, { status: 400 });
    if ((reason === "other" || reason === "discomfort") && (!note || note.length < 3)) return NextResponse.json({ error: "Kısaca ne olduğunu yaz" }, { status: 400 });
    const { error } = await sb.from("order_cases").insert({ order_id: orderId, kind: "exchange", status: "talk", reason, customer_note: note, contact_pref: pref, items: [{ order_item_id: itemId }] });
    if (error) return NextResponse.json({ error: "Talebin zaten alınmış olabilir" }, { status: 409 });
    await sb.from("orders").update({ fit_status: "exchange", fit_answered_at: now }).eq("id", orderId);
    await sb.from("order_events").insert({ order_id: orderId, type: "note", note: `Müşteri: olmadı — ${caseReasonLabel(reason)} · ulaşım: ${contactPrefLabel(pref)}${note ? ` · “${note.slice(0, 200)}”` : ""}` });
    const { data: os } = await sb.from("orders").select("shipping_address").eq("id", orderId).maybeSingle();
    const phone = parseShip(os?.shipping_address)?.phone || "";
    sendAdminCaseEmail(orderId, "Olmadı — müşteriyle konuş", [
      `${escapeLine(label(itemId))}: <b>${escapeLine(caseReasonLabel(reason))}</b>`,
      `Ulaşım: <b>${escapeLine(contactPrefLabel(pref))}</b>${pref !== "email" && phone ? ` · ${escapeLine(phone)}` : ""}`,
      ...(note ? [`Not: ${escapeLine(note)}`] : []),
      "Konuş, çözümü teklif et; anlaşınca siparişte stoktan numarayı seç → “Değişim başlat”.",
    ]).catch(() => {});
    sendExchangeTalkEmail(orderId, contactPrefLabel(pref)).catch(() => {});
    return NextResponse.json({ ok: true, fitStatus: "exchange" });
  }

  // ── Değişim (numara seçerek) — yalnız yönetici "müşteri adına" (2026-12-20: müşteri tarafında "Olmadı"ya döndü) ──
  if (body.action === "exchange") {
    if (!view.admin) return NextResponse.json({ error: "Değişim için “Olmadı”yı seç, seninle iletişime geçelim" }, { status: 400 });
    if (!view.canAnswer) return NextResponse.json({ error: "Bu sipariş için değişim talebi açılamıyor" }, { status: 400 });
    const reqItems = Array.isArray(body.items) ? body.items : [];
    const items: any[] = [];
    for (const x of reqItems) {
      if (!itemById.has(x.order_item_id)) continue;
      let want: any = null;
      if (x.variant_id) {
        const { data: v } = await sb.from("product_variants").select("id, product_id, stock, is_active, variant_options(value), products(title)").eq("id", x.variant_id).maybeSingle();
        if (!v || v.is_active === false) return NextResponse.json({ error: "Seçilen numara bulunamadı" }, { status: 400 });
        if (Number(v.stock || 0) < 1 && !x.wait) return NextResponse.json({ error: "Seçilen numara az önce tükendi, başka bir seçenek seç" }, { status: 409 });
        want = { want_variant_id: v.id, want_product_id: v.product_id, want_label: `${v.products?.title ?? ""} (${v.variant_options?.value ?? ""})` };
        // Stok bekliyor (x.wait): "stok geldi" bildirimi AÇILMAZ (kullanıcı 2026-11-26: müşteri gereksiz tetikleniyordu) —
        // stok girince 1 adet bu değişime kendiliğinden ayrılır (MIG 20261202), müşteri kargoya verilince e-posta alır
      }
      items.push({ order_item_id: x.order_item_id, wait: !!x.wait, ...(want || {}) });
    }
    if (!items.length) return NextResponse.json({ error: "Değiştirmek istediğin ürünü seç" }, { status: 400 });
    const waiting = items.every((i) => i.wait);
    const { error } = await sb.from("order_cases").insert({ order_id: orderId, kind: "exchange", status: waiting ? "waiting_stock" : "requested", reason: String(body.reason || "").slice(0, 40) || null, customer_note: note, items });
    if (error) return NextResponse.json({ error: "Talebin zaten alınmış olabilir" }, { status: 409 });
    await sb.from("orders").update({ fit_status: "exchange", fit_answered_at: now }).eq("id", orderId);
    sendAdminCaseEmail(orderId, waiting ? "Değişim — müşteri stok bekliyor" : "Değişim talebi", [
      ...items.map((i) => `${escapeLine(label(i.order_item_id))} → <b>${escapeLine(i.want_label || "—")}</b>${i.wait ? " (stok bekliyor)" : ""}`),
      ...(note ? [`Not: ${escapeLine(note)}`] : []),
    ]).catch(() => {});
    // Müşteriye: yönetici müşteriyle konuşup açtı → "konuştuğumuz gibi" (2026-12-20; eskiden "değişim talebin alındı")
    sendExchangeAgreedEmail(orderId, items.map((i) => `${label(i.order_item_id)} → ${i.want_label || "—"}`), waiting).catch(() => {});
    return NextResponse.json({ ok: true, fitStatus: "exchange" });
  }

  // ── İade ──
  if (body.action === "return") {
    if (!view.canAnswer) return NextResponse.json({ error: "Bu sipariş için iade talebi açılamıyor" }, { status: 400 });
    const ids: string[] = (Array.isArray(body.items) ? body.items : []).filter((id: string) => itemById.has(id));
    if (!ids.length) return NextResponse.json({ error: "İade etmek istediğin ürünü seç" }, { status: 400 });
    if (!RETURN_METHOD_LABEL[body.method]) return NextResponse.json({ error: "Kargo yöntemini seç" }, { status: 400 });
    let iban: string | null = null, ibanName: string | null = null, ibanMismatch = false;
    if (view.paymentMethod === "bank_transfer") {
      iban = validIban(body.iban);
      if (!iban) return NextResponse.json({ error: "Geçerli bir IBAN gir (TR ile başlayan 26 karakter)" }, { status: 400 });
      ibanName = String(body.ibanName || "").trim().replace(/\s+/g, " ").slice(0, 80);
      if (ibanName.length < 3) return NextResponse.json({ error: "IBAN sahibinin adını ve soyadını yaz" }, { status: 400 });
      // IBAN sahibi siparişteki adla uyuşmuyorsa işaretle (yanlış kişiye giden e-postayla iade yönlendirme riski)
      const { data: os } = await sb.from("orders").select("shipping_address").eq("id", orderId).maybeSingle();
      ibanMismatch = !ibanNameMatches(ibanName, parseShip(os?.shipping_address)?.name ?? "");
    }
    const { error } = await sb.from("order_cases").insert({
      order_id: orderId, kind: "return", status: "requested", reason: String(body.reason || "").slice(0, 40) || null,
      customer_note: note, items: ids.map((id) => ({ order_item_id: id })), return_method: body.method, iban, iban_name: ibanName, iban_name_mismatch: ibanMismatch,
    });
    if (error) return NextResponse.json({ error: "Talebin zaten alınmış olabilir" }, { status: 409 });
    await sb.from("orders").update({ fit_status: "return", fit_answered_at: now }).eq("id", orderId);
    // "İade edeyim, istediğim numara gelince haber verin"
    if (body.notify_variant_id) {
      const { data: v } = await sb.from("product_variants").select("id, product_id").eq("id", body.notify_variant_id).maybeSingle();
      const { data: o } = await sb.from("orders").select("user_id").eq("id", orderId).maybeSingle();
      const { data: p } = await sb.from("profiles").select("email").eq("id", o?.user_id).maybeSingle();
      if (v) await sb.from("stock_notifications").insert({ product_id: v.product_id, variant_id: v.id, status: "pending", user_id: o?.user_id ?? null, email: p?.email ?? null });
    }
    sendAdminCaseEmail(orderId, "İade talebi", [
      ...ids.map((id) => escapeLine(label(id))),
      `Kargo: <b>${RETURN_METHOD_LABEL[body.method]}</b> → iade kodunu al (Basit Kargo ile gönderildiyse siparişte “Basit Kargo'dan al”), kodu siparişe gir`,
      ...(note ? [`Not: ${escapeLine(note)}`] : []),
      ...(ibanMismatch ? [`<b style="color:#b91c1c">Dikkat: IBAN sahibi (${escapeLine(ibanName || "")}) siparişteki adla uyuşmuyor — iadeyi göndermeden önce kontrol et.</b>`] : []),
    ]).catch(() => {});
    // Müşteriye "iade talebin alındı" (kullanıcı 2026-11-26)
    sendReturnRequestedEmail(orderId, ids.map(label), body.method, view.paymentMethod === "bank_transfer").catch(() => {});
    return NextResponse.json({ ok: true, fitStatus: "return", ibanMismatch });
  }

  // ── Değişim sonrası: hangisi oldu? (alternatif teslim edildi) ──
  if (body.action === "keep") {
    const c = view.openCase;
    if (!c || c.kind !== "exchange" || c.status !== "alt_delivered") return NextResponse.json({ error: "Şu an seçim yapılamıyor" }, { status: 400 });
    // Yalnız değişim çiftinden biri (asıl ürün ya da yerine giden) seçilebilir
    const roots = new Set(((c.items as any[]) || []).map((x) => x.order_item_id));
    const kept = itemById.get(body.keep_item_id);
    if (!kept || !(roots.has(kept.id) || (kept.exchange_of && roots.has(kept.exchange_of)))) return NextResponse.json({ error: "Tuttuğun ürünü seç" }, { status: 400 });
    if (!RETURN_METHOD_LABEL[body.method]) return NextResponse.json({ error: "Diğerini nasıl göndereceğini seç" }, { status: 400 });
    await sb.from("order_cases").update({ status: "keep_chosen", keep_item_id: body.keep_item_id, return_method: body.method, customer_note: note ?? c.customer_note, updated_at: now }).eq("id", c.id);
    sendAdminCaseEmail(orderId, "Değişim — müşteri seçti", [
      `Tuttuğu: <b>${escapeLine(label(body.keep_item_id))}</b>`,
      `Geri gönderecek: ${RETURN_METHOD_LABEL[body.method]} → iade kodunu al (Basit Kargo ile gönderildiyse siparişte “Basit Kargo'dan al”), kodu siparişe gir`,
    ]).catch(() => {});
    return NextResponse.json({ ok: true });
  }

  // ── Değişim sonrası: ikisi de olmadı (kullanıcı 2026-11-26) → yöneticiye iş; iade mi başka numara mı yönetici karar verir ──
  if (body.action === "none") {
    const c = view.openCase;
    if (!c || c.kind !== "exchange" || c.status !== "alt_delivered") return NextResponse.json({ error: "Şu an bu seçim yapılamıyor" }, { status: 400 });
    if (!note || note.length < 3) return NextResponse.json({ error: "Kısaca ne olduğunu yaz (ör. ikisi de küçük)" }, { status: 400 });
    await sb.from("order_cases").update({ status: "none_fit", customer_note: [c.customer_note, `İkisi de olmadı: ${note}`].filter(Boolean).join("\n"), updated_at: now }).eq("id", c.id);
    await sb.from("order_events").insert({ order_id: orderId, type: "note", note: `Değişim: müşteri “ikisi de olmadı” dedi — ${note}` });
    sendAdminCaseEmail(orderId, "Değişim — hiçbiri olmadı", [
      `Müşteri notu: ${escapeLine(note)}`,
      "Müşteriyle konuş: başka numara mı (siparişte “Başka numara gönder”), iade mi? Ürünler gelince siparişte “Geri gelen ürün ulaştı”.",
    ]).catch(() => {});
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Geçersiz işlem" }, { status: 400 });
}

function escapeLine(s: string) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
}
