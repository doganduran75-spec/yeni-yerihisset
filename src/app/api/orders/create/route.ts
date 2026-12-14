import { NextRequest, NextResponse } from "next/server";
import { kickMarketplaceSync } from "@/lib/marketplace/sync";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAuthUserFromRequest } from "@/lib/auth-from-request";
import { validateCartPricing } from "@/lib/order-pricing";
import { evaluateCoupons, parseCouponCodes, saveOrderCoupons, countOrderCoupons, GUEST_COUPON_ERROR } from "@/lib/coupon-rules";
import { resolveCreditApply, deductCreditForOrder, restoreOrderCredit, CREDIT_CHANGED_ERROR } from "@/lib/store-credit";
import { resolveGuest, type GuestInput } from "@/lib/guest-checkout";
import { rateLimited, clientIp, TOO_MANY } from "@/lib/rate-limit";
import { botVerdict, botResponse } from "@/lib/bot-guard";
import { resolveShipping } from "@/lib/shipping";
import { readAdContext } from "@/lib/meta-capi";
import { setMarketingConsent } from "@/lib/marketing-consent";
import { termsAccepted, recordTermsAcceptance, TERMS_REQUIRED_ERROR } from "@/lib/terms-acceptance";
import { shippingSnapshot } from "@/lib/address-note";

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
  const { items, shippingAddressId, billingAddressId, billingSameAsShipping, affiliateCode, couponCode, paymentMethod, creditApply, guest, shippingMethodId } = body as {
    items: CartItem[];
    shippingAddressId?: string;
    billingAddressId?: string | null;
    billingSameAsShipping?: boolean;
    affiliateCode?: string;
    couponCode?: string;
    paymentMethod?: string;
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

  // ── GÜVENLİK: Bu uç yalnızca havale/EFT içindir. Kartlı ödeme iyzico
  // (/api/checkout/iyzico/initialize) üzerinden gerçek tahsilatla yapılır.
  if (paymentMethod !== "bank_transfer") {
    return NextResponse.json(
      { error: "Bu ödeme yöntemi desteklenmiyor. Kartlı ödeme için iyzico akışını kullanın." },
      { status: 400 }
    );
  }

  const supabase = createAdminClient();

  // Kullanıcı + teslimat adresi: ÜYE ise kayıtlı adres; MİSAFİR ise girilen
  // bilgiden şifresiz üye oluşturulur (sipariş orphan olmaz).
  let guestCreated = false; // misafir için YENİ açılan hesap mı (mevcut şifresiz hesaba kampanya izni verilmez)
  let userId: string;
  let address: any;
  if (authUser) {
    userId = authUser.id;
    if (!shippingAddressId) return NextResponse.json({ error: "Adres seçilmedi" }, { status: 400 });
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
  }

  // ── GÜVENLİK: Fiyatları sunucuda doğrula (tarayıcıdan gelen price yok sayılır) ──
  const pricing = await validateCartPricing(supabase, items);
  if (!pricing.ok) {
    return NextResponse.json({ error: pricing.error }, { status: 400 });
  }
  const pricedItems = pricing.items;

  // Affiliate kodu varsa affiliate profili bul
  let affiliateId: string | null = null;
  let commissionRate = 0;
  if (affiliateCode) {
    const { data: aff } = await supabase
      .from("affiliate_profiles")
      .select("id, commission_rate, user_id")
      .eq("code", affiliateCode)
      .eq("status", "active")
      .single();

    // Kullanıcı kendi linki üzerinden alışveriş yapıyorsa saymıyoruz
    if (aff && aff.user_id !== userId) {
      affiliateId = aff.id;
      commissionRate = Number(aff.commission_rate);
    }
  }

  // Kupon doğrulama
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

  // Toplam tutarı hesapla (doğrulanmış fiyatlardan)
  const productTotal = pricing.productTotal;
  const shipInfo = await resolveShipping(supabase, shippingMethodId, productTotal, freeShipping);
  const shippingCost = shipInfo.cost;
  const preTotal = Math.max(0, productTotal + shippingCost - couponDiscount); // kredi ÖNCESİ

  // YeriHisset Kredisi uygula (sunucuda doğrula + sınırla)
  const { applied: creditApplied, wallet: creditWallet } =
    await resolveCreditApply(supabase, userId, authUser ? Number(creditApply || 0) : 0, preTotal); // misafir (şifresiz hesaba bağlansa da) kredi harcayamaz
  const totalAmount = Math.max(0, Math.round((preTotal - creditApplied) * 100) / 100);
  const fullyCredited = totalAmount <= 0; // kredi tüm tutarı karşıladı

  // Adres bilgisi (JSON olarak sakla)
  const shippingAddressJson = JSON.stringify(shippingSnapshot(address)); // adres tarifi varsa "note" (etikete basılır, kargoya gitmez)

  // Fatura adresi snapshot'ı. Teslimatla aynıysa (veya seçim yoksa) teslimat
  // adresini kopyalarız; farklı bir adres seçildiyse onu doğrulayıp saklarız.
  const billingFrom = (a: any, same: boolean) => ({
    same_as_shipping: same,
    name: `${a.first_name} ${a.last_name}`,
    phone: a.phone,
    address: a.address_detail,
    district: a.district,
    city: a.city,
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

  // Ödeme yöntemine göre başlangıç durumları.
  // Kredi tüm tutarı karşıladıysa (fullyCredited) sipariş ÖDENMİŞ sayılır —
  // havale beklenmez.
  const initialStatus = fullyCredited ? "processing" : "awaiting_payment";
  const initialPaymentStatus  = fullyCredited ? "paid" : "pending";
  const initialShipmentStatus = fullyCredited ? "preparing" : "waiting";
  const initialInvoiceStatus  = "pending";

  // Siparişi oluştur
  const { data: order, error: orderError } = await (supabase
    .from("orders")
    .insert({
      user_id: userId,
      status: initialStatus,
      total_amount: Math.max(0, totalAmount),
      shipping_address: shippingAddressJson,
      billing_address: billingAddressJson,
      shipping_method: shipInfo.name,
      shipping_cost: shippingCost,
      affiliate_id: affiliateId,
      coupon_id: couponId,
      coupon_discount: couponDiscount,
      payment_method: paymentMethod ?? "credit_card",
      payment_status:  initialPaymentStatus,
      shipment_status: initialShipmentStatus,
      invoice_status:  initialInvoiceStatus,
      attribution: readAdContext(body, req), // reklam kaynağı (+ onay varsa Conversions API bilgisi)
    } as any)
    .select()
    .single() as any) as { data: any; error: any };

  if (orderError || !order) {
    console.error("[orders/create] orderError:", JSON.stringify(orderError));
    return NextResponse.json({ error: "Sipariş oluşturulamadı, lütfen tekrar dene." }, { status: 500 });
  }

  // YeriHisset Kredisi düşümü (bakiye − , ledger 'spend', orders.credit_used)
  if (creditApplied > 0 && creditWallet) {
    const spent = await deductCreditForOrder(supabase, {
      userId: userId, orderId: order.id, applied: creditApplied, wallet: creditWallet,
    });
    // Bakiye bu arada başka bir siparişte harcandı (aynı anda iki sipariş) → bu siparişi geri al
    if (!spent.ok) {
      await supabase.from("orders").delete().eq("id", order.id);
      return NextResponse.json({ error: CREDIT_CHANGED_ERROR }, { status: 409 });
    }
  }

  // Varyasyon SKU'larını toplu çek (sku lookup için)
  const variantIds = pricedItems.map(i => i.variant_id).filter(Boolean) as string[];
  let skuMap: Record<string, string> = {};
  if (variantIds.length > 0) {
    const { data: variantRows } = await supabase
      .from("product_variants")
      .select("id, sku")
      .in("id", variantIds);
    (variantRows ?? []).forEach((v: any) => { if (v.sku) skuMap[v.id] = v.sku; });
  }

  // Sipariş kalemlerini oluştur
  const orderItems = pricedItems.map((item) => ({
    order_id: order.id,
    product_id: item.product_id,
    quantity: item.quantity,
    unit_price: item.price,
    ...(item.variant_id ? { variant_id: item.variant_id } : {}),
    sku: (item.variant_id ? skuMap[item.variant_id] : undefined) ?? "",
    variant_name: item.variant_name ?? "",
  }));

  const { error: itemsError } = await (supabase
    .from("order_items")
    .insert(orderItems as any) as any);

  if (itemsError) {
    console.error("[orders/create] itemsError:", JSON.stringify(itemsError));
    // Rollback: düşülen krediyi geri yükle (silmeden önce), siparişi sil
    await restoreOrderCredit(supabase, order.id);
    await supabase.from("orders").delete().eq("id", order.id);
    return NextResponse.json({ error: "Sipariş oluşturulamadı, lütfen tekrar dene." }, { status: 500 });
  }

  // ── STOK DÜŞÜMÜ (oversell guard) ──────────────────────────────────────────
  // Havale siparişinde para henüz alınmadığı için stok yetmezse siparişi
  // reddediyoruz (strict). Böylece aynı son ürünü iki kişi birden satın alamaz.
  const { data: reduceRes, error: reduceErr } = await (supabase as any).rpc(
    "reduce_order_stock",
    { p_order_id: order.id, p_strict: true }
  );
  kickMarketplaceSync(); // stok değişti → pazaryerlerine (Trendyol) gönder
  if (reduceErr || !reduceRes?.ok) {
    // Rollback: düşülen krediyi geri yükle (silmeden önce), kalemleri ve siparişi sil (kupon/etiket henüz işlenmedi)
    await restoreOrderCredit(supabase, order.id);
    await supabase.from("order_items").delete().eq("order_id", order.id);
    await supabase.from("orders").delete().eq("id", order.id);
    const msg = String(reduceErr?.message ?? "");
    const soldOut = msg.includes("INSUFFICIENT_STOCK");
    console.error("[orders/create] stok düşümü başarısız:", msg);
    return NextResponse.json(
      {
        error: soldOut
          ? "Üzgünüz, sepetinizdeki bir ürün az önce tükendi. Lütfen sepetinizi güncelleyip tekrar deneyin."
          : "Sipariş oluşturulurken bir stok hatası oluştu.",
      },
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

  // Meta Conversions API (çerez onayı varsa; test siparişinde gönderilmez) — src/lib/meta-capi.ts
  if ((order as any).attribution?.meta) {
    import("@/lib/meta-capi").then((m) => m.sendMetaPurchaseFromOrder(order.id)).catch((e) => console.error("[meta-capi]", e?.message || e));
  }

  // NOT: Affiliate komisyonu artık sipariş anında YAZILMIYOR. Aylık hakediş
  // raporu (/api/admin/affiliate/payout), geçen ay tamamlanan + iade edilmemiş
  // siparişlerden hesaplar. Sipariş anında yazmak iade/değişim yüzünden yanlıştı.
  // (affiliate_id siparişte tutulmaya devam ediyor; rapor onu kullanır.)

  // Kupon kullanımını kaydet: her kupon ayrı satır (order_coupons) + sayaçlar (havale: sipariş anında)
  if (appliedCoupons.length) {
    await saveOrderCoupons(supabase, order.id, appliedCoupons);
    await countOrderCoupons(supabase, order.id, userId);
  }

  // Müşteri rolü + otomatik etiketler (kategori / marka / numara) artık VERİTABANINDA:
  // sipariş ÖDENİNCE tetikleyici atar (refresh_member_auto_tags, migration 20261015000001).
  // Ödenmemiş havale siparişi rol kazandırmaz; aktarılan/pazaryeri siparişlerinde de aynı kural.

  // Sipariş oluşturma bildirimi gönder (non-blocking, doğrudan lib çağrısı)
  const { sendOrderNotification, sendAdminNewOrderNotification, alertOutOfStockForOrder, sendGuestActivationEmail, reportCustomerEmailFailure } = await import("@/lib/notifications");
  // Misafirse hesap aktivasyonu (şifre belirleme) e-postası, sipariş e-postası
  // GİTTİKTEN SONRA gönderilir (önce sipariş/ödeme bilgisi, sonra şifre bağlantısı)
  const guestEmail = !authUser && guest?.email ? guest.email.trim().toLowerCase() : null;
  sendOrderNotification("order_placed", { orderId: order.id, userId: userId })
    .then((r) => {
      if (r?.channel === "email" && r.status === "failed") {
        return reportCustomerEmailFailure({ orderId: order.id, email: guestEmail ?? authUser?.email ?? null, kind: "sipariş onayı", reason: r.error });
      }
    })
    .catch(() => {})
    .then(() => {
      if (!guestEmail) return;
      return sendGuestActivationEmail({
        email: guestEmail,
        name: address?.first_name ?? null,
        orderLabel: (order as any).order_number ? `YH${(order as any).order_number}` : null,
      }).then((r) => {
        if (r.status !== "sent") {
          console.error("[guest-activation]", r.error);
          return reportCustomerEmailFailure({ orderId: order.id, email: guestEmail, kind: "hesap aktivasyonu", reason: r.error });
        }
      });
    })
    .catch((e) => console.error("[guest-activation]", e?.message || e));
  // Admin'e "yeni sipariş geldi" bildirimi (sonucu logla — teşhis için)
  sendAdminNewOrderNotification(order.id)
    .then((r) => { if (r.status !== "sent") console.error("[admin-order-mail]", JSON.stringify(r)); else console.log("[admin-order-mail] sent"); })
    .catch((e) => console.error("[admin-order-mail] exception", e?.message || e));
  // Satışla stoğu 0'a düşen ürün(ler) için admin'e "satış noktalarında kapat" uyarısı
  alertOutOfStockForOrder(order.id).catch((e) => console.error("[out-of-stock-alert]", e?.message || e));
  // Telegram "yeni sipariş" (kuyruğu tetikleyici doldurdu; cron'u beklemeden gönder — src/lib/telegram.ts)
  import("@/lib/telegram").then(({ kickTelegram }) => kickTelegram()).catch(() => {});

  return NextResponse.json({
    orderId: order.id,
    orderNumber: (order as any).order_number ?? null,
    totalAmount: Number((order as any).total_amount ?? totalAmount),
    isGuest: !authUser,
  });
}
