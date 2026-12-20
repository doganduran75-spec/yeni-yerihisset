import { NextRequest, NextResponse } from "next/server";
import { kickMarketplaceSync } from "@/lib/marketplace/sync";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { createIyzicoClient, formatPrice, newConversationId } from "@/lib/iyzico";
import { garantiConfig, buildOosForm, garantiOrderId } from "@/lib/garanti";
import { validateCartPricing } from "@/lib/order-pricing";
import { evaluateCoupons, parseCouponCodes, saveOrderCoupons, GUEST_COUPON_ERROR } from "@/lib/coupon-rules";
import { resolveCreditApply, deductCreditForOrder, restoreOrderCredit, CREDIT_CHANGED_ERROR } from "@/lib/store-credit";
import { resolveGuest, type GuestInput } from "@/lib/guest-checkout";
import { rateLimited, clientIp, TOO_MANY } from "@/lib/rate-limit";
import { botVerdict, botResponse } from "@/lib/bot-guard";
import { resolveShipping } from "@/lib/shipping";
import { readAdContext } from "@/lib/meta-capi";
import { setMarketingConsent } from "@/lib/marketing-consent";
import { termsAccepted, recordTermsAcceptance, TERMS_REQUIRED_ERROR } from "@/lib/terms-acceptance";
import { shippingSnapshot } from "@/lib/address-note";
import { garantiInstallment } from "@/lib/installments";

type CartItem = {
  product_id: string;
  variant_id?: string;
  variant_name?: string;
  title: string;
  price: number;
  quantity: number;
  is_gift?: boolean;
};

