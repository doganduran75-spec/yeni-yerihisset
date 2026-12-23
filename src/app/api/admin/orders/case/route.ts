import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { afterSaleAdminUrl, exchangeOptions } from "@/lib/after-sale";
import { sendReturnLabelEmail, sendAltShippedEmail, sendExchangeAgreedEmail, RETURN_METHOD_LABEL } from "@/lib/after-sale-mail";
import { loadStockProducts, matchStock } from "@/lib/stock-lookup";
import { kickMarketplaceSync } from "@/lib/marketplace/sync";
import { autoInvoiceSiteOrder } from "@/lib/parasut-invoice";
import { cancelAltShipment, altPickedUp } from "@/lib/exchange-shipping";

/* eslint-disable @typescript-eslint/no-explicit-any */

// SATIŞ SONRASI — yönetici işlemleri (sipariş detayı › Sıradaki adım). POST { orderId, op, … }
//   fit_ok        : müşteri "oldu" dedi (telefon vb.) → fatura sırası
//   ship_alt      : değişim — alternatif numarayı siparişe ekle (stok düşer) + kargo kodu (opsiyonel);
//                   items [{order_item_id, variant_id}] ile yönetici gönderilecek ürünü değiştirebilir (başka renk dahil).
//                   Stok girince ayrılmışsa (reserved, MIG 20261202) kalem zaten ekli → yeniden eklenmez; başka ürün seçilirse
//                   ayrılan geri alınır. Müşteriye "yeni numaran yola çıktı" e-postası (kullanıcı 2026-11-26).
//                   Stok girince ayrılmışsa (reserved, MIG 20261202) kalem zaten ekli → yeniden eklenmez; başka ürün seçilirse
//                   ayrılan geri alınır. Müşteriye "yeni numaran yola çıktı" e-postası (kullanıcı 2026-11-26)
//   (değişim gönderisinin kargo kodu: "Kargoya ver" penceresi değişim modunda → /api/kargonomi/ship exchange:true)
//   options       : değişim için seçenekler (aynı ürünün numaraları + aynı modelin diğer renkleri) — item, dir (up|down|same);
//                   prior: müşterinin önceki değişim sayısı (2026-12-20)
//   stock_search  : hızlı stok bakma — q ("bot siyah 39"; src/lib/stock-lookup.ts)
//   start         : "Olmadı — müşteriyle konuş" (talk) → yönetici konuştu, değişimi başlatır: item + variant_id (+ wait: stoğa
//                   girince) → talep requested / waiting_stock; müşteriye "konuştuğumuz gibi" e-postası (2026-12-20)
//   ship_again    : alternatif de olmadı → başka numara (items [{order_item_id, variant_id}]); talep "gönderilecek"e döner
//   alt_delivered : alternatif teslim edildi → ertesi gün panoda "müşteriye ulaş" işi (2026-12-20: otomatik "hangisi oldu?" e-postası kalktı)
//   send_label    : iade / değişim geri gönderim kargo kodu → müşteriye e-posta (yöntem değiştirilebilir)
//   close         : talebi kapat (vazgeçildi) → sipariş "deniyor"a döner
//   link          : müşteri sayfasının bağlantısı (müşteri adına doldurmak için)
//   admin_return  : "İade gelecek" — müşteri telefonla bildirdi; iade talebi açılır (müşteriye e-posta GİTMEZ).
//                   mode "self" (müşteri kendisi gönderiyor) → doğrudan "iade yolda"; "code" → kod gönderilecek
//   in_transit    : iade talebinde kod gerekmiyor → "iade yolda" (sessiz)
//   cancel_transfer: müşteri iptali, "ödeme yaptım" (havale onaylanmamıştı) → result refunded (iade gönderildi) | none
export async function POST(req: NextRequest) {
  const user = await getAuthUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  const sb = createAdminClient() as any;
  const { data: me } = await sb.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Yetkisiz" }, { status: 403 });

  const body = (await req.json().catch(() => ({}))) as any;
  const orderId = String(body.orderId || "");
  const { data: o } = await sb.from("orders").select("id, channel, import_source, fit_status, shipment_status, status").eq("id", orderId).maybeSingle();
  if (!o) return NextResponse.json({ error: "Sipariş bulunamadı" }, { status: 404 });
  const { data: c } = await sb.from("order_cases").select("*").eq("order_id", orderId).is("closed_at", null).maybeSingle();
  const now = new Date().toISOString();
  const note = (t: string) => sb.from("order_events").insert({ order_id: orderId, type: "note", note: t });

  switch (body.op) {
    case "link":
      return NextResponse.json({ ok: true, url: afterSaleAdminUrl(orderId) }); // süre sınırsız yönetici bağlantısı (24 saat geçerli)

    case "options": {
      const dir = (["up", "down", "same"].includes(body.dir) ? body.dir : "same") as "up" | "down" | "same";
      const opts = await exchangeOptions(orderId, String(body.item || ""), dir);
      if (!opts) return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
      // Müşterinin önceki değişimleri (kullanıcı 2026-12-20: ayrıcalığı tekrar tekrar kullanan var mı) — yalnız panelde
      let prior = 0;
      const { data: me2 } = await sb.from("orders").select("user_id").eq("id", orderId).maybeSingle();
      if (me2?.user_id) {
        const { data: mine } = await sb.from("orders").select("id").eq("user_id", me2.user_id).neq("id", orderId).limit(500);
        const ids = ((mine as any[]) || []).map((x) => x.id);
        if (ids.length) {
          const { count } = await sb.from("order_cases").select("id", { count: "exact", head: true }).eq("kind", "exchange").in("order_id", ids);
          prior = count || 0;
        }
      }
      return NextResponse.json({ ok: true, ...opts, prior });
    }

    case "stock_search": {
      const q = String(body.q || "").slice(0, 80);
      return NextResponse.json({ ok: true, results: matchStock(await loadStockProducts(sb), q, 8) });
    }

    // DEĞİŞİM BAŞLAT (kullanıcı 2026-12-20): müşteri "Olmadı" dedi, yönetici konuştu ve teklifi yaptı → numara seçilir
    case "start": {
      if (!c || c.kind !== "exchange" || c.status !== "talk") return NextResponse.json({ error: "Başlatılacak talep yok" }, { status: 400 });
      const itemId = String(body.item || ((c.items as any[]) || [])[0]?.order_item_id || "");
      const { data: oi } = await sb.from("order_items").select("id, variant_name, products(title)").eq("id", itemId).eq("order_id", orderId).maybeSingle();
      if (!oi) return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 400 });
      const { data: v } = await sb.from("product_variants").select("id, product_id, stock, is_active, variant_options(value), products(title)").eq("id", String(body.variant_id || "")).maybeSingle();
      if (!v || v.is_active === false) return NextResponse.json({ error: "Seçilen numara bulunamadı" }, { status: 400 });
      const wait = !!body.wait;
      if (Number(v.stock || 0) < 1 && !wait) return NextResponse.json({ error: "Seçilen numara stokta yok — “Stoğa girince gönder”" }, { status: 409 });
      const want = { order_item_id: itemId, wait, want_variant_id: v.id, want_product_id: v.product_id, want_label: `${v.products?.title ?? ""} (${v.variant_options?.value ?? ""})` };
      await sb.from("order_cases").update({ status: wait ? "waiting_stock" : "requested", items: [want], updated_at: now }).eq("id", c.id);
      const from = `${oi.products?.title ?? "Ürün"}${oi.variant_name ? ` (${oi.variant_name})` : ""}`;
      const r = await sendExchangeAgreedEmail(orderId, [`${from} → ${want.want_label}`], wait).catch((e) => ({ status: "failed", error: e?.message }));
      await note(`Değişim başlatıldı (konuşuldu): ${from} → ${want.want_label}${wait ? " · stoğa girince gönderilecek" : ""} — “konuştuğumuz gibi” e-postası ${r.status === "sent" ? "gönderildi (ilk kez gidiyorsa E-posta onayında bekler)" : "gönderilemedi"}`);
      return NextResponse.json({ ok: true, email: r.status });
    }

    case "fit_ok":
      if (c) return NextResponse.json({ error: "Açık talep var; önce onu kapat" }, { status: 400 });
      await sb.from("orders").update({ fit_status: "ok", fit_answered_at: now }).eq("id", orderId);
      await note("Ayakkabı oldu (yönetici işaretledi)");
      return NextResponse.json({ ok: true, invoice: await autoInvoiceSiteOrder(sb, orderId, "“oldu say”") });

    case "ship_alt": {
      if (!c || c.kind !== "exchange" || !["requested", "waiting_stock", "reserved"].includes(c.status)) return NextResponse.json({ error: "Gönderilecek değişim talebi yok" }, { status: 400 });
      // İstenen numaralar (yönetici değiştirebilir: body.items [{order_item_id, variant_id}])
      const picks: { order_item_id: string; variant_id: string }[] = (Array.isArray(body.items) && body.items.length ? body.items : c.items)
        .map((x: any) => ({ order_item_id: x.order_item_id, variant_id: x.variant_id || x.want_variant_id }))
        .filter((x: any) => x.order_item_id && x.variant_id);
      if (!picks.length) return NextResponse.json({ error: "Gönderilecek numarayı seç" }, { status: 400 });
      const added: string[] = [];
      const byItem = new Map<string, any>(((c.items as any[]) || []).map((x) => [x.order_item_id, x]));
      const changed = new Map<string, any>(); // yöneticinin değiştirdiği satırlar → talepte de güncellenir
      for (const p of picks) {
        const ci = byItem.get(p.order_item_id);
        // Stok girince ayrılmış: aynı ürünse kalem zaten ekli (stok düştü); başka ürün seçildiyse ayrılanı geri al (stoğa döner)
        if (ci?.reserved_item_id) {
          if (ci.want_variant_id === p.variant_id) { added.push(ci.reserved_item_id); continue; }
          await sb.rpc("exchange_release_item", { p_item: ci.reserved_item_id });
        }
        const { data: id, error } = await sb.rpc("exchange_add_item", { p_order: orderId, p_from_item: p.order_item_id, p_variant: p.variant_id });
        if (error) return NextResponse.json({ error: `Eklenemedi: ${error.message}` }, { status: 400 });
        added.push(id);
        if (ci?.want_variant_id !== p.variant_id || ci?.reserved_item_id) {
          const { data: v } = await sb.from("product_variants").select("id, product_id, variant_options(value), products(title)").eq("id", p.variant_id).maybeSingle();
          if (v) changed.set(p.order_item_id, { want_variant_id: v.id, want_product_id: v.product_id, want_label: `${v.products?.title ?? ""} (${v.variant_options?.value ?? ""})`, wait: false, reserved_item_id: null });
        }
      }
      kickMarketplaceSync(500);
      const items = changed.size ? ((c.items as any[]) || []).map((x) => (changed.has(x.order_item_id) ? { ...x, ...changed.get(x.order_item_id) } : x)) : c.items;
      // Takip no: elle girilen ya da "Kargo kodu oluştur"dan gelen (talepteki alt_tracking)
      const tracking = String(body.tracking || "").trim() || c.alt_tracking || null;
      await sb.from("order_cases").update({ status: "alt_shipped", items, alt_tracking: tracking, updated_at: now }).eq("id", c.id);
      const swapped = [...changed.values()].map((x) => x.want_label).join(", ");
      // Müşteriye "yeni numaran yola çıktı" (kullanıcı 2026-11-26)
      const { data: its } = await sb.from("order_items").select("variant_name, products(title)").in("id", added);
      const lines = ((its as any[]) || []).map((i) => `${i.products?.title ?? "Ürün"}${i.variant_name ? ` (${i.variant_name})` : ""}`);
      // Kargo entegrasyonuyla gönderildiyse e-posta KURYE PAKETİ ALINCA gider (kullanıcı 2026-12-08 — normal siparişteki
      // "kargoya verildi" gibi; src/lib/exchange-shipping.ts checkAltShipment). Elle kod girildiyse (entegrasyon dışı) hemen.
      if (c.alt_shipment_id && !altPickedUp(c.alt_kargo_api, c.alt_kargo_status)) {
        await sb.from("order_cases").update({ alt_mail_pending: { lines } }).eq("id", c.id);
        await note(`Değişim: alternatif gönderildi${swapped ? ` (yönetici değiştirdi: ${swapped})` : ""}${tracking ? ` (takip: ${tracking})` : ""} — müşteriye e-posta kurye paketi alınca gidecek`);
        return NextResponse.json({ ok: true, added, email: "pending" });
      }
      const r = await sendAltShippedEmail(orderId, lines, tracking).catch((e) => ({ status: "failed", error: e?.message }));
      await note(`Değişim: alternatif gönderildi${swapped ? ` (yönetici değiştirdi: ${swapped})` : ""}${tracking ? ` (takip: ${tracking})` : ""} — müşteriye e-posta ${r.status === "sent" ? "gönderildi" : "gönderilemedi"}`);
      return NextResponse.json({ ok: true, added, email: r.status });
    }

    case "ship_again": {
      // BAŞKA NUMARA (kullanıcı 2026-12-02: "2. üründe olmadı ve 3. ürünü göndermem gerekiyor"): denenen alternatif de olmadı →
      // talep yeniden "gönderilecek"e döner, istenen numara yöneticinin seçtiği olur; önceki gönderinin kargo bilgisi temizlenir
      // (yeni kod alınabilsin, eski teslim bilgisi yeni gönderiyi "teslim edildi" yapmasın). Olmayanlar müşteride kalır: yeni numara
      // gelince müşteri hepsinden birini seçer, kalanlar tek kodla geri gelir. Yeni kalem yine asıl ürüne bağlanır (exchange_of).
      if (!c || c.kind !== "exchange" || !["alt_delivered", "none_fit"].includes(c.status)) return NextResponse.json({ error: "Başka numara gönderilecek değişim yok" }, { status: 400 });
      const roots = new Map<string, any>(((c.items as any[]) || []).map((x) => [x.order_item_id, x]));
      const picks: { order_item_id: string; variant_id: string }[] = (Array.isArray(body.items) ? body.items : [])
        .filter((x: any) => roots.has(x?.order_item_id) && x?.variant_id);
      if (!picks.length) return NextResponse.json({ error: "Gönderilecek numarayı seç" }, { status: 400 });
      const upd = new Map<string, any>();
      for (const p of picks) {
        const { data: v } = await sb.from("product_variants").select("id, product_id, stock, is_active, variant_options(value), products(title)").eq("id", p.variant_id).maybeSingle();
        if (!v || v.is_active === false) return NextResponse.json({ error: "Seçilen numara bulunamadı" }, { status: 400 });
        if (Number(v.stock || 0) < 1) return NextResponse.json({ error: "Seçilen numara stokta yok" }, { status: 409 });
        const x = roots.get(p.order_item_id);
        upd.set(p.order_item_id, {
          want_variant_id: v.id, want_product_id: v.product_id, want_label: `${v.products?.title ?? ""} (${v.variant_options?.value ?? ""})`,
          wait: false, reserved_item_id: null, round: Number(x.round || 1) + 1, tried: [...(x.tried || []), x.want_label].filter(Boolean),
        });
      }
      const items = ((c.items as any[]) || []).map((x) => (upd.has(x.order_item_id) ? { ...x, ...upd.get(x.order_item_id) } : x));
      const { count } = await sb.from("order_items").select("id", { count: "exact", head: true }).eq("order_id", orderId).in("exchange_of", [...upd.keys()]);
      await sb.from("order_cases").update({
        status: "requested", items, updated_at: now,
        alt_tracking: null, alt_shipment_id: null, alt_kargo_api: null, alt_label_code: null, alt_kargo_provider: null, alt_kargo_status: null,
        alt_kargo_error: null, alt_confirmed_at: null, alt_checked_at: null, alt_label_printed_at: null, alt_desi: null, alt_offers: null,
        alt_mail_pending: null,
      }).eq("id", c.id);
      await note(`Değişim: ${Number(count || 0) + 2}. ürün gönderilecek → ${[...upd.values()].map((x) => x.want_label).join(", ")} (öncekiler olmadı; müşteride kalıyor, seçimden sonra birlikte geri gelir)`);
      return NextResponse.json({ ok: true });
    }

    case "alt_delivered": {
      if (!c || c.kind !== "exchange" || c.status !== "alt_shipped") return NextResponse.json({ error: "Kargodaki alternatif yok" }, { status: 400 });
      await sb.from("order_cases").update({ status: "alt_delivered", alt_mail_pending: null, updated_at: now }).eq("id", c.id); // teslim: "yola çıktı" artık gitmez
      // 2026-12-20: otomatik "hangisi oldu?" e-postası yok — ertesi gün panoda "müşteriye ulaş" işi (order-next-step EXCHANGE_ANSWER_DAYS)
      await note("Değişim: alternatif teslim edildi — yarın müşteriye ulaşma işi düşecek");
      return NextResponse.json({ ok: true });
    }

    case "send_label": {
      const code = String(body.code || "").trim().slice(0, 60);
      const method = body.method || c?.return_method;
      if (!c || !((c.kind === "return" && ["requested", "label_sent"].includes(c.status)) || (c.kind === "exchange" && ["keep_chosen", "label_sent", "none_fit"].includes(c.status)))) {
        return NextResponse.json({ error: "Kargo kodu gönderilecek talep yok" }, { status: 400 });
      }
      if (!code) return NextResponse.json({ error: "Kargo kodunu gir" }, { status: 400 });
      if (!RETURN_METHOD_LABEL[method]) return NextResponse.json({ error: "Kargo yöntemini seç" }, { status: 400 });
      await sb.from("order_cases").update({ status: "label_sent", return_code: code, return_method: method, label_sent_at: now, updated_at: now }).eq("id", c.id);
      const r = await sendReturnLabelEmail(orderId, method, code, c.kind === "exchange").catch((e) => ({ status: "failed", error: e?.message }));
      // E-posta gitmediyse "gönderildi" sayılmaz: ekranda düğme "Kodu müşteriye gönder" kalır + uyarı (kullanıcı 2026-12-23)
      if (r.status !== "sent") await sb.from("order_cases").update({ label_sent_at: null }).eq("id", c.id);
      await note(`${c.kind === "exchange" ? "Değişim" : "İade"} kargo kodu: ${code} (${RETURN_METHOD_LABEL[method]}) — e-posta ${r.status === "sent" ? "gönderildi" : "gönderilemedi"}`);
      return NextResponse.json({ ok: true, email: r.status });
    }

    case "admin_return": {
      if (c) return NextResponse.json({ error: "Bu siparişte açık bir talep var" }, { status: 400 });
      if ((o.channel || "site") !== "site" || o.status === "cancelled" || !["delivered", "shipped"].includes(o.shipment_status))
        return NextResponse.json({ error: "İade talebi yalnız kargolanmış / teslim edilmiş site siparişinde açılır" }, { status: 400 });
      const { data: its } = await sb.from("order_items").select("id, quantity, returned_qty").eq("order_id", orderId);
      const open = new Set(((its as any[]) || []).filter((i) => Number(i.returned_qty || 0) < Number(i.quantity)).map((i) => i.id));
      const ids: string[] = (Array.isArray(body.items) ? body.items : []).map(String).filter((id: string) => open.has(id));
      if (!ids.length) return NextResponse.json({ error: "İade gelecek ürünü seç" }, { status: 400 });
      const self = body.mode === "self";
      let iban: string | null = null;
      if (body.iban) {
        iban = String(body.iban).replace(/\s+/g, "").toUpperCase();
        if (!/^TR\d{24}$/.test(iban)) return NextResponse.json({ error: "IBAN TR ile başlayan 26 karakter olmalı" }, { status: 400 });
      }
      const reason = String(body.reason || "").trim().slice(0, 40) || null;
      const { error } = await sb.from("order_cases").insert({
        order_id: orderId, kind: "return", status: self ? "label_sent" : "requested", reason, customer_note: null,
        items: ids.map((id) => ({ order_item_id: id })), return_method: self ? "self" : null, label_sent_at: self ? now : null, iban,
      });
      if (error) return NextResponse.json({ error: "Talep açılamadı (açık talep olabilir)" }, { status: 409 });
      await sb.from("orders").update({ fit_status: "return", fit_answered_at: now }).eq("id", orderId);
      await note(`İade gelecek (yönetici açtı${reason ? ` — ${reason}` : ""})${self ? " — müşteri kendisi gönderiyor, iade yolda" : " — kargo kodu gönderilecek"}`);
      return NextResponse.json({ ok: true });
    }

    case "in_transit":
      if (!c || c.kind !== "return" || c.status !== "requested") return NextResponse.json({ error: "Kod bekleyen iade talebi yok" }, { status: 400 });
      await sb.from("order_cases").update({ status: "label_sent", return_method: "self", label_sent_at: now, updated_at: now }).eq("id", c.id);
      await note("İade: kod gerekmiyor (müşteri kendisi gönderiyor) — iade yolda");
      return NextResponse.json({ ok: true });

    case "cancel_transfer": {
      // Müşteri iptali: "ödeme yaptım" dedi ama havale onaylanmamıştı (src/lib/customer-cancel.ts)
      if (!c || c.kind !== "cancel" || c.status !== "check_transfer") return NextResponse.json({ error: "Bekleyen havale kontrolü yok" }, { status: 400 });
      const refunded = body.result === "refunded";
      await sb.from("order_cases").update({ closed_at: now, updated_at: now, status: refunded ? "transfer_refunded" : "no_transfer" }).eq("id", c.id);
      await note(refunded ? `Müşteri iptali: havale gelmişti — tutar müşterinin IBAN'ına iade edildi (${c.iban}${c.iban_name ? `, ${c.iban_name}` : ""})`
        : `Müşteri iptali: söylenen havale hesaba gelmemiş — iade gerekmedi (IBAN: ${c.iban}${c.iban_name ? `, ${c.iban_name}` : ""})`);
      return NextResponse.json({ ok: true });
    }

    // STOĞA GİRİNCE GÖNDER (kullanıcı 2026-12-03): müşteri istediği numarayı stokta görünürken seçmişti (stok hatalıydı), telefonda
    // "stoğa girince gönderin" dedi. Bu seçenek yalnız müşterinin ekranındaydı → yönetici de talebi "stok bekleniyor"a alabilir.
    // Stok girince 1 adet kendiliğinden bu değişime ayrılır (exchange_reserve_waiting) ve "Sevk edilecek" işi düşer.
    case "wait_stock": {
      if (!c || c.kind !== "exchange" || c.status !== "requested") return NextResponse.json({ error: "Yalnız gönderilmemiş değişim talebi stok bekleyebilir" }, { status: 400 });
      const its = ((c.items as any[]) || []);
      const ids = [...new Set(its.map((x) => x.want_variant_id).filter(Boolean))];
      if (!ids.length) return NextResponse.json({ error: "Talepte istenen numara yok — önce numarayı seç" }, { status: 400 });
      const { data: vs } = await sb.from("product_variants").select("id, stock").in("id", ids);
      if (((vs as any[]) || []).some((v) => Number(v.stock) > 0)) return NextResponse.json({ error: "İstenen numara stokta var — “Alternatifi gönder” ile gönder" }, { status: 400 });
      await sb.from("order_cases").update({ items: its.map((x) => (x.want_variant_id ? { ...x, wait: true } : x)), status: "waiting_stock", updated_at: now }).eq("id", c.id);
      await note("Değişim: istenen numara stokta yok — stoğa girince gönderilecek (yönetici; stok girince 1 adet kendiliğinden ayrılır)");
      return NextResponse.json({ ok: true });
    }

    // AYIRMAYI GERİ AL — STOK HATALIYDI (kullanıcı 2026-12-12: "stok sayımında 42 numara 1 adet var diye girdim, bekleyene ayrıldı,
    // stok 0 oldu; ama yokmuş, nasıl geri alırım") — ayrılan kalem siparişten silinir, stok GERİ EKLENMEZ (o adet hiç yoktu;
    // "talebi kapat" / başka ürün seçmek stoğu geri ekler, burada yanlış olur). Talep yeniden "Stok bekleniyor"; gerçek stok girince
    // yine kendiliğinden ayrılır.
    case "unreserve": {
      if (!c || c.kind !== "exchange" || c.status !== "reserved") return NextResponse.json({ error: "Stok ayrılmış değişim talebi yok" }, { status: 400 });
      if (c.alt_shipment_id) return NextResponse.json({ error: "Bu değişim için kargo kodu alınmış — önce kargo gönderisini iptal et" }, { status: 400 });
      const its = ((c.items as any[]) || []);
      const rel = its.filter((x) => x.reserved_item_id);
      if (!rel.length) return NextResponse.json({ error: "Ayrılmış ürün yok" }, { status: 400 });
      for (const x of rel) {
        const { error } = await sb.from("order_items").delete().eq("id", x.reserved_item_id).eq("order_id", orderId).not("exchange_of", "is", null);
        if (error) return NextResponse.json({ error: `Geri alınamadı: ${error.message}` }, { status: 400 });
      }
      await sb.from("order_cases").update({ items: its.map((x) => (x.reserved_item_id ? { ...x, wait: true, reserved_item_id: null } : x)), status: "waiting_stock", updated_at: now }).eq("id", c.id);
      await note(`Değişim: stoğa ayırma geri alındı — girilen stok hatalıydı (${rel.map((x) => x.want_label).filter(Boolean).join(", ") || "ayrılan ürün"}); stok değişmedi, talep yeniden “Stok bekleniyor” (yönetici)`);
      return NextResponse.json({ ok: true });
    }

    case "close":
      if (!c) return NextResponse.json({ error: "Açık talep yok" }, { status: 400 });
      // Gönderilmemiş değişim gönderisi (kargo kodu alınmış) → iptal edilmeye çalışılır; olmazsa not (panelden iptal)
      if (c.kind === "exchange" && c.alt_shipment_id && ["requested", "reserved"].includes(c.status)) {
        await cancelAltShipment(sb, orderId).catch((e: any) => note(`Değişim gönderisi iptal edilemedi (#${c.alt_shipment_id}): ${String(e?.message || e).slice(0, 160)} — kargo panelinden iptal et`));
      }
      await sb.from("order_cases").update({ closed_at: now, updated_at: now, status: c.status + ":kapatildi" }).eq("id", c.id);
      // Stok girince ayrılmış ama gönderilmemiş alternatif → stoğa geri (başka bekleyen varsa ona ayrılır)
      if (c.kind === "exchange" && ["reserved", "waiting_stock"].includes(c.status)) {
        const rel = ((c.items as any[]) || []).filter((x) => x.reserved_item_id);
        for (const x of rel) await sb.rpc("exchange_release_item", { p_item: x.reserved_item_id });
        if (rel.length) kickMarketplaceSync(500);
      }
      if (c.kind !== "cancel") await sb.from("orders").update({ fit_status: "trial" }).eq("id", orderId);
      await note(`${c.kind === "exchange" ? "Değişim" : "İade"} talebi kapatıldı (yönetici)`);
      return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Geçersiz işlem" }, { status: 400 });
}