export async function POST(req: NextRequest) {
  // Kart sağlayıcısı (Ayarlar › Ödeme Yöntemleri › Kredi / Banka Kartı): iyzico | garanti (2026-12-16). Bu uç ikisi için de
  // siparişi açar; Garanti'de iyzico formu yerine bankanın ortak ödeme sayfasına giden form döner (src/lib/garanti.ts).
  // Kart kapalıysa (ödeme sayfası göstermez; doğrudan istek de reddedilir) ya da anahtarlar yoksa sipariş / stok ayrılmaz.
  const { data: ps } = await (createAdminClient() as any).from("settings").select("card_payment_enabled, card_provider").order("id").limit(1).maybeSingle();
  if (!ps?.card_payment_enabled) return NextResponse.json({ error: "Kartla ödeme şu an kapalı. Lütfen Havale/EFT ile devam edin." }, { status: 503 });
  const provider: "iyzico" | "garanti" = ps?.card_provider === "garanti" ? "garanti" : "iyzico";
  const garanti = provider === "garanti" ? garantiConfig() : null;
  if (provider === "iyzico" ? !process.env.IYZICO_API_KEY || !process.env.IYZICO_SECRET_KEY : !garanti) {
    return NextResponse.json({ error: "Kartla ödeme şu an kullanılamıyor. Lütfen Havale/EFT ile devam edin." }, { status: 503 });
  }
  const authUser = await getAuthUserFromRequest(req);

  const body = await req.json();
  // Misafir: IP sınırı + bot koruması (sahte sipariş stok ayırıp hesap açmasın)
  if (!authUser) {
    if (rateLimited("guest-order", clientIp(req), 10, 3600000)) return NextResponse.json(TOO_MANY, { status: 429 });
    const g = (body?.guest || {}) as GuestInput;
    // Adres rastgele-harf kontrolüne GİRMEZ (kullanıcı 2026-12-14: gerçek müşteri kartla 4 kez "Ad / metin alanı geçersiz" aldı —
    // adreste bitişik yazım, kısaltma, site / blok kodu olağan). Bot önlemi: bal küpü + süre + IP sınırı + ad / soyad.
    const blocked = botResponse("guest-order", botVerdict(body, { named: { firstName: g.firstName, lastName: g.lastName }, gibberish: "invalid", minMs: 4000 }), clientIp(req));
    if (blocked) return blocked;
  }
  const {
    items,
    shippingAddressId,
    billingAddressId,
    billingSameAsShipping,
    affiliateCode,
    couponCode,
    identityNumber,
    creditApply,
    guest,
    shippingMethodId,
  } = body as {
    items: CartItem[];
    shippingAddressId?: string;
    billingAddressId?: string | null;
    billingSameAsShipping?: boolean;
    affiliateCode?: string;
    couponCode?: string;
    identityNumber?: string;
    creditApply?: number;
    guest?: GuestInput;
    shippingMethodId?: string;
  };

  if (!items?.length) {
    return NextResponse.json({ error: "Eksik bilgi" }, { status: 400 });
  }
  // Sözleşme onayı zorunlu (ödeme sayfasındaki kutu) — src/lib/terms-acceptance.ts
  if (!termsAccepted(body)) return NextResponse.json({ error: TERMS_REQUIRED_ERROR, terms: true }, { status: 400 });
  // Misafir kupon kullanamaz (kişi başı sınır her yeni e-postayla sıfırlanıyordu; sepet de kupon için giriş ister)
  if (!authUser && parseCouponCodes(couponCode).length) return NextResponse.json({ error: GUEST_COUPON_ERROR }, { status: 401 });
  // TC Kimlik No checkout'ta SORULMAZ ve SAKLANMAZ: iyzico'ya bireysel müşteri varsayılanı 11111111111
  // gider (fatura da bu numarayla kesilebilir). Kurumsal faturada vergi no kullanılır.
  const tcknInput = (identityNumber || "").replace(/\D/g, "");

  const supabase = createAdminClient();

  // Kullanıcı + profil + teslimat adresi: ÜYE ise kayıtlı; MİSAFİR ise girilen
  // bilgiden şifresiz üye oluşturulur (sipariş orphan olmaz).
  let guestCreated = false; // misafir için YENİ açılan hesap mı (mevcut şifresiz hesaba kampanya izni verilmez)
  let userId: string;
  let profile: any;
  let address: any;
  if (authUser) {
    userId = authUser.id;
    if (!shippingAddressId) return NextResponse.json({ error: "Adres seçilmedi" }, { status: 400 });
    const { data: prof } = await (supabase as any)
      .from("profiles").select("first_name, last_name, email, phone").eq("id", userId).single();
    profile = prof || {};
    const { data: addr } = await supabase
      .from("user_addresses").select("*").eq("id", shippingAddressId).eq("user_id", userId).single();
    if (!addr) return NextResponse.json({ error: "Geçersiz adres" }, { status: 400 });
    address = addr;
  } else {
    const g = await resolveGuest(supabase, guest || {});
    if (!g.ok) return NextResponse.json({ error: g.error }, { status: g.code });
    userId = g.userId;
    guestCreated = g.created;
    address = g.address;
    profile = { first_name: g.address.first_name, last_name: g.address.last_name, email: g.email, phone: g.address.phone };
  }

  // KVKK (docs/HUKUKI-METINLER-NOTLAR.md C6): TC kimlik no toplanmaz / saklanmaz. Kurumsal olmayan alıcıda
  // iyzico'ya bireysel müşteri varsayılanı 11111111111 gider; profile ve sipariş fatura kaydına yazılmaz.
  void tcknInput;
  const tckn = "";

  // ── GÜVENLİK: Fiyatları sunucuda doğrula (tarayıcıdan gelen price yok sayılır) ──
  const pricing = await validateCartPricing(supabase, items);
  if (!pricing.ok) {
    return NextResponse.json({ error: pricing.error }, { status: 400 });
  }
  const pricedItems = pricing.items;

  // Affiliate
  let affiliateId: string | null = null;
  let commissionRate = 0;
  if (affiliateCode) {
    const { data: aff } = await supabase
      .from("affiliate_profiles")
      .select("id, commission_rate, user_id")
      .eq("code", affiliateCode)
      .eq("status", "active")
      .single();
    if (aff && aff.user_id !== userId) {
      affiliateId = aff.id;
      commissionRate = Number(aff.commission_rate);
    }
  }

  // Kupon
  let couponId: string | null = null;
  let couponDiscount = 0;
  let freeShipping = false;
  let validatedCoupon: any = null;

  // Kuponlar (birden çok — "KOD1,KOD2"; kapsam: marka / kategori) — kural tek yerde (src/lib/coupon-rules.ts)
  let appliedCoupons: { coupon: any; discount: number; freeShipping: boolean }[] = [];
  if (parseCouponCodes(couponCode).length) {
    const cr = await evaluateCoupons(supabase, {
      codes: parseCouponCodes(couponCode), userId, productTotal: pricing.productTotal,
      lines: pricedItems.map((i) => ({ product_id: i.product_id, quantity: i.quantity, price: i.price, is_gift: i.is_gift })),
    });
    if (!cr.ok) {
      return NextResponse.json({ error: `Kupon uygulanamadı${cr.code ? ` (${cr.code})` : ""}: ${cr.error}. Kuponu sepetten kaldırıp tekrar deneyin.` }, { status: 400 });
    }
    appliedCoupons = cr.applied;
    // orders.coupon_id hakedişte ortağı bulur: birden çok kupon varsa ortağa bağlı olan (yoksa ilki) — 2026-12-12
    couponId = (cr.applied.find((a) => a.coupon.affiliate_id) ?? cr.applied[0])?.coupon.id ?? null;
    validatedCoupon = cr.applied[0]?.coupon ?? null;
    couponDiscount = cr.discount;
    freeShipping = cr.freeShipping;
  }

  // Tutarlar (doğrulanmış fiyatlardan)
  const productTotal = pricing.productTotal;
  const shipInfo = await resolveShipping(supabase, shippingMethodId, productTotal, freeShipping);
  const shippingCost = shipInfo.cost;
  const preTotal = Math.max(0, productTotal + shippingCost - couponDiscount); // kredi öncesi

  // YeriHisset Kredisi uygula (sunucuda doğrula + sınırla)
  const { applied: creditApplied, wallet: creditWallet } =
    await resolveCreditApply(supabase, userId, authUser ? Number(creditApply || 0) : 0, preTotal); // misafir (şifresiz hesaba bağlansa da) kredi harcayamaz
  const totalAmount = Math.max(0, Math.round((preTotal - creditApplied) * 100) / 100);
  const fullyCredited = totalAmount <= 0; // kredi tüm tutarı karşıladı → iyzico'ya gerek yok

  const shippingAddressJson = JSON.stringify(shippingSnapshot(address)); // adres tarifi varsa "note" (etikete basılır, kargoya gitmez)

  // Fatura adresi snapshot'ı (TCKN dahil). Teslimatla aynıysa teslimatı kopyalar.
  const billingFrom = (a: any, same: boolean) => ({
    same_as_shipping: same,
    name: `${a.first_name} ${a.last_name}`,
    phone: a.phone,
    address: a.address_detail,
    district: a.district,
    city: a.city,
    identity_number: tckn || null,
    is_corporate: !!a.is_corporate,
    company_name: a.is_corporate ? a.company_name : null,
    tax_office: a.is_corporate ? a.tax_office : null,
    tax_number: a.is_corporate ? a.tax_number : null,
  });
  let billingSnap: Record<string, unknown> = billingFrom(address, true);
  if (billingSameAsShipping === false && billingAddressId && billingAddressId !== shippingAddressId) {
    const { data: bAddr } = await supabase
      .from("user_addresses").select("*").eq("id", billingAddressId).eq("user_id", userId).single();
    if (bAddr) billingSnap = billingFrom(bAddr, false);
  }
  const billingAddressJson = JSON.stringify(billingSnap);

  // ÇİFT SİPARİŞ ÖNLEME: aynı alıcının ödenmemiş, yarım kalmış kart denemeleri (son 30 dk) yeni deneme açılınca
  // kapatılır — ayrılan stok ve kredi geri gelir. ("Siparişi Tamamla"ya tekrar basılınca her seferinde yeni
  // sipariş açılıp stok ayrılıyordu.) Kapatılan denemenin formu sonradan ödenirse callback bunu not düşer.
  if (userId) {
    const { data: prevTries } = await (supabase as any).from("orders").select("id")
      .eq("user_id", userId).in("payment_method", ["iyzico", "garanti"]).eq("payment_status", "pending").eq("status", "pending")
      .gte("created_at", new Date(Date.now() - 30 * 60_000).toISOString());
    for (const t of (prevTries as any[]) || []) {
      await (supabase as any).rpc("restore_order_stock", { p_order_id: t.id });
      await restoreOrderCredit(supabase, t.id);
      await (supabase as any).from("orders").update({ status: "cancelled", payment_status: "failed" }).eq("id", t.id).eq("payment_status", "pending");
      await (supabase as any).from("order_events").insert({ order_id: t.id, type: "note", note: "Yarım kalan kart denemesi — müşteri yeniden ödeme başlattı, bu deneme kapatıldı (stok geri eklendi)" });
    }
    if (prevTries?.length) kickMarketplaceSync();
  }

  // conversationId → sipariş kaydından önce üret
  const conversationId = newConversationId();

  // Siparişi oluştur. Kredi tüm tutarı karşıladıysa (fullyCredited) iyzico'ya
  // gerek yok → sipariş ÖDENMİŞ oluşturulur; aksi halde pending (iyzico onayı bekler).
  const { data: order, error: orderError } = await (supabase
    .from("orders")
    .insert({
      user_id: userId,
      status: fullyCredited ? "processing" : "pending",
      total_amount: totalAmount,
      shipping_address: shippingAddressJson,
      billing_address: billingAddressJson,
      shipping_method: shipInfo.name,
      shipping_cost: shippingCost,
      affiliate_id: affiliateId,
      coupon_id: couponId,
      coupon_discount: couponDiscount,
      payment_method: fullyCredited ? "store_credit" : provider,
      payment_status: fullyCredited ? "paid" : "pending",
      shipment_status: fullyCredited ? "preparing" : "waiting",
      invoice_status: "pending",
      iyzico_conversation_id: conversationId,
      attribution: readAdContext(body, req), // reklam kaynağı; Conversions API ödeme onayında (callback) gider
    } as any)
    .select()
    .single() as any) as { data: any; error: any };

  if (orderError || !order) {
    console.error("[iyzico/initialize] orderError:", orderError);
    return NextResponse.json({ error: "Sipariş oluşturulamadı, lütfen tekrar dene." }, { status: 500 });
  }

  // Kuponlar siparişe yazılır; kullanım ÖDEME ONAYINDA sayılır (callback › countOrderCoupons)
  if (appliedCoupons.length) await saveOrderCoupons(supabase, order.id, appliedCoupons);

  // YeriHisset Kredisi düşümü (sipariş oluştu). Ödeme başarısız/iptal olursa
  // aşağıdaki hata dalları restoreOrderCredit ile geri yükler.
  if (creditApplied > 0 && creditWallet) {
    const spent = await deductCreditForOrder(supabase, {
      userId: userId, orderId: order.id, applied: creditApplied, wallet: creditWallet,
    });
    // Bakiye bu arada başka bir siparişte harcandı (aynı anda iki sipariş) → bu siparişi geri al
    if (!spent.ok) {
      await (supabase as any).from("order_coupons").delete().eq("order_id", order.id);
      await supabase.from("orders").delete().eq("id", order.id);
      return NextResponse.json({ error: CREDIT_CHANGED_ERROR }, { status: 409 });
    }
  }

  // Sipariş kalemlerini kaydet
  const variantIds = pricedItems.map(i => i.variant_id).filter(Boolean) as string[];
  let skuMap: Record<string, string> = {};
  if (variantIds.length > 0) {
    const { data: variantRows } = await supabase
      .from("product_variants").select("id, sku").in("id", variantIds);
    (variantRows ?? []).forEach((v: any) => { if (v.sku) skuMap[v.id] = v.sku; });
  }

  const orderItems = pricedItems.map((item) => ({
    order_id: order.id,
    product_id: item.product_id,
    quantity: item.quantity,
    unit_price: item.price,
    ...(item.variant_id ? { variant_id: item.variant_id } : {}),
    sku: (item.variant_id ? skuMap[item.variant_id] : undefined) ?? "",
    variant_name: item.variant_name ?? "",
  }));

  const { error: itemsError } = await (supabase.from("order_items").insert(orderItems as any) as any);
  if (itemsError) {
    await restoreOrderCredit(supabase, order.id); // düşülen krediyi geri yükle (silmeden önce)
    await supabase.from("orders").delete().eq("id", order.id);
    return NextResponse.json({ error: "Kalemler oluşturulamadı" }, { status: 500 });
  }

  // ── STOK REZERVASYONU (F9) ────────────────────────────────────────────────
  // Ödeme formunu göstermeden önce stoğu rezerve et (strict). Böylece aynı son
  // ürüne iki kişi birden ödeme yapamaz. Ödeme gelmezse cron 30 dk sonra iade eder.
  const { data: reserveRes, error: reserveErr } = await (supabase as any).rpc(
    "reduce_order_stock", { p_order_id: order.id, p_strict: true }
  );
  kickMarketplaceSync(); // stok değişti → pazaryerlerine (Trendyol) gönder
  if (reserveErr || !reserveRes?.ok) {
    await restoreOrderCredit(supabase, order.id); // düşülen krediyi geri yükle (silmeden önce)
    await supabase.from("order_items").delete().eq("order_id", order.id);
    await supabase.from("orders").delete().eq("id", order.id);
    const soldOut = String(reserveErr?.message ?? "").includes("INSUFFICIENT_STOCK");
    return NextResponse.json(
      { error: soldOut ? "Üzgünüz, sepetinizdeki bir ürün az önce tükendi. Lütfen sepetinizi güncelleyin." : "Stok rezervasyonu başarısız." },
      { status: 409 }
    );
  }

  // Sözleşme onayının kaydı: an + IP + tarayıcı + metnin sürümü (ispat)
  await recordTermsAcceptance(supabase, order.id, req);

  // Kampanya e-postası izni (ödeme sayfasındaki kutu işaretliyse) — src/lib/marketing-consent.ts
  // Giriş yapmadan verilen siparişte yalnız YENİ açılan hesaba yazılır: e-posta doğrulanmadığından mevcut (şifresiz)
  // hesabın sahibi adına izin verilmez / verdiği "istemiyorum" kararı ezilmez (2026-11-12)
  if (body?.marketingConsent === true && (authUser || guestCreated)) {
    await setMarketingConsent(userId, true, "checkout").catch((e) => console.error("[marketing-consent]", e?.message || e));
  }

  // Kredi tüm tutarı karşıladı → iyzico'ya gitmeden sipariş tamamlandı.
  // (Sipariş zaten paid/processing oluşturuldu, stok rezerve edildi, kredi düşüldü.)
  if (fullyCredited) {
    // Meta Conversions API (çerez onayı varsa; test siparişinde gönderilmez) — src/lib/meta-capi.ts
    if ((order as any).attribution?.meta) {
      import("@/lib/meta-capi").then((m) => m.sendMetaPurchaseFromOrder(order.id)).catch((e) => console.error("[meta-capi]", e?.message || e));
    }
    return NextResponse.json({
      ok: true,
      fullyCredited: true,
      orderId: order.id,
      orderNumber: order.order_number ?? null,
    });
  }

  // ── Garanti: ortak ödeme sayfası formu (tarayıcı bankaya POST eder; dönüş /api/checkout/garanti/callback) ──
  if (garanti) {
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://yerihisset.com";
    const gid = garantiOrderId(order.order_number, order.id);
    const back = `${siteUrl}/api/checkout/garanti/callback`;
    const { error: gErr } = await (supabase as any).from("orders").update({ garanti_order_id: gid }).eq("id", order.id);
    if (gErr) {
      await (supabase as any).rpc("restore_order_stock", { p_order_id: order.id });
      kickMarketplaceSync();
      await restoreOrderCredit(supabase, order.id);
      await supabase.from("orders").update({ status: "cancelled", payment_status: "failed" } as any).eq("id", order.id);
      console.error("[garanti/initialize] sipariş no yazılamadı:", gErr.message);
      return NextResponse.json({ error: "Ödeme başlatılamadı, lütfen tekrar dene." }, { status: 500 });
    }
    // Bonus kartlara vade farksız 3 taksit (müşteri seçtiyse; tutar değişmez — komisyon bize ait). src/lib/installments.ts
    const inst = garantiInstallment(body?.installments);
    if (inst) await (supabase as any).from("order_events").insert({ order_id: order.id, type: "note", note: `Ödeme: Bonus kartla ${inst} taksit seçildi (vade farksız)` });
    const form = buildOosForm(garanti, { orderId: gid, amount: totalAmount, email: profile?.email || "", ip: clientIp(req), successUrl: back, errorUrl: back, installments: inst });
    return NextResponse.json({ ok: true, orderId: order.id, garantiForm: form });
  }

  // ── iyzico CheckoutForm Initialize ────────────────────────────────────────
  const iyzipay = createIyzicoClient();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://yerihisset.com";
  const buyerName  = profile?.first_name || "Ad";
  const buyerSurname = profile?.last_name || "Soyad";
  const buyerEmail = profile?.email || "";
  const buyerPhone = (profile?.phone || "05000000000").replace(/\s/g, "");

  // ── iyzico sepet kalemleri: toplam mutlaka `price` ile eşleşmeli ──────────
  // Kargo ücretini ayrı kalem olarak ekliyor, kupon indirimini kalemlere
  // orantılı dağıtıyoruz; yuvarlama artığı son kaleme yazılır. Böylece
  // sum(basketItems) === totalAmount (kuruşu kuruşuna) garanti edilir.
  const totalCents = Math.round(totalAmount * 100);
  const lineCents = pricedItems.map((i) => Math.round(i.price * i.quantity * 100));
  const shipCents = Math.round(shippingCost * 100);
  const rawCents = lineCents.reduce((a, b) => a + b, 0) + shipCents;
  const discountCents = Math.max(0, rawCents - totalCents);

  const basketDraft: { _cents: number; id: string; name: string; category1: string; itemType: string }[] =
    pricedItems.map((item, idx) => {
      const base = lineCents[idx];
      const share = rawCents > 0 ? Math.round((base / rawCents) * discountCents) : 0;
      return {
        _cents: Math.max(0, base - share),
        id: item.product_id ?? `item-${idx}`,
        name: item.title.slice(0, 120),
        category1: "Ayakkabı",
        itemType: "PHYSICAL",
      };
    });

  if (shipCents > 0) {
    const share = rawCents > 0 ? Math.round((shipCents / rawCents) * discountCents) : 0;
    basketDraft.push({
      _cents: Math.max(0, shipCents - share),
      id: "shipping",
      name: "Kargo",
      category1: "Kargo",
      itemType: "PHYSICAL",
    });
  }

  // Yuvarlama farkını son kaleme yazarak toplamı totalCents'e birebir eşitle
  if (basketDraft.length > 0) {
    const sumCents = basketDraft.reduce((a, b) => a + b._cents, 0);
    basketDraft[basketDraft.length - 1]._cents += totalCents - sumCents;
    if (basketDraft[basketDraft.length - 1]._cents < 0) basketDraft[basketDraft.length - 1]._cents = 0;
  }

  const iyzicoBasketItems = basketDraft.map((b) => ({
    id: b.id,
    name: b.name,
    category1: b.category1,
    itemType: b.itemType,
    price: (b._cents / 100).toFixed(2),
  }));

  const checkoutRequest: Record<string, unknown> = {
    locale: "tr",
    conversationId,
    price: formatPrice(totalAmount),
    paidPrice: formatPrice(totalAmount),
    currency: "TRY",
    basketId: order.id,
    paymentGroup: "PRODUCT",
    callbackUrl: `${siteUrl}/api/checkout/iyzico/callback`,
    enabledInstallments: [1, 2, 3, 6, 9, 12],
    buyer: {
      id: userId,
      name: buyerName,
      surname: buyerSurname,
      email: buyerEmail,
      identityNumber: tckn || "11111111111",
      registrationAddress: `${address.address_detail} ${address.district} ${address.city}`,
      city: address.city,
      country: "Turkey",
      gsmNumber: buyerPhone.startsWith("+") ? buyerPhone : `+90${buyerPhone.replace(/^0/, "")}`,
    },
    shippingAddress: {
      contactName: `${address.first_name} ${address.last_name}`,
      city: address.city,
      country: "Turkey",
      address: `${address.address_detail} ${address.district} ${address.city}`,
    },
    billingAddress: {
      contactName: `${address.first_name} ${address.last_name}`,
      city: address.city,
      country: "Turkey",
      address: `${address.address_detail} ${address.district} ${address.city}`,
    },
    basketItems: iyzicoBasketItems,
  };

  return new Promise<NextResponse>((resolve) => {
    iyzipay.checkoutFormInitialize.create(checkoutRequest, async (err: any, result: any) => {
      if (err || result?.status !== "success") {
        // Başarısız olursa siparişi iptal et + rezerve edilen stoğu iade et + krediyi geri yükle
        await (supabase as any).rpc("restore_order_stock", { p_order_id: order.id });
        kickMarketplaceSync(); // stok değişti → pazaryerlerine (Trendyol) gönder
        await restoreOrderCredit(supabase, order.id);
        await supabase.from("orders").update({ status: "cancelled" }).eq("id", order.id);
        console.error("[iyzico/initialize] iyzico error:", err ?? result);
        resolve(NextResponse.json(
          { error: result?.errorMessage ?? "iyzico bağlantı hatası" },
          { status: 502 }
        ));
        return;
      }

      // Token'ı siparişe kaydet
      await supabase.from("orders").update({
        iyzico_token: result.token,
      } as any).eq("id", order.id);

      resolve(NextResponse.json({
        ok: true,
        orderId: order.id,
        token: result.token,
        checkoutFormContent: result.checkoutFormContent,
      }));
    });
  });
}
