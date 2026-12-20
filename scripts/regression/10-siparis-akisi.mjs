// FONKSİYONEL SENARYOLAR — SİPARİŞ AKIŞI (havale). Gerçek uçlarla, gerçek veritabanında uçtan uca:
// fiyat doğrulama, stok düşümü/iadesi, kargo, kuponların TÜM kuralları, hediye, misafir siparişi,
// yetki, ödeme onayı → Müşteri rolü, ücret iadesi, iptal, kargo → teslim → iade al, satış ortaklığı,
// reklam kaynağı + Meta Conversions API (test siparişi gönderilmez), üyelik durumu + e-posta doğrulama +
// Fırsat/iş ortaklığı ayrıcalığı, kampanya e-postası izni, stok bildirimi, silme, süresi dolan sipariş.
//
// Test verisi: kategori "regresyon-test", pasif ürünler "REGRESYON-TEST …" (mağazada görünmez,
// SKU/barkod yok → pazaryerine gitmez; kapalı ürünün numarası satılmadığı için test ürünü yalnız
// sipariş isteği süresince açılır), kuponlar "RGT…", üyeler "rgt-…@yerihisset.test"
// (bu adreslere e-posta asla gitmez, yöneticiye "yeni sipariş" bildirimi düşmez).
// Başta önceki çalıştırmadan kalan, sonda bu çalıştırmanın verisi silinir.
import { randomBytes, createHmac, createHash } from "node:crypto";

const DOMAIN = "yerihisset.test";

export default {
  name: "Sipariş akışı",
  async run(t) {
    const { sql, one, num, lit, add, part, api: rawApi, rest, auth, sleep } = t;
    // Sitede kapalı ürünün numarası sipariş edilemez (order-pricing). Test ürünü mağazada görünmesin diye
    // pasif; yalnız sipariş isteği süresince açılır.
    const api = async (path, opts) => {
      // Ödeme sayfası sözleşme onayını gönderir (2026-11-12); onaysız deneyen senaryo termsAccepted'ı kendisi yazar
      if (path === "/api/orders/create" && opts?.body && !("termsAccepted" in opts.body)) opts = { ...opts, body: { ...opts.body, termsAccepted: true } };
      if (path !== "/api/orders/create" || !F.prod) return rawApi(path, opts);
      sql(`UPDATE public.products SET is_active = true WHERE id = ${lit(F.prod)}`);
      try { return await rawApi(path, opts); }
      finally { sql(`UPDATE public.products SET is_active = false WHERE id = ${lit(F.prod)}`); }
    };
    const RUN = Date.now().toString(36);
    const ok = (cond, name, detail) => add(cond ? "ok" : "fail", name, cond ? "" : detail);
    const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;
    const why = (r) => `HTTP ${r.status}${r.json?.error ? `: ${r.json.error}` : r.status ? "" : ` (${r.text.slice(0, 80)})`}`;
    const row = (q) => JSON.parse(one(`SELECT row_to_json(x) FROM (${q}) x`) || "null");
    const insert = (table, obj) => {
      const cols = Object.keys(obj);
      return one(`INSERT INTO public.${table} (${cols.join(", ")}) VALUES (${cols.map((c) => lit(obj[c])).join(", ")}) RETURNING id`);
    };

    function cleanup() {
      const users = `SELECT id FROM auth.users WHERE email ILIKE '%@${DOMAIN}'`;
      const prods = `SELECT id FROM public.products WHERE title LIKE 'REGRESYON-TEST%'`;
      sql(`
        -- Test siparişlerinin "hata alan müşteri" kayıtları (sipariş silinmeden önce; siparişi silinmiş artık kayıtlar da)
        DELETE FROM public.client_errors WHERE user_id IN (${users}) OR order_id IN (SELECT id FROM public.orders WHERE user_id IN (${users}))
          OR (order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = client_errors.order_id));
        DELETE FROM public.orders WHERE user_id IN (${users}) OR id IN (SELECT order_id FROM public.order_items WHERE product_id IN (${prods}));
        DELETE FROM public.notification_log WHERE recipient ILIKE '%@${DOMAIN}' OR user_id IN (${users});
        DELETE FROM public.email_queue WHERE recipient_email ILIKE '%@${DOMAIN}';
        DELETE FROM public.marketing_consent_log WHERE email ILIKE '%@${DOMAIN}' OR user_id IN (${users});
        DO $$ BEGIN
          IF to_regclass('public.contacts') IS NOT NULL THEN DELETE FROM public.contacts WHERE email ILIKE '%@${DOMAIN}'; END IF;
          IF to_regclass('public.form_mail_log') IS NOT NULL THEN DELETE FROM public.form_mail_log WHERE email ILIKE '%@${DOMAIN}'; END IF;
        END $$;
        DELETE FROM public.profiles WHERE email ILIKE '%@${DOMAIN}';
        DELETE FROM public.telegram_state WHERE key IN (SELECT 'admin_watch_test:' || id FROM auth.users WHERE email ILIKE '%@${DOMAIN}');
        DELETE FROM auth.users WHERE email ILIKE '%@${DOMAIN}';
        DELETE FROM public.affiliate_profiles WHERE code LIKE 'RGT%';
        DELETE FROM public.affiliate_payout_runs WHERE period = '2001-01'; -- uçtan uca satış ortaklığı testinin dönemi
        DELETE FROM public.stock_notifications WHERE product_id IN (${prods}) OR email ILIKE '%@${DOMAIN}';
        DELETE FROM public.free_gift_rules WHERE name LIKE 'REGRESYON-TEST%';
        DELETE FROM public.shipping_methods WHERE name LIKE 'REGRESYON-TEST%' AND NOT is_default;
        DELETE FROM public.products WHERE title LIKE 'REGRESYON-TEST%';
        DELETE FROM public.categories WHERE slug = 'regresyon-test';
        DELETE FROM public.partner_opportunities WHERE title LIKE 'REGRESYON-TEST%';
        DELETE FROM public.coupons WHERE code LIKE 'RGT%' OR description LIKE 'CRM kampanyası: REGRESYON-TEST%';
        DELETE FROM public.email_campaigns WHERE recipient_type = 'crm' AND subject LIKE 'REGRESYON-TEST%';
        DELETE FROM public.client_errors WHERE message LIKE 'REGRESYON-TEST%';
        DELETE FROM public.consent_log WHERE session_id IN (SELECT session_id FROM public.analytics_sessions WHERE landing_path = '/regresyon-test');
        DELETE FROM public.analytics_sessions WHERE landing_path = '/regresyon-test';
        DELETE FROM public.analytics_anon_daily WHERE path LIKE '/regresyon-test%';
        DELETE FROM public.static_pages WHERE slug LIKE 'regresyon-%';
        DELETE FROM public.search_dismissals WHERE term LIKE 'regresyon-test%';
        DELETE FROM public.feedback WHERE message LIKE '%regresyon-test%';
      `);
    }

    // ── Hazırlık ──
    const F = {}; // fixture kimlikleri
    let ready = false;
    await part("Senaryo hazırlığı (test verisi)", async () => {
      cleanup(); // önceki çalıştırmadan kalan (yarıda kesildiyse)
      F.cat = insert("categories", { name: "REGRESYON-TEST", slug: "regresyon-test" });
      F.prod = insert("products", { title: "REGRESYON-TEST Ayakkabı", slug: `regresyon-test-urun-${RUN}`, price: 1000, stock: 0, is_active: false, category_id: F.cat });
      F.var = insert("product_variants", { product_id: F.prod, price: 1000, stock: 70, is_active: true }); // yeni senaryolar stok tüketir (99 = stoktan fazla testi)
      F.var2 = insert("product_variants", { product_id: F.prod, price: 1000, stock: 5, is_active: true }); // değişim alternatifi
      F.gift = insert("products", { title: "REGRESYON-TEST Hediye", slug: `regresyon-test-hediye-${RUN}`, price: 200, stock: 5, is_active: false });
      insert("free_gift_rules", { name: "REGRESYON-TEST hediye", trigger_category_id: F.cat, gift_product_id: F.gift, is_active: true });
      const coupon = (sfx, o) => insert("coupons", {
        code: `RGT${RUN.toUpperCase()}${sfx}`, name: `REGRESYON-TEST ${sfx}`, type: "percentage", amount: 10,
        min_order_amount: 0, per_user_limit: 99, is_active: true, is_personal: false, auto_assign_on_signup: false, ...o,
      }) && `RGT${RUN.toUpperCase()}${sfx}`;
      F.cP10 = coupon("P10", {});
      F.cF100 = coupon("F100", { type: "fixed", amount: 100 });
      F.cFS = coupon("FS", { type: "free_shipping", amount: 0 });
      F.cMIN = coupon("MIN", { min_order_amount: 5000 });
      F.cEXP = coupon("EXP", { expires_at: new Date(Date.now() - 86400000).toISOString() });
      F.cFUT = coupon("FUT", { starts_at: new Date(Date.now() + 86400000).toISOString() });
      F.cPER = coupon("PER", { is_personal: true });
      F.cLIM = coupon("LIM", { per_user_limit: 1 });

      const mkUser = async (kind, admin) => {
        const email = `rgt-${kind}-${RUN}@${DOMAIN}`;
        const password = randomBytes(18).toString("base64url");
        const c = await auth("admin/users", { method: "POST", service: true, body: { email, password, email_confirm: true, user_metadata: { first_name: "Regresyon", last_name: kind } } });
        const id = c.json?.id;
        if (!id) throw new Error(`test üyesi oluşturulamadı (${kind}): HTTP ${c.status}`);
        // Yönetici izleme (src/lib/telegram.ts scanAdminRoles): test yöneticisi Telegram'a "yeni yönetici" diye düşmesin —
        // işaret, rol verilmeden ÖNCE yazılır (yalnız veritabanından yazılabilir)
        if (admin) sql(`INSERT INTO public.telegram_state (key, value) VALUES (${lit(`admin_watch_test:${id}`)}, 'regresyon') ON CONFLICT (key) DO NOTHING`);
        sql(`INSERT INTO public.profiles (id, email, first_name, last_name, phone${admin ? ", role" : ""})
             VALUES (${lit(id)}, ${lit(email)}, 'Regresyon', ${lit(kind)}, ${lit(`555${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`)}${admin ? ", 'admin'" : ""})
             ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name${admin ? ", role = 'admin'" : ""}`);
        const s = await auth("token?grant_type=password", { method: "POST", body: { email, password } });
        if (!s.json?.access_token) throw new Error(`test üyesi giriş yapamadı (${kind}): HTTP ${s.status}`);
        return { id, email, token: s.json.access_token };
      };
      F.member = await mkUser("uye", false);
      F.admin = await mkUser("yonetici", true);
      F.addr = insert("user_addresses", {
        user_id: F.member.id, address_name: "Ev", first_name: "Regresyon", last_name: "Uye", phone: "5550000000",
        address_detail: "Moda Caddesi No 12 Daire 3", district: "Kadıköy", city: "İstanbul",
      });
      // Satış ortakları: başka üyenin (yönetici test hesabı), siparişi veren üyenin kendisinin, askıya alınmış
      F.affCode = `RGT${RUN.toUpperCase()}ORT`;
      F.aff = insert("affiliate_profiles", { user_id: F.admin.id, code: F.affCode, status: "active", commission_rate: 10 });
      F.affSelf = `RGT${RUN.toUpperCase()}KENDI`;
      insert("affiliate_profiles", { user_id: F.member.id, code: F.affSelf, status: "active", commission_rate: 10 });
      F.affOff = `RGT${RUN.toUpperCase()}PASIF`;
      F.affOffUser = (await mkUser("ortak", false)).id;
      insert("affiliate_profiles", { user_id: F.affOffUser, code: F.affOff, status: "suspended", commission_rate: 10 });
      // Uçtan uca satış ortaklığı: başvurudan krediyi harcamaya kadar giden, e-postası doğrulanmış yeni üye
      F.partner = await mkUser("ortak2", false);
      sql(`UPDATE public.profiles SET email_verified = true WHERE id = ${lit(F.partner.id)}`);
      F.partnerAddr = insert("user_addresses", {
        user_id: F.partner.id, address_name: "Ev", first_name: "Regresyon", last_name: "Ortak", phone: "5550000001",
        address_detail: "Moda Caddesi No 14 Daire 5", district: "Kadıköy", city: "İstanbul",
      });
      F.ship = row("SELECT fee, free_over FROM public.shipping_methods WHERE is_active ORDER BY is_default DESC, sort_order LIMIT 1"); // = src/lib/shipping.ts
      F.shipOff = insert("shipping_methods", { name: "REGRESYON-TEST kargo", fee: 1, is_active: false, sort_order: 999 }); // pasif → müşteri görmez
      F.ip = `10.254.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`; // misafir hız sınırı her çalıştırmada temiz
      add("ok", "Test verisi kuruldu");
      ready = true;
    });

    try {
      if (!ready) return;
      const shipFor = (total, freeCoupon = false) =>
        !F.ship || freeCoupon ? 0 : F.ship.free_over != null && total >= Number(F.ship.free_over) ? 0 : Number(F.ship.fee || 0);
      const S1000 = shipFor(1000);
      const MAIN = (quantity = 1) => ({ product_id: F.prod, variant_id: F.var, variant_name: "42", title: "REGRESYON-TEST Ayakkabı", price: 1, quantity });
      const GIFT = { product_id: F.gift, title: "REGRESYON-TEST Hediye", price: 0, quantity: 1, is_gift: true };
      const order = (items, extra = {}) => api("/api/orders/create", {
        token: F.member.token,
        body: { items, shippingAddressId: F.addr, billingSameAsShipping: true, paymentMethod: "bank_transfer", ...extra },
      });
      const validate = (code, cartTotal = 1000) => api("/api/coupons/validate", { token: F.member.token, body: { code, cartTotal } });
      const stock = () => num(`SELECT stock FROM public.product_variants WHERE id = ${lit(F.var)}`);
      const giftStock = () => num(`SELECT stock FROM public.products WHERE id = ${lit(F.gift)}`);
      const ord = (id) => row(`SELECT * FROM public.orders WHERE id = ${lit(id)}`);
      const memberOrders = () => num(`SELECT count(*) FROM public.orders WHERE user_id = ${lit(F.member.id)}`);
      const O = {}; // senaryo siparişleri

      await part("Sipariş: fiyat, stok, kargo, hediye", async () => {
        // Fiyat sunucuda: istekte 1 TL yazsa da veritabanı fiyatı (1000) alınır
        let s0 = stock();
        const r = await order([MAIN(1)]);
        O.paid = r.json?.orderId;
        if (!O.paid) return add("fail", "Havale siparişi oluşturulamadı", why(r));
        const o = ord(O.paid);
        const item = row(`SELECT unit_price, quantity FROM public.order_items WHERE order_id = ${lit(O.paid)}`);
        ok(item && eq(item.unit_price, 1000), "Fiyat sunucuda doğrulanıyor (istekteki fiyat yok sayılır)", `birim fiyat ${item?.unit_price} (1000 olmalı)`);
        ok(eq(o.total_amount, 1000 + S1000), "Sipariş tutarı = ürün + kargo", `${o.total_amount} (beklenen ${1000 + S1000}, kargo ${S1000})`);
        ok(eq(o.shipping_cost, S1000), "Kargo ücreti kargo yöntemine göre", `${o.shipping_cost} (beklenen ${S1000})`);
        ok(o.status === "awaiting_payment" && o.payment_status === "pending" && o.shipment_status === "waiting" && o.invoice_status === "pending",
          "Havale siparişinin başlangıç durumları", `${o.status}/${o.payment_status}/${o.shipment_status}/${o.invoice_status}`);
        ok(!!o.order_number, "Sipariş numarası verildi", "order_number boş");
        ok(stock() === s0 - 1, "Sipariş stoğu düşürdü", `stok ${s0} → ${stock()}`);

        // Stok yetmezse sipariş yok, stok değişmez
        s0 = stock();
        const before = memberOrders();
        const r2 = await order([MAIN(99)]);
        ok([400, 409].includes(r2.status) && memberOrders() === before && stock() === s0,
          "Stoktan fazla sipariş reddediliyor", `${why(r2)}; stok ${s0} → ${stock()}`);

        // Hediye: tetikleyen ürünle 0 TL kabul, hediye stoğu düşer; tek başına reddedilir
        const g0 = giftStock();
        const r3 = await order([MAIN(1), GIFT]);
        O.gift = r3.json?.orderId;
        if (!O.gift) add("fail", "Hediyeli sipariş oluşturulamadı", why(r3));
        else {
          const gi = row(`SELECT unit_price FROM public.order_items WHERE order_id = ${lit(O.gift)} AND product_id = ${lit(F.gift)}`);
          ok(gi && eq(gi.unit_price, 0), "Hediye 0 TL olarak siparişte", `hediye satırı ${gi ? gi.unit_price + " TL" : "yok"}`);
          ok(eq(ord(O.gift).total_amount, 1000 + S1000), "Hediye tutara eklenmiyor", `tutar ${ord(O.gift).total_amount}`);
          ok(giftStock() === g0 - 1, "Hediye stoğu düştü", `hediye stoğu ${g0} → ${giftStock()}`);
        }
        const r4 = await order([GIFT]);
        ok(r4.status === 400, "Tetikleyici ürün olmadan hediye reddediliyor", `${why(r4)} — bedava ürün açığı`);
      });

      await part("Kargo yöntemi (varsayılan, sıra)", async () => {
        const sm = (body, token = F.admin.token) => api("/api/admin/shipping-methods", { token, body });
        const before = one("SELECT id FROM public.shipping_methods WHERE is_default");
        const m = await sm({ action: "set_default", id: F.shipOff }, F.member.token);
        ok(m.status === 403, "Üye kargo ayarını değiştiremiyor", why(m));
        const off = await sm({ action: "set_default", id: F.shipOff });
        ok(off.status === 400 && one("SELECT id FROM public.shipping_methods WHERE is_default") === before, "Pasif yöntem varsayılan yapılamıyor, varsayılan değişmedi", why(off));
        const list = await rest("shipping_methods?select=id,is_default&is_active=eq.true&order=sort_order,created_at");
        ok(Array.isArray(list.json) && list.json.some((x) => x.is_default === true), "Sepet/ödeme listesinde varsayılan yöntem var", `HTTP ${list.status} ${list.text.slice(0, 120)}`);
        ok(Array.isArray(list.json) && !list.json.some((x) => x.id === F.shipOff), "Pasif yöntem müşteriye görünmüyor", "pasif kargo listede");
        // Sıra (panelde oklarla; sitede bu sırayla): üye değiştiremez; yönetici bir yukarı / geri alır
        const order = () => sql("SELECT id FROM public.shipping_methods ORDER BY sort_order, created_at").map((r) => r[0]);
        const o0 = order();
        const mm = await sm({ action: "move", id: F.shipOff, dir: -1 }, F.member.token);
        ok(mm.status === 403 && order().join() === o0.join(), "Üye kargo sırasını değiştiremiyor", why(mm));
        const i0 = o0.indexOf(F.shipOff);
        if (i0 > 0) {
          await sm({ action: "move", id: F.shipOff, dir: -1 });
          const o1 = order();
          ok(o1.indexOf(F.shipOff) === i0 - 1, "Kargo yöntemi sırada bir yukarı alınabiliyor", `${i0} → ${o1.indexOf(F.shipOff)}`);
          await sm({ action: "move", id: F.shipOff, dir: 1 });
          ok(order().join() === o0.join(), "Sıra geri alınabiliyor (aşağı)", "sıra eski hâline dönmedi");
        }
      });

      await part("Kupon kuralları (sepet + sipariş aynı kural)", async () => {
        // Geçerli kuponlar: sepetteki indirim = siparişteki indirim
        const v1 = await validate(F.cP10);
        ok(v1.status === 200 && eq(v1.json?.discount_amount, 100), "Yüzde kupon sepette", `${why(v1)} indirim ${v1.json?.discount_amount} (100 olmalı)`);
        const r1 = await order([MAIN(1)], { couponCode: F.cP10 });
        O.cancel = r1.json?.orderId;
        if (!O.cancel) add("fail", "Yüzde kuponlu sipariş oluşturulamadı", why(r1));
        else {
          const o = ord(O.cancel);
          ok(eq(o.coupon_discount, 100) && eq(o.total_amount, 900 + S1000), "Yüzde kupon siparişte", `indirim ${o.coupon_discount}, tutar ${o.total_amount} (beklenen 100 / ${900 + S1000})`);
          const uc = row(`SELECT c.used_count, (SELECT use_count FROM public.user_coupons u WHERE u.coupon_id = c.id AND u.user_id = ${lit(F.member.id)}) AS mine FROM public.coupons c WHERE c.code = ${lit(F.cP10)}`);
          ok(uc && uc.used_count === 1 && uc.mine === 1, "Kupon kullanımı sayıldı", `toplam ${uc?.used_count}, üyenin ${uc?.mine} (1/1 olmalı)`);
        }
        const r2 = await order([MAIN(1)], { couponCode: F.cF100 });
        O.del = r2.json?.orderId;
        if (!O.del) add("fail", "Sabit tutarlı kuponlu sipariş oluşturulamadı", why(r2));
        else ok(eq(ord(O.del).coupon_discount, 100), "Sabit tutarlı kupon siparişte", `indirim ${ord(O.del).coupon_discount} (100 olmalı)`);

        const v3 = await validate(F.cFS);
        ok(v3.status === 200 && v3.json?.free_shipping === true, "Ücretsiz kargo kuponu sepette", why(v3));
        const r3 = await order([MAIN(1)], { couponCode: F.cFS });
        O.expire = r3.json?.orderId;
        if (!O.expire) add("fail", "Ücretsiz kargo kuponlu sipariş oluşturulamadı", why(r3));
        else ok(eq(ord(O.expire).shipping_cost, 0) && eq(ord(O.expire).total_amount, 1000), "Ücretsiz kargo kuponu siparişte", `kargo ${ord(O.expire).shipping_cost}, tutar ${ord(O.expire).total_amount}`);

        // Geçersiz kuponlar: hem sepette hem DOĞRUDAN sipariş isteğinde reddedilmeli
        const bad = [
          [F.cMIN, "Alt limitin altında kupon", 400],
          [F.cEXP, "Süresi dolmuş kupon", 400],
          [F.cFUT, "Başlangıç tarihi gelmemiş kupon", 400],
          [F.cPER, "Başkasına ait kişiye özel kupon", 403],
          ["RGTYOKBOYLEKOD", "Olmayan kupon", 404],
        ];
        for (const [code, name, vStatus] of bad) {
          const v = await validate(code);
          ok(v.status === vStatus, `${name} sepette reddediliyor`, `${why(v)} (beklenen ${vStatus})`);
          const n0 = memberOrders();
          const r = await order([MAIN(1)], { couponCode: code });
          ok(r.status === 400 && memberOrders() === n0, `${name} siparişte reddediliyor`, `${why(r)} — sepeti atlayan doğrudan istekle kupon kullanılabiliyor`);
        }

        // Kişi başı limit: 1 kez kullanılır, ikincisi reddedilir
        const r5 = await order([MAIN(1)], { couponCode: F.cLIM });
        O.lim = r5.json?.orderId;
        ok(!!O.lim, "Kişi başı limitli kupon ilk kullanım", why(r5));
        const v6 = await validate(F.cLIM);
        ok(v6.status === 400, "Kişi başı limit dolunca sepette reddediliyor", why(v6));
        const r6 = await order([MAIN(1)], { couponCode: F.cLIM });
        ok(r6.status === 400, "Kişi başı limit dolunca siparişte reddediliyor", why(r6));
      });

      await part("Kupon kapsamı (marka / kategori) + birden çok kupon + tam iadede kupon geri", async () => {
        const mk = (sfx, o) => insert("coupons", {
          code: `RGT${RUN.toUpperCase()}${sfx}`, name: `REGRESYON-TEST ${sfx}`, type: "percentage", amount: 10,
          min_order_amount: 0, per_user_limit: 99, is_active: true, is_personal: false, auto_assign_on_signup: false, ...o,
        }) && `RGT${RUN.toUpperCase()}${sfx}`;
        const cOut = mk("KAPDIS", {});   // başka kategoride geçerli → bu sepette geçersiz
        const cIn = mk("KAPIC", {});     // ürünün kategorisinde geçerli
        const cFix = mk("YIG", { type: "fixed", amount: 100 });
        sql(`UPDATE public.coupons SET category_ids = ARRAY[gen_random_uuid()] WHERE code = ${lit(cOut)};
             UPDATE public.coupons SET category_ids = ARRAY[${lit(F.cat)}::uuid] WHERE code = ${lit(cIn)};`);
        const items = [{ product_id: F.prod, quantity: 1, price: 1000 }];
        const v = await api("/api/coupons/validate", { token: F.member.token, body: { codes: [cIn, cOut], cartTotal: 1000, items } });
        const res = Object.fromEntries((v.json?.results || []).map((r) => [r.code, r]));
        ok(res[cIn]?.ok === true && eq(res[cIn]?.discount_amount, 100) && res[cOut]?.ok === false,
          "Kapsamlı kupon: kendi kategorisinde geçerli, başka kategoride reddediliyor", `${why(v)} → ${JSON.stringify(v.json?.results || []).slice(0, 200)}`);
        const n0 = memberOrders();
        const rOut = await order([MAIN(1)], { couponCode: cOut });
        ok(rOut.status === 400 && memberOrders() === n0, "Kapsam dışı kupon siparişte reddediliyor", why(rOut));

        // İki kupon birlikte: %10 (100) + 100 TL = 200 indirim; her biri order_coupons'ta ayrı satır, ikisi de sayıldı
        const rS = await order([MAIN(1)], { couponCode: `${cIn},${cFix}` });
        const oid = rS.json?.orderId;
        if (!oid) return add("fail", "İki kuponlu sipariş oluşturulamadı", why(rS));
        const o = ord(oid);
        ok(eq(o.coupon_discount, 200) && eq(o.total_amount, 800 + S1000), "İki kupon birlikte uygulanıyor", `indirim ${o.coupon_discount}, tutar ${o.total_amount} (200 / ${800 + S1000} olmalı)`);
        const oc = num(`SELECT count(*) FROM public.order_coupons WHERE order_id = ${lit(oid)} AND counted`);
        const used = () => num(`SELECT coalesce(sum(used_count), 0) FROM public.coupons WHERE code IN (${lit(cIn)}, ${lit(cFix)})`);
        ok(oc === 2 && used() === 2, "Her kupon ayrı kaydedildi ve kullanımı sayıldı", `order_coupons ${oc}, kullanım ${used()} (2/2 olmalı)`);

        // Tam iade (ödenmiş sipariş iptali) → iki kupon da geri verilir
        await rest(`orders?id=eq.${oid}`, { token: F.admin.token, method: "PATCH", body: { payment_status: "paid", status: "processing", shipment_status: "preparing" } });
        const c = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: oid, method: "bank_transfer", confirmed: true, note: "regresyon", reason: "customer" } });
        const mine = num(`SELECT coalesce(sum(use_count), 0) FROM public.user_coupons u JOIN public.coupons c ON c.id = u.coupon_id WHERE u.user_id = ${lit(F.member.id)} AND c.code IN (${lit(cIn)}, ${lit(cFix)})`);
        ok(c.status === 200 && ord(oid).payment_status === "refunded" && used() === 0 && mine === 0,
          "Tam iadede kuponlar geri verildi", `${why(c)} → ödeme ${ord(oid).payment_status}, toplam kullanım ${used()}, üyenin ${mine} (0/0 olmalı)`);
      });

      await part("Misafir siparişi", async () => {
        const H = { "x-forwarded-for": F.ip };
        const guest = {
          email: `rgt-misafir-${RUN}@${DOMAIN}`, firstName: "Ayşe", lastName: "Deneme", phone: "5551234567",
          city: "İstanbul", district: "Kadıköy", addressDetail: "Moda Caddesi No 12 Daire 3",
        };
        const body = { items: [MAIN(1)], guest, paymentMethod: "bank_transfer", _hp: "", _t: 6000 };
        const r0 = await api("/api/orders/create", { headers: H, body: { ...body, _t: undefined } });
        ok(r0.status === 429, "Formsuz (bot) misafir siparişi reddediliyor", why(r0));
        const r = await api("/api/orders/create", { headers: H, body });
        O.guest = r.json?.orderId;
        if (!O.guest) return add("fail", "Misafir siparişi oluşturulamadı", why(r));
        ok(r.json?.isGuest === true, "Misafir olarak işaretlendi", JSON.stringify(r.json).slice(0, 120));
        // Misafir kupon kullanamaz (güvenlik taraması 2026-11-16): kişi başı sınır her yeni e-postayla sıfırlanıyordu.
        // Sepet zaten giriş istiyor; doğrudan sipariş isteği de reddedilmeli, hesap / sipariş açılmamalı.
        {
          const ce = `rgt-misafir-kupon-${RUN}@${DOMAIN}`;
          const ipC = `10.253.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`; // ayrı IP: misafir hız sınırından yemesin
          const rc = await api("/api/orders/create", { headers: { "x-forwarded-for": ipC }, body: { ...body, couponCode: F.cLIM, guest: { ...guest, email: ce } } });
          const made = num(`SELECT count(*) FROM auth.users WHERE email = ${lit(ce)}`);
          ok(rc.status === 401 && made === 0, "Misafir doğrudan istekle kupon kullanamıyor (hesap da açılmıyor)", `${why(rc)}, açılan hesap ${made}`);
        }
        // Sözleşme onayı (2026-11-12, MIG 20261180): kutu işaretsizse sipariş oluşmaz; onaylı siparişe an + IP + tarayıcı +
        // metnin sürümü yazılır, sürümün tam metni legal_text_versions'ta
        {
          const nG = () => num(`SELECT count(*) FROM public.orders o JOIN auth.users u ON u.id = o.user_id WHERE u.email = ${lit(guest.email)}`);
          const n0 = nG();
          const nt = await api("/api/orders/create", { headers: H, body: { ...body, termsAccepted: false } });
          const t = row(`SELECT o.terms_accepted_at IS NOT NULL AS at, o.terms_ip IS NOT NULL AS ip, v.slug, length(v.body) > 200 AS body
            FROM public.orders o LEFT JOIN public.legal_text_versions v ON v.hash = o.terms_version WHERE o.id = ${lit(O.guest)}`) || {};
          ok(nt.status === 400 && nt.json?.terms === true && nG() === n0 && t.at && t.ip && t.slug === "mesafeli-satis" && t.body,
            "Sözleşme onayı: işaretsizse sipariş oluşmuyor; onaylı siparişe onay anı, IP ve onaylanan metnin sürümü (tam metniyle) kaydediliyor",
            `${why(nt)} · sipariş sayısı ${n0}→${nG()} · kayıt ${JSON.stringify(t)}`);
          const ck = (await import("node:fs")).readFileSync(new URL("../../src/app/checkout/page.tsx", import.meta.url), "utf8");
          const iy = (await import("node:fs")).readFileSync(new URL("../../src/app/api/checkout/iyzico/initialize/route.ts", import.meta.url), "utf8");
          ok((ck.match(/termsAccepted: termsOk/g) || []).length === 2 && /data-terms-box/.test(ck) && /okudum, onaylıyorum/.test(ck) && /<StepConsentAsk stage="odeme" campaign=\{stepCampaign\}/.test(ck)
            && /if \(!termsAccepted\(body\)\)/.test(iy) && /recordTermsAcceptance\(supabase, order\.id, req\)/.test(iy),
            "Ödeme sayfası: zorunlu sözleşme kutusu (havale + kart), kampanya sorusu isteğe bağlı (2026-12-19: adım izin kartı); kart ödemesinde de onay isteniyor ve kaydediliyor", "kutu ya da kart akışı kontrolü eksik");
        }
        const s = await api(`/api/orders/summary?id=${O.guest}`, { method: "GET", headers: H });
        const sj = s.json || {};
        const sBad = [
          s.status !== 200 && why(s),
          sj.awaitingTransfer !== true && "havale bekliyor görünmüyor",
          !sj.bankInfo && "banka bilgisi yok",
          sj.isGuest !== true && "misafir sayılmadı (hesap aktivasyon kutusu çıkmaz — hesap şifreli görünüyor)",
          !eq(sj.total, 1000 + S1000) && `tutar ${sj.total} (beklenen ${1000 + S1000})`,
        ].filter(Boolean);
        ok(!sBad.length, "Sipariş sonucu sayfası verisi (havale bekliyor, banka bilgisi, aktivasyon)", sBad.join("; "));
        const e1 = await api("/api/checkout/email-check", { headers: H, body: { email: guest.email } });
        ok(e1.json?.exists === false && e1.json?.known === undefined, "Misafir e-postası tekrar siparişe açık (şifresiz hesap) ve “eski müşteri” bilgisi dışarı verilmiyor", `${JSON.stringify(e1.json)} — şifreli görünüyor ya da known döndü`);
        const r1b = await api("/api/orders/create", { headers: H, body });
        ok(r1b.status === 200, "Aynı misafir ikinci siparişi verebiliyor", why(r1b));
        const e2 = await api("/api/checkout/email-check", { headers: H, body: { email: F.member.email } });
        ok(e2.json?.exists === true, "Üye e-postasıyla misafir siparişinde giriş isteniyor", JSON.stringify(e2.json));
        const r2 = await api("/api/orders/create", { headers: H, body: { ...body, guest: { ...guest, email: F.member.email } } });
        ok(r2.status === 409, "Şifreli üyenin e-postasıyla misafir siparişi reddediliyor", why(r2));
        // 2026-11-12: e-posta doğrulanmadığından misafir siparişi MEVCUT hesabın profilini doldurmaz ve kampanya iznini
        // vermez (sahibinin "istemiyorum" kararı ezilmez); yalnız yeni açılan hesaba izin yazılır
        {
          const gid = one(`SELECT id FROM public.profiles WHERE email = ${lit(guest.email)}`);
          sql(`UPDATE public.profiles SET phone = NULL, marketing_consent = false, marketing_consent_at = now() WHERE id = ${lit(gid)}`);
          const r3 = await api("/api/orders/create", { headers: H, body: { ...body, marketingConsent: true, guest: { ...guest, firstName: "Başka", lastName: "Kişi", phone: "5559998877" } } });
          const pr = row(`SELECT first_name, phone, marketing_consent AS mc FROM public.profiles WHERE id = ${lit(gid)}`) || {};
          const ne = `rgt-misafir-yeni-${RUN}@${DOMAIN}`;
          const r4 = await api("/api/orders/create", { headers: H, body: { ...body, marketingConsent: true, guest: { ...guest, email: ne } } });
          const nmc = one(`SELECT marketing_consent FROM public.profiles WHERE email = ${lit(ne)}`);
          ok(r3.status === 200 && pr.first_name === "Ayşe" && pr.phone === null && pr.mc === false && r4.status === 200 && nmc === "t",
            "Misafir siparişi mevcut hesabın profiline ve kampanya kararına dokunmuyor; yeni açılan hesapta kampanya izni yazılıyor",
            `${why(r3)} · profil ${JSON.stringify(pr)} · yeni hesap ${why(r4)} izin ${nmc}`);
        }
      });

      await part("Yetki (üye / yönetici)", async () => {
        const a = await api("/api/admin/orders/action", { token: F.member.token, body: { action: "cancel", orderId: O.paid } });
        ok(a.status === 403, "Üye yönetici işlemi yapamıyor", why(a));
        const d = await api("/api/admin/orders/delete", { token: F.member.token, body: { orderId: O.paid } });
        ok(d.status === 403, "Üye sipariş silemiyor", why(d));
        if (O.guest) {
          const g = await rest(`orders?id=eq.${O.guest}&select=id`, { token: F.member.token });
          ok(Array.isArray(g.json) && g.json.length === 0, "Üye başkasının siparişini göremiyor", `HTTP ${g.status}, ${g.text.slice(0, 80)}`);
        }
        const mine = await rest(`orders?id=eq.${O.paid}&select=id`, { token: F.member.token });
        ok(Array.isArray(mine.json) && mine.json.length === 1, "Üye kendi siparişini görüyor", `HTTP ${mine.status}, ${mine.text.slice(0, 80)}`);
        const u = await rest(`orders?id=eq.${O.paid}`, { token: F.member.token, method: "PATCH", headers: { Prefer: "return=representation" }, body: { payment_status: "paid" } });
        ok(ord(O.paid).payment_status === "pending", "Üye kendi siparişini 'ödendi' yapamıyor", `HTTP ${u.status} — ödeme durumu ${ord(O.paid).payment_status}`);

        // Tarayıcıdan doğrudan veritabanı (güvenlik taraması 2026-11-16, MIG 20261190)
        // Manuel sipariş (kullanıcı 2026-11-16, MIG 20261194): yönetici müşterinin adresini görür ve ekler (önceden
        // yalnız kendi adresini görüyordu → Yeni Sipariş "adres bulunamadı" diyor, sipariş oluşmuyordu); üye başkasınınkini
        // göremez / ekleyemez. Telefon yapıştırınca baştaki 0 / +90 atılır; pencere kapanırken siparişsiz yeni müşteri silinebilir.
        {
          const adm = await rest(`user_addresses?user_id=eq.${F.member.id}&select=id`, { token: F.admin.token });
          const oth = await rest(`user_addresses?user_id=eq.${F.partner.id}&select=id`, { token: F.member.token });
          const insM = await rest("user_addresses", { token: F.member.token, method: "POST", headers: { Prefer: "return=minimal" },
            body: { user_id: F.partner.id, address_name: "REGRESYON-TEST", first_name: "x", last_name: "y", phone: "5550000009", address_detail: "x", district: "Kadıköy", city: "İstanbul" } });
          const insA = await rest("user_addresses", { token: F.admin.token, method: "POST", headers: { Prefer: "return=minimal" },
            body: { user_id: F.partner.id, address_name: "REGRESYON-TEST", first_name: "x", last_name: "y", phone: "5550000009", address_detail: "x", district: "Kadıköy", city: "İstanbul" } });
          const nTest = num(`SELECT count(*) FROM public.user_addresses WHERE address_name = 'REGRESYON-TEST'`);
          sql(`DELETE FROM public.user_addresses WHERE address_name = 'REGRESYON-TEST'`);
          ok(Array.isArray(adm.json) && adm.json.length >= 1 && Array.isArray(oth.json) && oth.json.length === 0 && insM.status >= 400 && insA.status < 300 && nTest === 1,
            "Yönetici müşterinin adresini görüyor ve ekleyebiliyor; üye başkasının adresini göremiyor / ekleyemiyor",
            `yönetici okuma ${adm.json?.length ?? adm.status}, üye başkasını okuma ${oth.json?.length ?? oth.status}, üye ekleme HTTP ${insM.status}, yönetici ekleme HTTP ${insA.status}`);
          const fs = await import("node:fs");
          const op = fs.readFileSync(new URL("../../src/app/admin/orders/page.tsx", import.meta.url), "utf8");
          const cc = fs.readFileSync(new URL("../../src/app/api/admin/customers/create/route.ts", import.meta.url), "utf8");
          const fn = /function trPhone\(v: string\): string \{([\s\S]*?)\n\}/.exec(op);
          let trPhone = null;
          try { trPhone = fn ? new Function("v", fn[1]) : null; } catch { trPhone = null; }
          const cases = [["05305119940", "5305119940"], ["+90 530 511 99 40", "5305119940"], ["905305119940", "5305119940"], ["530 511 99 40", "5305119940"], ["5305119940", "5305119940"]];
          const bad = trPhone ? cases.filter(([i, w]) => trPhone(i) !== w).map(([i, w]) => `${i} → ${trPhone(i)} (${w})`) : ["trPhone bulunamadı"];
          ok(bad.length === 0 && /phone: trPhone\(e\.target\.value\)/.test(op), "Yeni müşteri telefonu: yapıştırılan 0 / +90 atılıyor (10 hane)", bad.join("; ") || "telefon kutusu trPhone kullanmıyor");
          ok(/onOpenChange=\{\(o\) => \{ if \(!o\) closeCreate\(\); \}\}/.test(op) && /rpc\("admin_delete_members", \{ p_ids: \[cid\] \}\)/.test(op)
            && /async function addCustomerAddress\(\)/.test(op) && /auth\.admin\.deleteUser\(r\.userId\)/.test(cc),
            "Yeni Sipariş: adres yoksa pencerede eklenir, siparişsiz yeni müşteri kapanırken silinebilir, adres kaydı başarısızsa müşteri geri alınır",
            "orders/page.tsx ya da customers/create geri alma / adres ekleme satırları eksik");
        }
        // a) Fiyat / eşleştirme fonksiyonları yalnız yöneticiye (eski kontrol SECURITY DEFINER içinde current_user'a
        //    bakıyordu → hiç reddetmiyordu). Boş değişiklik listesi: açık olsa bile hiçbir fiyat değişmez.
        {
          const pm = await rest("rpc/apply_price_changes", { token: F.member.token, method: "POST", body: { p_changes: [], p_source: "regresyon" } });
          const pa = await rest("rpc/apply_price_changes", { token: F.admin.token, method: "POST", body: { p_changes: [], p_source: "regresyon" } });
          ok(pm.status >= 400 && pa.status === 200, "Üye fiyat değiştirme fonksiyonunu çağıramıyor, yönetici çağırabiliyor", `üye HTTP ${pm.status}, yönetici HTTP ${pa.status}`);
          const rm = await rest("rpc/rematch_order_items", { token: F.member.token, method: "POST", body: {} });
          ok(rm.status >= 400, "Üye aktarılan sipariş eşleştirmesini çalıştıramıyor", `HTTP ${rm.status}`);
        }
        // b) Üye kendine satış ortaklığı kaydı (kredi bakiyesiyle) açamıyor — başvuru yalnız sunucudan
        {
          const code = `RGT${RUN.toUpperCase()}KREDI`;
          const ins = await rest("affiliate_profiles", { token: F.member.token, method: "POST", headers: { Prefer: "return=minimal" },
            body: { user_id: F.member.id, code, status: "active", commission_rate: 50, credit_balance: 99999 } });
          const made = num(`SELECT count(*) FROM public.affiliate_profiles WHERE code = ${lit(code)}`);
          if (made) sql(`DELETE FROM public.affiliate_profiles WHERE code = ${lit(code)}`);
          ok(ins.status >= 400 && made === 0, "Üye tarayıcıdan kendine satış ortaklığı / kredi kaydı açamıyor", `HTTP ${ins.status}, açılan kayıt ${made}`);
        }
        // c) Yorum: üye yalnız KENDİ siparişine ONAYSIZ yorum ekler; onaylı ekleyemez, başkasının siparişine ekleyemez,
        //    eklediği yorumu "onaylı" yapamaz
        {
          const rv = (order_id, extra = {}) => rest("order_reviews", { token: F.member.token, method: "POST", headers: { Prefer: "return=minimal" },
            body: { order_id, user_id: F.member.id, rating_shipping: 5, rating_quality: 5, rating_communication: 5, comment: "REGRESYON-TEST yorum", ...extra } });
          const cnt = () => num(`SELECT count(*) FROM public.order_reviews WHERE user_id = ${lit(F.member.id)} AND comment = 'REGRESYON-TEST yorum'`);
          const approved = await rv(O.paid, { is_approved: true });
          const nApproved = cnt();
          sql(`DELETE FROM public.order_reviews WHERE user_id = ${lit(F.member.id)} AND comment = 'REGRESYON-TEST yorum'`);
          const other = O.guest ? await rv(O.guest) : { status: 403 };
          const nOther = cnt();
          sql(`DELETE FROM public.order_reviews WHERE user_id = ${lit(F.member.id)} AND comment = 'REGRESYON-TEST yorum'`);
          const own = await rv(O.paid);
          const pat = await rest(`order_reviews?order_id=eq.${O.paid}&user_id=eq.${F.member.id}`, { token: F.member.token, method: "PATCH", headers: { Prefer: "return=minimal" }, body: { is_approved: true } });
          const st = one(`SELECT string_agg(is_approved::text, ',') FROM public.order_reviews WHERE user_id = ${lit(F.member.id)} AND comment = 'REGRESYON-TEST yorum'`);
          sql(`DELETE FROM public.order_reviews WHERE user_id = ${lit(F.member.id)} AND comment = 'REGRESYON-TEST yorum'`);
          ok(approved.status >= 400 && nApproved === 0 && other.status >= 400 && nOther === 0 && own.status < 300 && st === "false",
            "Yorum: üye yalnız kendi siparişine onaysız yorum ekliyor; onaylı / başkasının siparişine ekleyemiyor, onaylı yapamıyor",
            `onaylı ekleme HTTP ${approved.status} (${nApproved}), başkasının siparişi HTTP ${other.status} (${nOther}), kendi siparişi HTTP ${own.status}, onaylı yapma HTTP ${pat.status} → onay ${st}`);
        }
      });

      // SİTE İÇERİĞİ + YORUM GÖRSELİ (güvenlik 2026-11-16, MIG 20261191): site_content'e yalnız yönetici yazar; yorum görseli
      // yalnız sunucudan (/api/review-images: 5 MB, gerçek görsel türü, 24 saatte 20), yorum başına en çok 5 görsel ve
      // yalnız üyenin kendi yorum klasöründen adres
      await part("Site içeriği ve yorum görseli: üye yapamıyor", async () => {
        const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY || "", ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
        const folder = `reviews/${F.member.id}`;
        const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
        const up = async (token, buf, name = "a.png", type = "image/png") => {
          const fd = new FormData();
          fd.append("file", new Blob([buf], { type }), name);
          try {
            const r = await fetch(`${t.APP}/api/review-images`, { method: "POST", body: fd, headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(30000) });
            return { status: r.status, json: await r.json().catch(() => null) };
          } catch (e) { return { status: 0, json: { error: String(e?.message || e) } }; }
        };
        const clearFolder = async () => {
          const l = await fetch(`${t.SB_URL}/storage/v1/object/list/product-images`, { method: "POST", headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
            body: JSON.stringify({ prefix: `${folder}/`, limit: 1000 }) }).then((r) => r.json()).catch(() => []);
          const names = (Array.isArray(l) ? l : []).map((o) => `${folder}/${o.name}`);
          if (names.length) await fetch(`${t.SB_URL}/storage/v1/object/product-images`, { method: "DELETE", headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: names }) }).catch(() => {});
        };
        try {
          // site_content: üye yazamaz, yönetici yazar
          const key = `rgt-${RUN}`;
          const sc = (token) => rest("site_content", { token, method: "POST", headers: { Prefer: "return=minimal" }, body: { page: "regresyon", section: "test", key, value: "<script>regresyon</script>" } });
          const scM = await sc(F.member.token);
          const nM = num(`SELECT count(*) FROM public.site_content WHERE key = ${lit(key)}`);
          const scA = await sc(F.admin.token);
          const nA = num(`SELECT count(*) FROM public.site_content WHERE key = ${lit(key)}`);
          sql(`DELETE FROM public.site_content WHERE key = ${lit(key)}`);
          ok(scM.status >= 400 && nM === 0 && scA.status < 300 && nA === 1, "Site içeriğine (site_content) üye yazamıyor, yönetici yazabiliyor", `üye HTTP ${scM.status} (${nM}), yönetici HTTP ${scA.status} (${nA})`);

          // Depoya doğrudan yükleme kapalı (üye kendi yorum klasörüne bile)
          const direct = await fetch(`${t.SB_URL}/storage/v1/object/product-images/${folder}/dogrudan.png`, { method: "POST",
            headers: { apikey: ANON, Authorization: `Bearer ${F.member.token}`, "Content-Type": "image/png" }, body: PNG }).then((r) => r.status).catch(() => 0);
          ok(direct >= 400, "Üye depoya doğrudan görsel yükleyemiyor (yalnız sunucu ucundan)", `HTTP ${direct}`);

          // Sunucu ucu: girişsiz 401, görsel olmayan dosya 400 (adı .png olsa da), 5 MB üstü 413, gerçek görsel 200
          const anon = await up(null, PNG);
          const fake = await up(F.member.token, Buffer.from("<html><script>alert(1)</script></html>"), "x.png", "image/png");
          const big = await up(F.member.token, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), "b.png");
          const good = await up(F.member.token, PNG);
          ok(anon.status === 401 && fake.status === 400 && big.status === 413 && good.status === 200 && String(good.json?.url || "").includes(`/product-images/${folder}/`),
            "Yorum görseli: girişsiz 401, görsel olmayan dosya 400, 5 MB üstü 413, gerçek görsel yükleniyor",
            `girişsiz ${anon.status}, sahte ${fake.status}, büyük ${big.status}, gerçek ${good.status} ${good.json?.url || good.json?.error || ""}`);

          // Günlük sınır: 24 saatte 20 görsel (1 tanesi yukarıda yüklendi)
          let last = null;
          for (let i = 0; i < 20; i++) { last = await up(F.member.token, PNG); if (last.status !== 200) break; }
          ok(last?.status === 429, "Yorum görseli: üye başına 24 saatte en çok 20 görsel", `21. yükleme HTTP ${last?.status} ${last?.json?.error || ""}`);

          // Yorum kaydı: en çok 5 görsel, yalnız kendi yorum klasöründen adres
          const base = `${t.SB_URL}/storage/v1/object/public/product-images/${folder}/`;
          const rv = (images) => rest("order_reviews", { token: F.member.token, method: "POST", headers: { Prefer: "return=minimal" },
            body: { order_id: O.paid, user_id: F.member.id, rating_shipping: 5, rating_quality: 5, rating_communication: 5, comment: "REGRESYON-TEST görsel", images } });
          const del = () => sql(`DELETE FROM public.order_reviews WHERE user_id = ${lit(F.member.id)} AND comment = 'REGRESYON-TEST görsel'`);
          const ext = await rv(["https://ornek.example/kotu.png"]); del();
          const other = await rv([`${t.SB_URL}/storage/v1/object/public/product-images/reviews/00000000-0000-0000-0000-000000000000/x.png`]); del();
          const six = await rv([1, 2, 3, 4, 5, 6].map((i) => `${base}${i}.png`)); del();
          const five = await rv([1, 2, 3, 4, 5].map((i) => `${base}${i}.png`)); del();
          ok(ext.status >= 400 && other.status >= 400 && six.status >= 400 && five.status < 300,
            "Yorum: dış adres / başkasının klasörü / 6 görsel reddediliyor, kendi klasöründen 5 görsel kabul",
            `dış ${ext.status}, başkası ${other.status}, 6 görsel ${six.status}, 5 görsel ${five.status}`);
        } finally {
          await clearFolder();
        }
        // Hesabım › Yorum yap görselleri sunucu ucundan yüklüyor (depoya doğrudan değil)
        const acc = (await import("node:fs")).readFileSync(new URL("../../src/app/account/page.tsx", import.meta.url), "utf8");
        ok(/fetch\("\/api\/review-images"/.test(acc) && !/storage\s*\.from\("product-images"\)\s*\.upload\(/.test(acc),
          "Hesabım › Yorum yap görselleri sunucu ucundan yüklüyor", "account/page.tsx depoya doğrudan yüklüyor");
      });

      await part("Ödeme onayı, iade, iptal", async () => {
        if (!O.paid || !O.cancel) return add("fail", "Önceki adımda sipariş oluşmadı", "bu bölüm denenemedi");
        // Ödenmemiş siparişi iptal → stok geri, ödeme "başarısız", fatura "gerekmiyor"
        let s0 = stock();
        // İptal nedeni zorunlu (2026-11-06); "Diğer"de müşteriye not zorunlu
        const nr = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: O.cancel, note: "regresyon" } });
        const no = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: O.cancel, note: "regresyon", reason: "other" } });
        ok(nr.status === 400 && no.status === 400 && ord(O.cancel).status !== "cancelled", "İptal nedeni seçilmeden (ve “Diğer”de not yazılmadan) iptal edilmiyor", `${why(nr)} / ${why(no)}`);
        const c = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: O.cancel, note: "regresyon", reason: "stock", customer_note: "REGRESYON-TEST not" } });
        const oc = ord(O.cancel);
        ok(one(`SELECT cancel_reason || '|' || cancel_customer_note FROM public.orders WHERE id = ${lit(O.cancel)}`) === "stock|REGRESYON-TEST not"
          && num(`SELECT count(*) FROM public.order_events WHERE order_id = ${lit(O.cancel)} AND note LIKE '%İptal nedeni: Stokta kalmadı%'`) >= 1,
          "İptal nedeni ve müşteriye not siparişe kaydedildi, notlara yazıldı");
        ok(c.status === 200 && oc.status === "cancelled" && oc.payment_status === "failed" && oc.invoice_status === "not_required" && oc.shipment_status === "cancelled",
          "Ödenmemiş sipariş iptali", `${why(c)} → ${oc.status}/${oc.payment_status}/${oc.shipment_status}/${oc.invoice_status}`);
        ok(stock() === s0 + 1, "İptalde stok geri eklendi", `stok ${s0} → ${stock()}`);

        // Yönetici "Ödendi" (admin paneli tarayıcıdan doğrudan günceller → RLS yönetici yetkisi)
        const p = await rest(`orders?id=eq.${O.paid}`, {
          token: F.admin.token, method: "PATCH", headers: { Prefer: "return=representation" },
          body: { payment_status: "paid", status: "processing", shipment_status: "preparing" },
        });
        ok(p.status < 300 && ord(O.paid).payment_status === "paid", "Yönetici ödemeyi onaylayabiliyor", `HTTP ${p.status} ${p.text.slice(0, 100)}`);
        const role = num(`SELECT count(*) FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = ${lit(F.member.id)} AND r.slug = 'musteri'`);
        ok(role === 1, "Ödenen siparişle üye 'Müşteri' rolü aldı", "refresh_member_auto_tags tetikleyicisi çalışmadı");
        // Barefoot Gurusu (topluluk katmanları 2026-11-11): kendi ödenmiş siparişi var + iş ortağı olarak başkasına ödenmiş satış
        {
          const isGuru = () => num(`SELECT count(*) FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = ${lit(F.member.id)} AND r.slug = 'guru'`);
          const g0 = isGuru();
          const myAff = one(`SELECT id FROM public.affiliate_profiles WHERE code = ${lit(F.affSelf)}`);
          insert("orders", { channel: "site", user_id: F.admin.id, affiliate_id: myAff, status: "processing", payment_status: "paid",
            shipment_status: "preparing", invoice_status: "pending", total_amount: 100, shipping_address: "{}" });
          ok(g0 === 0 && isGuru() === 1, "Barefoot Gurusu: siparişi olan iş ortağı ilk satışıyla Guru oldu (satıştan önce değildi)", `önce ${g0}, sonra ${isGuru()}`);
          ok(num(`SELECT count(*) FROM public.roles WHERE (slug, name) IN (('musteri', 'Barefoot Meraklısı'), ('mudavim', 'Barefoot Tutkunu'), ('guru', 'Barefoot Gurusu')) OR (slug = 'guru' AND level = 4)`) === 3
            && num(`SELECT level FROM public.roles WHERE slug = 'guru'`) === 4, "Topluluk katmanları: Meraklı / Tutkun / Guru (seviye 4) adları");
        }

        // Sıra kuralı: ürün geri gelmeden (ve iptal olmadan) tek başına ücret iadesi yapılamaz
        const r2 = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "refund", orderId: O.paid, amount: 100, method: "bank_transfer", confirmed: true, note: "regresyon" } });
        const o2 = ord(O.paid);
        ok(r2.status === 400 && o2.payment_status === "paid" && eq(o2.refunded_amount || 0, 0), "Ürün gelmeden tek başına ücret iadesi yapılamıyor", `${why(r2)} → ${o2.payment_status}, iade ${o2.refunded_amount}`);

        // Ödenmiş siparişi iptal → kalan tutar iade, stok geri
        s0 = stock();
        const c2 = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: O.paid, method: "bank_transfer", confirmed: true, note: "regresyon", reason: "customer" } });
        const o3 = ord(O.paid);
        ok(c2.status === 200 && o3.status === "cancelled" && o3.payment_status === "refunded" && eq(o3.refunded_amount, o3.total_amount),
          "Ödenmiş sipariş iptali (kalan tutar iade)", `${why(c2)} → ${o3.status}/${o3.payment_status}, iade ${o3.refunded_amount}/${o3.total_amount}`);
        ok(stock() === s0 + 1, "Ödenmiş sipariş iptalinde stok geri eklendi", `stok ${s0} → ${stock()}`);
        const again = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: O.paid, method: "bank_transfer", confirmed: true } });
        ok(again.status === 400, "İptal edilmiş sipariş tekrar iptal edilemiyor", why(again));
        // Panel: iptal edilmiş siparişin ödeme / sevkiyatı geri açılamaz (2026-11-08: "Bekliyor" yapılınca çelişki kalıyordu)
        const pg = (await import("node:fs")).readFileSync(new URL("../../src/app/admin/orders/page.tsx", import.meta.url), "utf8");
        ok(/if \(cancelledLock\(o, v === "cancelled"\)\) return;/.test(pg) && /if \(cancelledLock\(o, v === "failed"/.test(pg),
          "İptal edilmiş siparişin ödeme / sevkiyat durumu panelde geri açılamıyor (yalnız İptal / Alınmadı seçilebilir)");
      });

      await part("Kargo → teslim → iade al", async () => {
        const r = await order([MAIN(1)]);
        O.ret = r.json?.orderId;
        if (!O.ret) return add("fail", "İade senaryosu için sipariş oluşturulamadı", why(r));
        const patch = (body) => rest(`orders?id=eq.${O.ret}`, { token: F.admin.token, method: "PATCH", headers: { Prefer: "return=representation" }, body });
        await patch({ payment_status: "paid", status: "processing", shipment_status: "preparing" });
        const sh = await patch({ shipment_status: "shipped" });
        ok(sh.status < 300 && ord(O.ret).shipment_status === "shipped", "Yönetici 'Kargoya Verildi (elle)' yapabiliyor", `HTTP ${sh.status} → ${ord(O.ret).shipment_status}`);
        const c = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: O.ret, method: "bank_transfer", confirmed: true } });
        ok(c.status === 400 && ord(O.ret).status !== "cancelled", "Kargolanmış sipariş iptal edilemiyor ('İade al' kullanılmalı)", why(c));
        ok(ord(O.ret).payment_status === "paid" && eq(ord(O.ret).refunded_amount || 0, 0), "Reddedilen iptal parayı iade etmiyor",
          `ödeme ${ord(O.ret).payment_status}, iade ${ord(O.ret).refunded_amount} — iptal reddedildiği halde ücret iadesi kaydedildi (iyzico'da para gerçekten iade edilir)`);
        await patch({ shipment_status: "delivered" });
        ok(ord(O.ret).shipment_status === "delivered", "Yönetici 'Teslim Edildi' yapabiliyor", ord(O.ret).shipment_status);

        if (O.lim) {
          const early = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "return", orderId: O.lim, items: [] } });
          ok(early.status === 400, "Kargolanmamış siparişte 'İade al' reddediliyor", why(early));
        }
        const item = row(`SELECT id FROM public.order_items WHERE order_id = ${lit(O.ret)}`);
        const s0 = stock();
        const total = Number(ord(O.ret).total_amount);
        // Faturası kesilmiş + kapalı sipariş (ör. eski siteden "tamamlandı" aktarılmış) → iade işlenince yeniden açılır,
        // "İade faturasını da kestim" işaretliyse iade faturası kaydedilir
        await patch({ invoice_status: "invoiced" });
        sql(`UPDATE public.orders SET is_closed = true, closed_at = now() WHERE id = ${lit(O.ret)}`);
        const rr = await api("/api/admin/orders/action", {
          token: F.admin.token,
          body: { action: "return", orderId: O.ret, items: [{ item_id: item?.id, qty: 1, restock: true }], note: "regresyon", refund: { amount: 1000, method: "bank_transfer" }, confirmed: true, return_invoiced: true },
        });
        const o = ord(O.ret);
        ok(o.invoice_status === "return_invoiced", "\"İade faturasını da kestim\" → fatura: iade faturası kesildi", `fatura ${o.invoice_status}`);
        ok(one(`SELECT is_closed FROM public.orders WHERE id = ${lit(O.ret)}`) === "f", "Kapalı siparişe iade işlenince sipariş yeniden açılıyor (panoda görünür)", "is_closed hâlâ true");
        ok(rr.status === 200 && o.shipment_status === "returned", "İade al → kargo durumu 'İade geldi'", `${why(rr)} → ${o.shipment_status}`);
        ok(stock() === s0 + 1, "İade gelen sağlam ürün stoğa eklendi", `stok ${s0} → ${stock()}`);
        const wantPay = total > 1000 ? "partial_refund" : "refunded";
        ok(eq(o.refunded_amount, 1000) && o.payment_status === wantPay, "İadeyle birlikte ücret iadesi kaydedildi", `iade ${o.refunded_amount}, ödeme ${o.payment_status} (beklenen 1000 / ${wantPay})`);
        const ri = row(`SELECT restocked_qty FROM public.order_items WHERE id = ${lit(item?.id)}`);
        ok(ri && Number(ri.restocked_qty) === 1, "Kalemde stoğa eklenen adet işlendi", JSON.stringify(ri));
        const twice = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "return", orderId: O.ret, items: [{ item_id: item?.id, qty: 1, restock: true }] } });
        ok(stock() === s0 + 1, "Aynı ürün iki kez stoğa eklenmiyor", `${why(twice)}; stok ${s0 + 1} → ${stock()}`);
        // İade geldikten sonra kalan tutar (kargo) ayrıca iade edilebilir; onay kutusu şart
        const remain = Math.round((Number(ord(O.ret).total_amount) - Number(ord(O.ret).refunded_amount || 0)) * 100) / 100;
        if (remain > 0) {
          const nc = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "refund", orderId: O.ret, amount: remain, method: "bank_transfer" } });
          ok(nc.status === 400, "Onay kutusu işaretlenmeden iade kaydedilmiyor", why(nc));
          const rf = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "refund", orderId: O.ret, amount: remain, method: "bank_transfer", confirmed: true, note: "regresyon kargo" } });
          ok(rf.status === 200 && ord(O.ret).payment_status === "refunded", "İade gelen siparişte kalan tutar iade edilebiliyor", `${why(rf)} → ${ord(O.ret).payment_status}`);
        }
      });

      await part("Satış sonrası: oldu / değişim / iade", async () => {
        // Müşteri bağlantısının imzası (src/lib/after-sale.ts ile aynı kural)
        const asTok = (id) => `${id}.${createHmac("sha256", `after-sale:${process.env.SUPABASE_SERVICE_ROLE_KEY || ""}`).update(id).digest("base64url").slice(0, 32)}`;
        const caseOf = (id) => row(`SELECT * FROM public.order_cases WHERE order_id = ${lit(id)} ORDER BY created_at DESC LIMIT 1`);
        const adminCase = (orderId, body) => api("/api/admin/orders/case", { token: F.admin.token, body: { orderId, ...body } });
        const cust = (orderId, body) => api("/api/after-sale", { body: { r: asTok(orderId), ...body } });
        const stock2 = () => num(`SELECT stock FROM public.product_variants WHERE id = ${lit(F.var2)}`);
        // Teslim edilmiş site siparişi (yönetici panelinin yaptığı gibi tarayıcıdan durum güncellemesi)
        const delivered = async () => {
          const r = await order([MAIN(1)]);
          const id = r.json?.orderId;
          if (!id) throw new Error(`sipariş oluşturulamadı: ${why(r)}`);
          const patch = (b) => rest(`orders?id=eq.${id}`, { token: F.admin.token, method: "PATCH", headers: { Prefer: "return=minimal" }, body: b });
          await patch({ payment_status: "paid", status: "processing", shipment_status: "preparing" });
          await patch({ shipment_status: "shipped" });
          await patch({ shipment_status: "delivered" });
          return id;
        };

        // Teslim edilmemiş sipariş → cevap verilemez
        const pend = await order([MAIN(1)]);
        if (pend.json?.orderId) {
          const n0 = await cust(pend.json.orderId, { action: "ok" });
          ok(n0.status === 400, "Teslim edilmemiş siparişte 'oldu' denemiyor", why(n0));
        }
        // Deneme süreci yalnız ayakkabıda (kullanıcı 2026-11-30, MIG 20261213): yalnız YeriHisset ürünü olan sipariş teslimde
        // "deniyor" olmaz → "oldu mu?" kutusu / hatırlatma / 14 gün takibi yok; Dodura / Attipas / markasız ürün varsa olur
        if (pend.json?.orderId) {
          const pid = lit(pend.json.orderId);
          const tr = sql(`BEGIN;
            UPDATE public.orders SET payment_status = 'paid', shipment_status = 'delivered' WHERE id = ${pid};
            SELECT 'ayakkabi:' || coalesce(fit_status, '-') FROM public.orders WHERE id = ${pid};
            ROLLBACK;
            BEGIN;
            UPDATE public.products SET brand_id = (SELECT id FROM public.brands WHERE slug = 'yerihisset')
              WHERE id IN (SELECT product_id FROM public.order_items WHERE order_id = ${pid});
            UPDATE public.orders SET payment_status = 'paid', shipment_status = 'delivered' WHERE id = ${pid};
            SELECT 'yerihisset:' || coalesce(fit_status, '-') FROM public.orders WHERE id = ${pid};
            ROLLBACK;`).flat().map(String).filter((x) => /^(ayakkabi|yerihisset):/.test(x));
          ok(tr.includes("ayakkabi:trial") && tr.includes("yerihisset:-"), "Teslimde “oldu mu?” süreci yalnız ayakkabıda (yalnız YeriHisset ürünü olan siparişte başlamaz)", tr.join(" / "));
          // İlgi etiketleri her siparişten (kullanıcı 2026-12-01, MIG 20261215): ödenmemiş siparişin sahibine Kategori etiketi
          const nTag = Number(sql(`SELECT count(*) FROM public.user_tags ut
            JOIN public.member_tag_options mo ON mo.id = ut.tag_option_id JOIN public.member_tag_groups mg ON mg.id = mo.group_id
            WHERE mg.name = 'Kategori' AND ut.user_id = (SELECT user_id FROM public.orders WHERE id = ${pid})`).flat()[0] || 0);
          ok(nTag > 0, "Ödenmemiş siparişte de ilgi etiketi (Kategori / Marka / Numara) veriliyor", `${nTag} kategori etiketi`);
          const nt = (await import("node:fs")).readFileSync(new URL("../../src/lib/notifications.ts", import.meta.url), "utf8");
          ok(/order\.fit_status === "trial"[^\n]*fitBoxHtml\(order\.id\) : returnLineHtml\(order\.id\)/.test(nt) && /delivered_at, fit_status,/.test(nt),
            "Teslim e-postası: ayakkabıda “oldu mu?” kutusu, yalnız YeriHisset ürününde kısa iade / değişim satırı", "notifications.ts kuralı yok");
        }

        // ── Oldu ──
        const A = await delivered();
        const oa = ord(A);
        ok(oa.fit_status === "trial" && !!oa.delivered_at, "Teslim edilince 'müşteri deniyor' + teslim tarihi", `${oa.fit_status} / ${oa.delivered_at}`);
        const g = await api(`/api/after-sale?r=${encodeURIComponent(asTok(A))}`, { method: "GET" });
        ok(g.status === 200 && g.json?.canAnswer === true && g.json?.items?.length === 1, "Müşteri sayfası açılıyor (imzalı bağlantı)", `${why(g)} ${JSON.stringify(g.json || {}).slice(0, 120)}`);
        const bad = await api(`/api/after-sale?r=${encodeURIComponent(asTok(A).slice(0, -2) + "xx")}`, { method: "GET" });
        ok(bad.status === 400, "Değiştirilmiş bağlantı reddediliyor", why(bad));
        const mine = await api(`/api/after-sale?order=${A}`, { method: "GET", token: F.member.token });
        const notMine = await api(`/api/after-sale?order=${A}`, { method: "GET", token: F.admin.token });
        ok(mine.status === 200 && notMine.status === 400, "Hesabım'dan yalnız kendi siparişi açılıyor", `${why(mine)} / ${why(notMine)}`);
        const k = await cust(A, { action: "ok" });
        ok(k.status === 200 && ord(A).fit_status === "ok", "Müşteri 'oldu' dedi → fatura sırası", `${why(k)} → ${ord(A).fit_status}`);
        const k2 = await cust(A, { action: "ok" });
        ok(k2.status === 400, "Cevap ikinci kez verilemiyor", why(k2));
        // "Oldu" → fatura kendiliğinden kesilir; ama test siparişinde Paraşüt'te GERÇEK fatura kesilmemeli
        await new Promise((res) => setTimeout(res, 1500));
        ok(one(`SELECT parasut_invoice_id IS NULL AND parasut_status IS NULL FROM public.orders WHERE id = ${lit(A)}`) === "t",
          "Test siparişinde otomatik fatura kesilmiyor (Paraşüt'e gitmiyor)", "test siparişi Paraşüt'e gönderildi!");

        // ── Değişim döngüsü ──
        const B = await delivered();
        const itB = row(`SELECT id FROM public.order_items WHERE order_id = ${lit(B)} AND unit_price > 0`);
        // 2026-12-20 (değişimde insan katmanı): müşteri numara seçmez — "Olmadı" (sorun + iletişim yolu) → yönetici konuşup
        // "Değişim başlat" (op start). Numara seçerek değişim müşteri bağlantısında reddedilir (yalnız "müşteri adına").
        const exOld = await cust(B, { action: "exchange", reason: "small", items: [{ order_item_id: itB.id, variant_id: F.var2 }] });
        const tk = await cust(B, { action: "talk", item: itB.id, reason: "small", contact: "whatsapp", note: "regresyon" });
        ok(exOld.status === 400 && tk.status === 200 && caseOf(B)?.status === "talk" && caseOf(B)?.contact_pref === "whatsapp" && ord(B).fit_status === "exchange",
          "Müşteri “Olmadı” dedi → talep “müşteriyle konuş” (numara seçerek değişim reddedildi)", `${why(exOld)} / ${why(tk)} → ${caseOf(B)?.status}`);
        const stM = await api("/api/admin/orders/case", { token: F.member.token, body: { orderId: B, op: "start", item: itB.id, variant_id: F.var2 } });
        const ex = await adminCase(B, { op: "start", item: itB.id, variant_id: F.var2 });
        ok(stM.status === 403 && ex.status === 200 && caseOf(B)?.status === "requested" && caseOf(B)?.items?.[0]?.want_variant_id === F.var2, "Yönetici “Değişim başlat” → talep gönderilecek (üye yapamıyor)", `${why(stM)} / ${why(ex)} → ${caseOf(B)?.status}`);
        const ex2 = await cust(B, { action: "return", items: [itB.id], method: "surat" });
        ok(ex2.status === 400, "Açık talep varken ikinci talep açılamıyor", why(ex2));
        const mem = await api("/api/admin/orders/case", { token: F.member.token, body: { orderId: B, op: "fit_ok" } });
        ok(mem.status === 403, "Üye yönetici talep işlemi yapamıyor", why(mem));
        const s2 = stock2();
        const sh = await adminCase(B, { op: "ship_alt", tracking: "RGT-TAKIP-1" });
        const altItem = row(`SELECT id, unit_price FROM public.order_items WHERE order_id = ${lit(B)} AND exchange_of = ${lit(itB.id)}`);
        ok(sh.status === 200 && caseOf(B)?.status === "alt_shipped" && !!altItem && stock2() === s2 - 1, "Alternatif gönderildi (siparişe eklendi, stoğu düştü)", `${why(sh)} → ${caseOf(B)?.status}, stok ${s2} → ${stock2()}`);
        ok(altItem && eq(altItem.unit_price, 1000) && eq(ord(B).total_amount, 1000 + S1000), "Alternatif ek ücret yaratmıyor (tutar aynı)", `kalem ${altItem?.unit_price}, tutar ${ord(B).total_amount}`);
        const ad = await adminCase(B, { op: "alt_delivered" });
        ok(ad.status === 200 && caseOf(B)?.status === "alt_delivered", "Alternatif teslim edildi (ertesi gün “müşteriye ulaş” işi; otomatik e-posta yok)", why(ad));
        const kp = await cust(B, { action: "keep", keep_item_id: altItem?.id, method: "surat" });
        ok(kp.status === 200 && caseOf(B)?.status === "keep_chosen" && caseOf(B)?.keep_item_id === altItem?.id, "Müşteri tuttuğunu seçti", `${why(kp)} → ${caseOf(B)?.status}`);
        const lb = await adminCase(B, { op: "send_label", method: "surat", code: "RGT123" });
        ok(lb.status === 200 && caseOf(B)?.status === "label_sent" && caseOf(B)?.return_code === "RGT123", "Geri gönderim kodu gönderildi", why(lb));
        const s1 = stock();
        const rb = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "return", orderId: B, items: [{ item_id: itB.id, qty: 1, restock: true }], note: "regresyon değişim" } });
        const cB = caseOf(B);
        ok(rb.status === 200 && cB?.status === "resolved" && !!cB?.closed_at && ord(B).fit_status === "ok", "Tutulmayan ürün geldi → değişim tamam, sipariş 'oldu'", `${why(rb)} → ${cB?.status}, ${ord(B).fit_status}`);
        ok(stock() === s1 + 1 && ord(B).shipment_status === "delivered" && Number(ord(B).refunded_amount || 0) === 0, "Değişimde geri gelen stoğa eklendi, para iadesi yok", `stok ${s1} → ${stock()}, kargo ${ord(B).shipment_status}, iade ${ord(B).refunded_amount}`);
        await new Promise((res) => setTimeout(res, 1500));
        ok(one(`SELECT parasut_invoice_id IS NULL AND parasut_status IS NULL FROM public.orders WHERE id = ${lit(B)}`) === "t",
          "Değişim tamamlanınca test siparişi Paraşüt'e gitmiyor", "test siparişi Paraşüt'e gönderildi!");

        // ── Değişimde başka renk (kullanıcı 2026-11-20): müşteri 45 Beyaz-Turuncu yerine 44 Beyaz-Beyaz istedi; sistem
        //    yalnız aynı rengi sunuyordu. Yönetici talep kutusunda "Değiştir" ile gönderilecek ürünü değiştirebilir. ──
        const P2 = insert("products", { title: "REGRESYON-TEST Ayakkabı (Beyaz)", slug: `regresyon-test-urun-beyaz-${RUN}`, price: 1000, stock: 0, is_active: false, category_id: F.cat });
        const V3 = insert("product_variants", { product_id: P2, price: 1000, stock: 3, is_active: true });
        const E = await delivered();
        const itE = row(`SELECT id FROM public.order_items WHERE order_id = ${lit(E)} AND unit_price > 0`);
        await cust(E, { action: "talk", item: itE.id, reason: "big", contact: "phone" });
        await adminCase(E, { op: "start", item: itE.id, variant_id: F.var2 });
        const opE = await adminCase(E, { op: "options", item: itE.id });
        ok(opE.status === 200 && Array.isArray(opE.json?.colors) && Array.isArray(opE.json?.same), "Değişim seçenekleri yöneticiye geliyor (numaralar + aynı modelin renkleri)", why(opE));
        const opM = await api("/api/admin/orders/case", { token: F.member.token, body: { orderId: E, op: "options", item: itE.id } });
        ok(opM.status === 403, "Üye yönetici değişim seçeneklerini alamıyor", why(opM));
        const shE = await adminCase(E, { op: "ship_alt", items: [{ order_item_id: itE.id, variant_id: V3 }] });
        const altE = row(`SELECT product_id FROM public.order_items WHERE order_id = ${lit(E)} AND exchange_of = ${lit(itE.id)}`);
        const wantE = one(`SELECT items->0->>'want_product_id' FROM public.order_cases WHERE order_id = ${lit(E)} ORDER BY created_at DESC LIMIT 1`);
        ok(shE.status === 200 && altE?.product_id === P2 && wantE === P2 && num(`SELECT stock FROM public.product_variants WHERE id = ${lit(V3)}`) === 2,
          "Yönetici değişimde başka renk gönderebiliyor (siparişe o ürün eklendi, stoğu düştü, talep satırı güncellendi)", `${why(shE)} → ürün ${altE?.product_id === P2}, talep ${wantE === P2}`);
        await adminCase(E, { op: "close" });

        // ── Başka numara (kullanıcı 2026-12-02: "2. üründe olmadı ve 3. ürünü göndermem gerekiyor"): denenen alternatif de olmadı →
        //    yönetici "Başka numara gönder" → talep yeniden "gönderilecek", eski kargo bilgisi temizlenir; 3. ürün asıl ürüne bağlı
        //    eklenir; müşteri üçünden birini seçer, olmayan ikisi gelince değişim tamam (para iadesi yok). ──
        const G = await delivered();
        const itG = row(`SELECT id FROM public.order_items WHERE order_id = ${lit(G)} AND unit_price > 0`);
        await cust(G, { action: "talk", item: itG.id, reason: "small", contact: "phone" });
        await adminCase(G, { op: "start", item: itG.id, variant_id: F.var2 });
        await adminCase(G, { op: "ship_alt", tracking: "RGT-TAKIP-G1" });
        await adminCase(G, { op: "alt_delivered" });
        const noneG = await cust(G, { action: "none", note: "ikisi de küçük" });
        ok(noneG.status === 200 && caseOf(G)?.status === "none_fit", "Müşteri “ikisi de olmadı” dedi", `${why(noneG)} → ${caseOf(G)?.status}`);
        const agM = await api("/api/admin/orders/case", { token: F.member.token, body: { orderId: G, op: "ship_again", items: [{ order_item_id: itG.id, variant_id: V3 }] } });
        const agE = await adminCase(G, { op: "ship_again", items: [] });
        ok(agM.status === 403 && agE.status === 400 && caseOf(G)?.status === "none_fit", "Başka numara: üye yapamıyor, numara seçilmeden olmuyor", `${why(agM)} / ${why(agE)}`);
        const sV3 = num(`SELECT stock FROM public.product_variants WHERE id = ${lit(V3)}`);
        const ag = await adminCase(G, { op: "ship_again", items: [{ order_item_id: itG.id, variant_id: V3 }] });
        const cG = caseOf(G), xG = cG?.items?.[0] || {};
        ok(ag.status === 200 && cG?.status === "requested" && xG.want_variant_id === V3 && Number(xG.round) === 2 && (xG.tried || []).length === 1 && !cG?.alt_tracking
          && num(`SELECT stock FROM public.product_variants WHERE id = ${lit(V3)}`) === sV3,
          "Başka numara gönder → talep yeniden “gönderilecek” (yeni numara, 2. tur, önceki kargo kodu temizlendi, stok gönderince düşer)", `${why(ag)} → ${cG?.status} ${JSON.stringify(xG).slice(0, 160)} takip ${cG?.alt_tracking}`);
        const sh3 = await adminCase(G, { op: "ship_alt", tracking: "RGT-TAKIP-G2" });
        const altsG = (() => { const r = row(`SELECT json_agg(id ORDER BY created_at) AS ids FROM public.order_items WHERE order_id = ${lit(G)} AND exchange_of = ${lit(itG.id)}`); return r?.ids || []; })();
        ok(sh3.status === 200 && caseOf(G)?.status === "alt_shipped" && caseOf(G)?.alt_tracking === "RGT-TAKIP-G2" && altsG.length === 2
          && num(`SELECT stock FROM public.product_variants WHERE id = ${lit(V3)}`) === sV3 - 1 && eq(ord(G).total_amount, 1000 + S1000),
          "3. ürün gönderildi (asıl ürüne bağlı eklendi, stoğu düştü, tutar değişmedi)", `${why(sh3)} → ${caseOf(G)?.status}, alternatif ${altsG.length}, tutar ${ord(G).total_amount}`);
        await adminCase(G, { op: "alt_delivered" });
        const kp3 = await cust(G, { action: "keep", keep_item_id: altsG[1], method: "surat" });
        ok(kp3.status === 200 && caseOf(G)?.status === "keep_chosen" && caseOf(G)?.keep_item_id === altsG[1], "Müşteri üçünden birini (3. ürünü) seçti", `${why(kp3)} → ${caseOf(G)?.status}`);
        const rbG = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "return", orderId: G, note: "regresyon 3. ürün",
          items: [{ item_id: itG.id, qty: 1, restock: true }, { item_id: altsG[0], qty: 1, restock: true }] } });
        const cG2 = caseOf(G);
        ok(rbG.status === 200 && cG2?.status === "resolved" && cG2?.keep_item_id === altsG[1] && ord(G).fit_status === "ok" && Number(ord(G).refunded_amount || 0) === 0,
          "Olmayan iki ürün geldi → değişim tamam, 3. ürün müşteride, para iadesi yok", `${why(rbG)} → ${cG2?.status}, ${ord(G).fit_status}, iade ${ord(G).refunded_amount}`);

        const fsE = (await import("node:fs")).readFileSync;
        const ui = fsE(new URL("../../src/app/deneme-sonucu/page.tsx", import.meta.url), "utf8"), libE = fsE(new URL("../../src/lib/after-sale.ts", import.meta.url), "utf8");
        ok(/colorsBlock\(opts\.colors \|\| \[\], "Rengini de değiştirmek ister misin\?"\)/.test(ui) && /colorsBlock\(altColors,/.test(ui) && /suggested, same, others, colors \}/.test(libE),
          "Müşteri değişim ekranında aynı modelin diğer renkleri sunuluyor (tam listede + stok yoksa “başka renkte bakalım”da)", "deneme-sonucu / after-sale satırları eksik");

        // ── İade (havale → IBAN) ──
        const C = await delivered();
        const itC = row(`SELECT id FROM public.order_items WHERE order_id = ${lit(C)} AND unit_price > 0`);
        const noIban = await cust(C, { action: "return", items: [itC.id], method: "ups" });
        ok(noIban.status === 400, "Havalede IBAN'sız iade talebi reddediliyor", why(noIban));
        const wrong = await cust(C, { action: "return", items: [itC.id], method: "ups", iban: "TR000000000000000000000000" });
        ok(wrong.status === 400, "Geçersiz IBAN reddediliyor", why(wrong));
        const bban = "0006100519786457841326";
        let rem = 0; for (const d of bban + "292700") rem = (rem * 10 + Number(d)) % 97;
        const iban = `TR${String(98 - rem).padStart(2, "0")}${bban}`;
        // 2026-11-12: havale iadesinde IBAN sahibinin adı da istenir; siparişteki adla uyuşmazsa talep işaretlenir
        const noName = await cust(C, { action: "return", items: [itC.id], method: "ups", iban, reason: "Beğenmedim" });
        ok(noName.status === 400 && !caseOf(C), "Havale iadesinde IBAN sahibinin adı zorunlu", why(noName));
        const rt = await cust(C, { action: "return", items: [itC.id], method: "ups", iban, ibanName: "Regresyon Uye", reason: "Beğenmedim" });
        const cC = caseOf(C);
        const mmC = one(`SELECT iban_name_mismatch FROM public.order_cases WHERE id = ${lit(cC?.id)}`);
        ok(rt.status === 200 && cC?.kind === "return" && cC?.return_method === "ups" && cC?.iban === iban && mmC === "f",
          "İade talebi (UPS + IBAN + hesap sahibi) kaydedildi; sipariş sahibiyle aynı ad işaretlenmedi", `${why(rt)} ${JSON.stringify(cC || {}).slice(0, 120)} uyuşmazlık ${mmC}`);
        const view = await api(`/api/after-sale?r=${encodeURIComponent(asTok(C))}`, { method: "GET" });
        ok(!String(view.text).includes(bban), "IBAN müşteri sayfasında açık görünmüyor", "IBAN tam hâliyle dönüyor");
        const lc = await adminCase(C, { op: "send_label", method: "aras", code: "RGT456" });
        ok(lc.status === 200 && caseOf(C)?.return_method === "aras", "Yönetici kargo yolunu değiştirip kod gönderebiliyor (UPS almadı → Aras)", why(lc));
        const rc = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "return", orderId: C, items: [{ item_id: itC.id, qty: 1, restock: true }], refund: { amount: Number(ord(C).total_amount), method: "bank_transfer" }, confirmed: true, note: "regresyon iade" } });
        ok(rc.status === 200 && caseOf(C)?.status === "received" && !!caseOf(C)?.closed_at && ord(C).payment_status === "refunded", "İade geldi → talep kapandı, ödeme iade edildi", `${why(rc)} → ${caseOf(C)?.status}, ${ord(C).payment_status}`);

        // ── "İade gelecek": müşteri telefonla bildirdi → yönetici açar (müşteriye e-posta yok) ──
        const D = await delivered();
        const itD = row(`SELECT id FROM public.order_items WHERE order_id = ${lit(D)} AND unit_price > 0`);
        const mr = await api("/api/admin/orders/case", { token: F.member.token, body: { orderId: D, op: "admin_return", items: [itD.id], mode: "self" } });
        ok(mr.status === 403 && !caseOf(D), "Üye 'İade gelecek' açamıyor", why(mr));
        const ar = await adminCase(D, { op: "admin_return", items: [itD.id], mode: "self", reason: "Numara küçük" });
        const cD = caseOf(D);
        ok(ar.status === 200 && cD?.kind === "return" && cD?.status === "label_sent" && cD?.return_method === "self" && !!cD?.label_sent_at,
          "İade gelecek (müşteri kendisi gönderiyor) → doğrudan 'iade yolda'", `${why(ar)} ${JSON.stringify(cD || {}).slice(0, 120)}`);
        ok(ord(D).invoice_status === "not_required", "Tam iade talebinde fatura 'Gerekmiyor' oldu", `fatura: ${ord(D).invoice_status}`);
        const ar2 = await adminCase(D, { op: "admin_return", items: [itD.id], mode: "self" });
        ok(ar2.status === 400, "Açık talep varken ikinci iade talebi açılmıyor", why(ar2));
        await adminCase(D, { op: "close" });
        ok(ord(D).invoice_status === "pending", "Müşteri vazgeçti (talep kapandı) → fatura yeniden 'Bekleniyor'", `fatura: ${ord(D).invoice_status}`);
        const ar3 = await adminCase(D, { op: "admin_return", items: [itD.id], mode: "code" });
        ok(ar3.status === 200 && caseOf(D)?.status === "requested", "İade gelecek (kod göndereceğim) → 'iade talebi'", why(ar3));
        const it = await adminCase(D, { op: "in_transit" });
        ok(it.status === 200 && caseOf(D)?.status === "label_sent" && caseOf(D)?.return_method === "self", "İade talebinde 'Kod gerekmiyor' → iade yolda", why(it));
        await adminCase(D, { op: "close" });
      });

      await part("Satış ortaklığı", async () => {
        const affOf = (r) => (r.json?.orderId ? ord(r.json.orderId)?.affiliate_id : "sipariş yok");
        const r1 = await order([MAIN(1)], { affiliateCode: F.affCode });
        if (!r1.json?.orderId) return add("fail", "Ortak linkiyle sipariş oluşturulamadı", why(r1));
        ok(affOf(r1) === F.aff, "Ortak linkiyle gelen sipariş ortağa yazıldı", `affiliate_id ${affOf(r1)}`);
        const r2 = await order([MAIN(1)], { affiliateCode: F.affSelf });
        ok(!!r2.json?.orderId && !affOf(r2), "Ortak kendi linkiyle alınca sayılmıyor", `${why(r2)} affiliate_id ${affOf(r2)}`);
        const r3 = await order([MAIN(1)], { affiliateCode: F.affOff });
        ok(!!r3.json?.orderId && !affOf(r3), "Askıya alınmış ortağın linki sayılmıyor (sipariş yine verilir)", `${why(r3)} affiliate_id ${affOf(r3)}`);
        const r4 = await order([MAIN(1)], { affiliateCode: "RGTOLMAYANKOD" });
        ok(!!r4.json?.orderId && !affOf(r4), "Olmayan ortak kodu siparişi bozmuyor", `${why(r4)} affiliate_id ${affOf(r4)}`);
      });

      // UÇTAN UCA SATIŞ ORTAKLIĞI (2026-11-11): başvuru → tıklama → link + kupon siparişi → dönem hakedişi → kredi →
      // sepette harcama → iptalde geri yükleme → ortağın paneli → Barefoot Gurusu. Hakediş GERÇEK siparişlere dokunmasın diye
      // test siparişleri boş bir geçmiş döneme (2001-01) konur; dönem hesabı yalnız o dönemi işler.
      await part("Satış ortaklığı uçtan uca (kredi)", async () => {
        const P = F.partner;
        const PERIOD = "2001-01";
        const pOrder = (items, extra = {}) => api("/api/orders/create", {
          token: P.token, body: { items, shippingAddressId: F.partnerAddr, billingSameAsShipping: true, paymentMethod: "bank_transfer", ...extra },
        });
        // 1) Başvuru: doğrulanmış üye anında onaylanır, "Affiliate" rolü alır; ikinci başvuru reddedilir
        const ap = await api("/api/affiliate/apply", { token: P.token, body: { answers: { neden: "REGRESYON-TEST" } } });
        const aff = ap.json?.affiliate;
        if (!aff?.id) return add("fail", "İş ortaklığı başvurusu yapılamadı", why(ap));
        const hasRole = (slug) => num(`SELECT count(*) FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = ${lit(P.id)} AND r.slug = ${lit(slug)}`) === 1;
        ok(aff.status === "active" && hasRole("affiliate"), "Ortaklık başvurusu anında onaylandı, 'Affiliate' rolü verildi", `durum ${aff.status}, rol ${hasRole("affiliate")}`);
        const ap2 = await api("/api/affiliate/apply", { token: P.token, body: { answers: {} } });
        ok(ap2.status === 409, "İkinci ortaklık başvurusu reddediliyor", why(ap2));
        sql(`UPDATE public.affiliate_profiles SET commission_rate = 10 WHERE id = ${lit(aff.id)}`); // hesap kolay izlensin: %10

        // 2) Tıklama sayılır
        const ck = await api("/api/affiliate/click", { body: { code: aff.code, path: "/magaza" } });
        ok(ck.status === 200 && num(`SELECT count(*) FROM public.affiliate_clicks WHERE affiliate_id = ${lit(aff.id)}`) >= 1,
          "Ortak linkine tıklama sayıldı", why(ck));

        // 3) Siparişler: A link (komisyon), B ortağın kuponu (komisyon, kupon düşülür), C ortağın kendi kuponuyla kendi
        //    siparişi (komisyon YOK), D link ama tamamen iade (komisyon YOK)
        const cAff = `RGT${RUN.toUpperCase()}ORTAK`;
        insert("coupons", { code: cAff, name: "REGRESYON-TEST ortak kuponu", type: "percentage", amount: 10, min_order_amount: 0, per_user_limit: 99,
          is_active: true, is_personal: false, auto_assign_on_signup: false, affiliate_id: aff.id });
        const A = (await order([MAIN(1)], { affiliateCode: aff.code })).json?.orderId;
        const B = (await order([MAIN(1)], { couponCode: cAff })).json?.orderId;
        const C = (await pOrder([MAIN(1)], { couponCode: cAff })).json?.orderId;
        const D = (await order([MAIN(1)], { affiliateCode: aff.code })).json?.orderId;
        // E: ortağın linki, başka hesaptan ama teslimat telefonu ORTAĞINKİ → "kendi siparişi olabilir" (2026-11-12)
        const E = (await order([MAIN(1)], { affiliateCode: aff.code })).json?.orderId;
        if (!A || !B || !C || !D || !E) return add("fail", "Satış ortaklığı test siparişleri oluşturulamadı", `A ${A} B ${B} C ${C} D ${D} E ${E}`);
        sql(`UPDATE public.orders SET shipping_address = jsonb_set(shipping_address::jsonb, '{phone}', '"5550000001"')::text WHERE id = ${lit(E)}`);
        ok(ord(A).affiliate_id === aff.id && eq(ord(B).coupon_discount, 100), "Link siparişi ortağa yazıldı; ortak kuponu %10 indirim yaptı", `A ${ord(A).affiliate_id}, B indirim ${ord(B).coupon_discount}`);
        // Ödendi + teslim + faturalandı → tamamlandı; tamamlanma tarihi test dönemine
        const done = (id, extra = "") => sql(`UPDATE public.orders SET status = 'processing', payment_status = 'paid', shipment_status = 'delivered', invoice_status = 'invoiced',
          completed_at = '2001-01-15T10:00:00Z'${extra} WHERE id = ${lit(id)}`);
        [A, B, C, E].forEach((id) => done(id));
        done(D, ", refund_status = 'full', refunded_amount = total_amount");

        // 4) Hakediş: üye çalıştıramaz; önizleme yazmaz; A = 1000 × %10 = 100, B = (1000 − 100) × %10 = 90
        const pay = (token, mode) => api("/api/admin/affiliate/payout", { token, body: { period: PERIOD, mode } });
        const pm = await pay(F.member.token, "preview");
        ok(pm.status === 403, "Üye hakediş hesabı çalıştıramıyor", why(pm));
        const bal = () => Number(one(`SELECT credit_balance FROM public.affiliate_profiles WHERE id = ${lit(aff.id)}`));
        const pv = await pay(F.admin.token, "preview");
        const sus = (pv.json?.suspects || []).find((x) => x.order_id === E);
        ok(!!sus && /telefon/.test(sus.reason || "") && eq(sus.commission, 100),
          "Hakediş: ortağın linkiyle başka e-postadan ama ortağın telefonuyla verilen sipariş “kendi siparişi olabilir” — ayrı listede, komisyona girmiyor", JSON.stringify(pv.json?.suspects || []));
        ok(pv.status === 200 && eq(pv.json?.grandTotal, 190) && pv.json?.orderCount === 2 && eq(bal(), 0),
          "Hakediş önizlemesi: link + kupon satışı 190 TL; kendi siparişi ve tam iade sayılmadı; önizleme bakiye yazmadı",
          `${why(pv)} → toplam ${pv.json?.grandTotal}, sipariş ${pv.json?.orderCount}, bakiye ${bal()}`);
        // Sipariş sipariş döküm (kullanıcı 2026-12-01): A link 1000 → 100, B kupon (1000 − 100) → 90; süreçteki siparişler listesi
        {
          const os = (pv.json?.summary || []).find((x) => x.affiliate_id === aff.id)?.orders || [];
          const oa = os.find((o) => o.order_id === A), ob = os.find((o) => o.order_id === B);
          ok(os.length === 2 && oa && ob && eq(oa.items_total, 1000) && eq(oa.matrah, 1000) && eq(oa.commission, 100) && oa.via === "link"
            && eq(ob.discount, 100) && eq(ob.matrah, 900) && eq(ob.commission, 90) && /^kupon /.test(ob.via) && eq(oa.rate, 10) && !!oa.label && Array.isArray(pv.json?.pending),
            "Hakediş önizlemesi sipariş sipariş döküm veriyor: ürün tutarı, indirim, matrah, oran, komisyon, atıf (link / kupon); süreçteki siparişler listesi",
            JSON.stringify(os).slice(0, 300));
        }
        const c1 = await pay(F.admin.token, "commit");
        ok(c1.status === 200 && c1.json?.committed === 2 && eq(bal(), 190)
          && num(`SELECT count(*) FROM public.affiliate_conversions WHERE affiliate_id = ${lit(aff.id)} AND status = 'paid'`) === 2
          && num(`SELECT count(*) FROM public.store_credit_ledger WHERE affiliate_id = ${lit(aff.id)} AND type = 'earning' AND amount = 190 AND balance_after = 190`) === 1
          && num(`SELECT count(*) FROM public.orders WHERE id IN (${lit(A)}, ${lit(B)}) AND commission_run_id IS NOT NULL`) === 2
          && num(`SELECT count(*) FROM public.orders WHERE id = ${lit(E)} AND commission_run_id IS NOT NULL`) === 1
          && num(`SELECT count(*) FROM public.affiliate_conversions WHERE order_id = ${lit(E)}`) === 0
          && num(`SELECT count(*) FROM public.order_events WHERE order_id = ${lit(E)} AND note LIKE 'Satış ortaklığı: kendi siparişi olabilir%'`) === 1,
          "Hakediş hesaba işlendi: 190 TL YeriHisset Kredisi, hareket kaydı, siparişler döneme bağlandı; “kendi siparişi olabilir” komisyonsuz kapandı (siparişe not)", `${why(c1)} → işlenen ${c1.json?.committed}, bakiye ${bal()}`);
        const c2 = await pay(F.admin.token, "commit");
        ok(c2.status === 200 && !c2.json?.committed && eq(bal(), 190), "Aynı dönem ikinci kez işlenince çift kredi yazılmıyor", `${why(c2)} → bakiye ${bal()}`);
        // Sipariş ekranı komisyonu ödenmiş siparişte "… hakedişinde ödendi" notu için bu alanları okur (sorgu bozulursa sipariş listesi açılmaz)
        const so2 = await rest(`orders?id=eq.${A}&select=id,completed_at,affiliate_profiles(code),affiliate_conversions(commission_amount,affiliate_profiles(code)),order_cases(*)`, { token: F.admin.token });
        const cv = so2.status === 200 ? JSON.parse(so2.text)[0]?.affiliate_conversions?.[0] : null;
        ok(cv && eq(cv.commission_amount, 100) && cv.affiliate_profiles?.code === aff.code,
          "Sipariş ekranı: komisyonu ödenmiş sipariş ödenen komisyonu ve ortağı okuyor", `HTTP ${so2.status} ${so2.text.slice(0, 120)}`);
        // Pano "Hakediş işlenecek" ve hakediş hesabı aynı kural (src/lib/affiliate-commission.ts)
        {
          let m = null;
          try { m = await import(new URL("../../src/lib/affiliate-commission.ts", import.meta.url)); } catch { /* eski Node */ }
          if (m) {
            const affs = { a1: { user_id: "u1", status: "active", commission_rate: 10 }, a2: { user_id: "u2", status: "suspended", commission_rate: 10 } };
            const cAff = { k1: "a1", k2: null };
            ok(m.commissionOwner({ user_id: "x", affiliate_id: "a1" }, cAff, affs) === "a1" && m.commissionOwner({ user_id: "x", coupon_id: "k1" }, cAff, affs) === "a1"
              && m.commissionOwner({ user_id: "u1", coupon_id: "k1" }, cAff, affs) === null && m.commissionOwner({ user_id: "x", affiliate_id: "a2" }, cAff, affs) === null
              && m.commissionOwner({ user_id: "x", affiliate_id: "a1", refund_status: "full" }, cAff, affs) === null && m.commissionOwner({ user_id: "x", coupon_id: "k2" }, cAff, affs) === null
              && m.commissionPeriod("2001-01-15T10:00:00Z") === "2001-01" && m.periodLabel("2026-10") === "Ekim 2026",
              "Komisyon kuralı: link / ortak kuponu evet; kendi siparişi, pasif ortak, tam iade, atıfsız kupon hayır; dönem adı");
          }
          const dash = (await import("node:fs")).readFileSync(new URL("../../src/app/admin/page.tsx", import.meta.url), "utf8");
          ok(/Hakediş işlenecek/.test(dash) && /commissionOwner\(o, couponAff, affs\)/.test(dash) && /lt\("completed_at", currentPeriodStart\(\)\)\.is\("commission_run_id", null\)/.test(dash),
            "Pano: geçmiş ayın işlenmemiş hakedişi “Hakediş işlenecek” satırında (hakediş hesabıyla aynı kural)", "pano satırı / kural yok");
        }

        // 5) Ortağın paneli: tıklama, kazanç, hareket; başka üye göremez
        const stt = await api("/api/affiliate/stats", { token: P.token, method: "GET" });
        ok(stt.status === 200 && stt.json?.affiliate?.total_clicks >= 1 && eq(stt.json?.affiliate?.total_earnings, 190)
          && (stt.json?.conversions || []).length === 2 && (stt.json?.ledger || []).some((l) => l.type === "earning" && eq(l.amount, 190)),
          "Ortağın panelinde tıklama, 190 TL kazanç ve hakediş hareketi görünüyor", `${why(stt)} → tıklama ${stt.json?.affiliate?.total_clicks}, kazanç ${stt.json?.affiliate?.total_earnings}`);
        const stm = await api("/api/affiliate/stats", { token: F.member.token, method: "GET" });
        ok(stm.json?.affiliate?.id !== aff.id, "Başka üye ortağın panel verisini göremiyor", "ortak verisi başka üyeye döndü");

        // 6) Krediyi sepette harca: 50 TL düşer; bakiyeden fazlası istenirse bakiye kadar
        const sp = await pOrder([MAIN(1)], { creditApply: 50 });
        const so = sp.json?.orderId ? ord(sp.json.orderId) : null;
        ok(!!so && eq(so.credit_used, 50) && eq(bal(), 140) && eq(so.total_amount, 1000 + S1000 - 50)
          && num(`SELECT count(*) FROM public.store_credit_ledger WHERE affiliate_id = ${lit(aff.id)} AND type = 'spend' AND amount = -50`) === 1,
          "Sepette 50 TL kredi kullanıldı: sipariş tutarından düştü, bakiye 140", `${why(sp)} → kredi ${so?.credit_used}, tutar ${so?.total_amount}, bakiye ${bal()}`);
        const big = await pOrder([MAIN(1)], { creditApply: 99999 });
        const bo = big.json?.orderId ? ord(big.json.orderId) : null;
        ok(!!bo && eq(bo.credit_used, 140) && eq(bal(), 0), "Bakiyeden fazla kredi istenince yalnız bakiye kadar düşüyor", `${why(big)} → kredi ${bo?.credit_used}, bakiye ${bal()}`);
        // 7) İptal → kredi geri yüklenir (ikinci iptal denemesi ikinci kez yüklemez)
        for (const o of [so, bo]) {
          if (o) await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: o.id, note: "regresyon", reason: "customer" } });
        }
        if (so) await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: so.id, note: "regresyon", reason: "customer" } });
        ok(eq(bal(), 190) && num(`SELECT count(*) FROM public.store_credit_ledger WHERE affiliate_id = ${lit(aff.id)} AND type = 'refund'`) === 2,
          "İptal edilen siparişlerin kredisi cüzdana geri döndü (bir kez)", `bakiye ${bal()} (190 olmalı)`);

        // 7b) AYNI ANDA iki kredili sipariş (güvenlik taraması 2026-11-16, MIG 20261188): kredi bir kez harcanır —
        // eskiden ikisi de 190 TL kredi kullanıyordu. Ürün istek süresince açık kalsın diye doğrudan rawApi (api sarmalı
        // her istekte ürünü açıp kapatır; paralel istekte biri ötekinin ürününü kapatırdı).
        {
          sql(`UPDATE public.products SET is_active = true WHERE id = ${lit(F.prod)}`);
          let rs;
          try {
            const req = () => rawApi("/api/orders/create", { token: P.token, body: { items: [MAIN(1)], shippingAddressId: F.partnerAddr, billingSameAsShipping: true, paymentMethod: "bank_transfer", creditApply: 190, termsAccepted: true } });
            rs = await Promise.all([req(), req()]);
          } finally { sql(`UPDATE public.products SET is_active = false WHERE id = ${lit(F.prod)}`); }
          const ids = rs.map((r) => r.json?.orderId).filter(Boolean);
          const usedSum = ids.reduce((a, id) => a + Number(ord(id).credit_used || 0), 0);
          const lost = rs.filter((r) => r.status === 409 && /Kredisi bakiyen/.test(r.json?.error || "")).length;
          ok(eq(usedSum, 190) && eq(bal(), 0) && ids.length + lost === 2,
            "Aynı anda iki kredili sipariş: kredi yalnız bir kez harcandı", `${rs.map(why).join(" / ")} → harcanan toplam ${usedSum} (190 olmalı), bakiye ${bal()}`);
          // Aynı siparişe aynı anda iki iptal → kredi bir kez geri döner
          const cid = ids.find((id) => Number(ord(id).credit_used || 0) > 0);
          if (cid) {
            const cancel = () => api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: cid, note: "regresyon", reason: "customer" } });
            await Promise.all([cancel(), cancel()]);
          }
          for (const id of ids.filter((id) => id !== cid)) {
            await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "cancel", orderId: id, note: "regresyon", reason: "customer" } });
          }
          ok(eq(bal(), 190), "Aynı anda iki iptal: kredi bir kez geri döndü", `bakiye ${bal()} (190 olmalı)`);
          // Eski "oku-yaz" kodu geri gelmesin
          const sc = (await import("node:fs")).readFileSync(new URL("../../src/lib/store-credit.ts", import.meta.url), "utf8");
          ok(/rpc\("spend_order_credit"/.test(sc) && /rpc\("restore_order_credit"/.test(sc) && !/update\(\{ credit_balance:/.test(sc),
            "Kredi düşümü / iadesi veritabanında tek adımda (spend_order_credit / restore_order_credit)", "store-credit.ts bakiyeyi okuyup yazıyor");
        }

        // 7c) TEK HESAP (kullanıcı 2026-12-01): "Nakit / havale gönderdim" hakediş bakiyesinden düşer; bakiyeden fazlası işlenmez
        {
          const cp = (amount) => api("/api/admin/affiliate/payout", { token: F.admin.token, body: { mode: "cash_payment", payment: { affiliate_id: aff.id, amount, method: "havale", note: "regresyon" } } });
          const r1 = await cp("40");
          const r2 = await cp("500");
          const r3 = await api("/api/admin/affiliate/payout", { token: F.member.token, body: { mode: "cash_payment", payment: { affiliate_id: aff.id, amount: "10", method: "nakit" } } });
          ok(r1.status === 200 && eq(bal(), 150) && r2.status === 400 && /en fazla/.test(r2.json?.error || "") && r3.status === 403
            && num(`SELECT count(*) FROM public.store_credit_ledger WHERE affiliate_id = ${lit(aff.id)} AND type = 'cash_payout' AND amount = -40 AND balance_after = 150 AND note LIKE 'Havale ·%'`) === 1,
            "“Nakit / havale gönderdim”: 40 TL hakediş bakiyesinden düştü (hareket kaydı); bakiyeden fazlası reddedildi; üye çalıştıramıyor",
            `${why(r1)} / ${why(r2)} / ${why(r3)} → bakiye ${bal()} (150 olmalı)`);
        }

        // 8) Kendi siparişi (C) + ortak olarak satış (A) → Barefoot Gurusu
        ok(hasRole("guru"), "Ortak ilk satışıyla Barefoot Gurusu oldu", "guru rolü yok");
      });

      // SATIŞ KESİNLEŞTİ + DENEME HATIRLATMASI (2026-11-11, MIG 20261178): hakediş "süreç kapanınca" — fatura erken kesilse de
      // müşteri denerken, açık değişim / iade varken sipariş tamamlanmış sayılmaz; 14 gün cevapsız dolunca saatlik iş kesinleştirir
      await part("Satış kesinleşti (hakediş) + deneme hatırlatması", async () => {
        const mk = (o) => insert("orders", { channel: "site", user_id: F.member.id, status: "processing", payment_status: "paid", shipment_status: "delivered",
          invoice_status: "invoiced", total_amount: 100, shipping_address: "{}", ...o });
        const done = (id) => one(`SELECT completed_at IS NOT NULL FROM public.orders WHERE id = ${lit(id)}`) === "t";
        // Fatura sevkiyatta kesilmiş, müşteri deniyor → tamamlanmadı; "oldu" deyince tamamlandı
        const t1 = mk({ fit_status: "trial", delivered_at: new Date().toISOString() });
        const before = done(t1);
        sql(`UPDATE public.orders SET fit_status = 'ok', fit_answered_at = now() WHERE id = ${lit(t1)}`);
        ok(!before && done(t1), "Faturası kesilmiş ama müşterinin denediği sipariş tamamlanmış sayılmıyor; “oldu” deyince tamamlanıyor (hakediş)", `önce ${before}, sonra ${done(t1)}`);
        // Değişim talebi açıkken tamamlanmaz; talep kapanınca tamamlanır
        // Gerçek akıştaki sıra (src/app/api/after-sale): müşteri denerken talep açılır, sonra sipariş "değişim"e geçer
        const t2 = mk({ fit_status: "trial", delivered_at: new Date().toISOString() });
        const cs = insert("order_cases", { order_id: t2, kind: "exchange", status: "requested" });
        sql(`UPDATE public.orders SET fit_status = 'exchange', updated_at = now() WHERE id = ${lit(t2)}`);
        const open = done(t2);
        sql(`UPDATE public.order_cases SET closed_at = now() WHERE id = ${lit(cs)}`);
        ok(!open && done(t2), "Açık değişim talebi varken sipariş tamamlanmıyor; değişim kapanınca tamamlanıyor", `açıkken ${open}, kapanınca ${done(t2)}`);
        // 14 gün cevapsız doldu (faturası kesilmiş) → saatlik iş kesinleştirir; 10 günlük deneme kesinleşmez
        const t3 = mk({ fit_status: "trial", delivered_at: new Date(Date.now() - 15 * 86400000).toISOString() });
        const t4 = mk({ fit_status: "trial", delivered_at: new Date(Date.now() - 10 * 86400000).toISOString() });
        sql(`UPDATE public.orders SET completed_at = NULL WHERE id IN (${lit(t3)}, ${lit(t4)})`);
        one("SELECT public.stamp_settled_orders()");
        ok(done(t3) && !done(t4), "14 günü cevapsız dolan sipariş saatlik işte kesinleşiyor; süresi dolmayan kesinleşmiyor", `15 gün ${done(t3)}, 10 gün ${done(t4)}`);
        // Pazaryeri siparişi deneme akışına girmez: teslim + fatura → tamamlandı
        const t5 = mk({ channel: "trendyol", external_order_number: `RGT${RUN}SET`, fit_status: null });
        ok(done(t5), "Pazaryeri siparişi eskisi gibi: ödendi + teslim + fatura → tamamlandı", "tamamlanmadı");

        // Deneme hatırlatması: teslimden 4 gün sonra, cevap yoksa, bir kez
        let m = null;
        const fs0 = await import("node:fs");
        try { m = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url)); } catch { /* eski Node */ }
        if (m) {
          const D = 86400000, now = Date.now();
          const base = { channel: "site", import_source: null, status: "processing", shipment_status: "delivered", fit_status: "trial", delivered_at: new Date(now - 5 * D).toISOString() };
          ok(m.trialReminderDue(base, now) && !m.trialReminderDue({ ...base, delivered_at: new Date(now - 3 * D).toISOString() }, now)
            && !m.trialReminderDue({ ...base, delivered_at: new Date(now - 13 * D).toISOString() }, now) && !m.trialReminderDue({ ...base, fit_status: "ok" }, now)
            && !m.trialReminderDue({ ...base, trial_reminded_at: new Date().toISOString() }, now) && !m.trialReminderDue({ ...base, has_open_case: true }, now)
            && !m.trialReminderDue({ ...base, channel: "trendyol" }, now) && !m.trialReminderDue({ ...base, status: "cancelled" }, now),
            "Deneme hatırlatması: teslimden 4 gün sonra, cevap yoksa, bir kez (erken / son 2 gün / cevaplı / talepli / pazaryeri / iptal hariç)");
          // Kısmi iade (2026-11-18, YH24721): 2 üründen 1'i geri geldi, onun parası iade edildi → "Ücret iadesi yapılacak"tan düşer
          const po = { channel: "site", import_source: null, status: "processing", payment_status: "partial_refund", shipment_status: "delivered", invoice_status: "invoiced", total_amount: 6998,
            order_items: [{ id: "a", quantity: 1, returned_qty: 1, unit_price: 3499 }, { id: "b", quantity: 1, returned_qty: 0, unit_price: 3499 }] };
          const due = (x) => m.isRefundDue(m.orderNextStep(x));
          const paidOnly = { ...po, payment_status: "paid" };
          ok(!due({ ...po, refunded_amount: 3499 }) && due({ ...paidOnly, refunded_amount: 0 }) && due({ ...po, refunded_amount: 1000 })
            && due({ ...paidOnly, refunded_amount: 0, order_items: po.order_items.map(({ unit_price, ...i }) => i) })
            && !due({ ...po, refunded_amount: 3499, order_items: po.order_items.map(({ unit_price, ...i }) => i) })
            && !due({ ...po, total_amount: 6000, refunded_amount: 3000 }),
            "Kısmi iadede ücreti iade edilen sipariş 'Ücret iadesi yapılacak'tan düşüyor (eksik iade / hiç iade yoksa kalıyor, kupon payı düşülüyor)");
          const lists = ["src/app/admin/page.tsx", "src/app/admin/orders/page.tsx"].map((f) => (fs0.readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").match(/ret_items:order_items\([^)]*unit_price\)/g) || []).length);
          ok(lists[0] >= 1 && lists[1] >= 3, "Pano ve sipariş listesi ürün fiyatını okuyor (kısmi iade tutarı için)", `pano ${lists[0]}, liste ${lists[1]}`);
        }
        const cron = (await import("node:fs")).readFileSync(new URL("../../src/app/api/cron/marketplace-sync/route.ts", import.meta.url), "utf8");
        ok(/processTrialReminders\(supabase\)/.test(cron) && /rpc\("stamp_settled_orders"\)/.test(cron)
          && num("SELECT count(*) FROM public.email_templates WHERE trigger = 'trial_reminder' AND body_html LIKE '%{{fit_buttons_html}}%'") === 1,
          "Saatlik iş: hatırlatma + 14 gün kesinleştirme çalışıyor; “Ayakkabınız oldu mu?” şablonu var", "cron ya da şablon eksik");
      });

      await part("Reklamdan gelen sipariş (kaynak + Meta bildirimi)", async () => {
        // Tarayıcının gönderdiği bağlam (src/lib/ad-context.ts › getAdContext) — Instagram reklamı, çerez onaylı
        const adContext = {
          consent: true,
          source: { utm_source: "instagram", utm_medium: "paid", utm_campaign: "rgt-reels", fbclid: "1", ts: Date.now() },
          meta: { fbp: "fb.1.1700000000000.1234567890", fbc: "fb.1.1700000000000.RGTtest", url: "https://yerihisset.test/checkout" },
        };
        const r = await order([MAIN(1)], { adContext });
        if (!r.json?.orderId) return add("fail", "Reklam kaynaklı sipariş oluşturulamadı", why(r));
        let a = null;
        for (let i = 0; i < 12; i++) { a = ord(r.json.orderId)?.attribution; if (a?.capi) break; await sleep(500); }
        ok(a?.source?.utm_source === "instagram" && a?.source?.utm_campaign === "rgt-reels" && a?.source?.fbclid === true,
          "Siparişe reklam kaynağı yazıldı (admin: Kaynak)", JSON.stringify(a));
        ok(a?.capi?.status === "skipped" && !a?.meta, "Meta bildirimi: test siparişi gönderilmiyor, geçici bilgi (IP/tarayıcı) silindi",
          `${JSON.stringify(a)} — Conversions API bağlantısı (sipariş → src/lib/meta-capi.ts) çalışmıyor olabilir`);
        const r2 = await order([MAIN(1)], { adContext: { ...adContext, consent: false } });
        const a2 = r2.json?.orderId ? ord(r2.json.orderId)?.attribution : null;
        ok(!!r2.json?.orderId && a2?.source?.utm_source === "instagram" && !a2?.meta, "Çerez onayı yoksa Meta bilgisi hiç saklanmıyor", `${why(r2)} ${JSON.stringify(a2)}`);
        const r3 = await order([MAIN(1)], { adContext: { consent: "evet", source: "<script>", meta: { fbp: "x" } } });
        ok(!!r3.json?.orderId && !ord(r3.json.orderId)?.attribution, "Bozuk reklam bilgisi siparişi bozmuyor, kaydedilmiyor", `${why(r3)} ${JSON.stringify(r3.json?.orderId ? ord(r3.json.orderId)?.attribution : null)}`);
      });

      await part("Üyelik durumu ve e-posta doğrulama", async () => {
        const st = (uid) => one(`SELECT public.member_account_state(${lit(uid)})`);
        const lvl = (uid) => num(`SELECT public.member_level(${lit(uid)})`);
        const hasUye = (uid) => num(`SELECT count(*) FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = ${lit(uid)} AND r.slug = 'uye'`) === 1;
        const token = () => one(`SELECT email_verify_token FROM public.profiles WHERE id = ${lit(F.member.id)}`) || "";

        // Misafir (şifresiz) hesap: "Üye" değil, ayrıcalık seviyesi 0
        const guestId = one(`SELECT id FROM auth.users WHERE email = ${lit(`rgt-misafir-${RUN}@${DOMAIN}`)}`);
        if (guestId) ok(st(guestId) === "guest" && !hasUye(guestId) && lvl(guestId) === 0, "Misafir hesabı 'Üye' sayılmıyor", `${st(guestId)}, Üye rolü ${hasUye(guestId)}, seviye ${lvl(guestId)}`);

        // Kayıtlı ama doğrulanmamış üye (ödenmiş siparişi olduğu halde) → seviye 0, ayrıcalık kapalı
        ok(st(F.member.id) === "unverified" && !hasUye(F.member.id) && lvl(F.member.id) === 0, "Doğrulanmamış üye: 'Üye' rolü yok, seviye 0",
          `${st(F.member.id)}, Üye rolü ${hasUye(F.member.id)}, seviye ${lvl(F.member.id)}`);
        const tk1 = token();
        ok(tk1.length >= 32, "Sipariş e-postasında doğrulama bağlantısı üretildi", "profiles.email_verify_token boş — sipariş e-postasına doğrulama kutusu eklenmiyor");

        // Fırsat (Üye seviyesi, kupon) — doğrulamadan alınamaz
        const oc = insert("coupons", { code: `RGT${RUN.toUpperCase()}FRS`, name: "REGRESYON-TEST fırsat", type: "percentage", amount: 5, min_order_amount: 0, per_user_limit: 1, is_active: true, is_personal: true, auto_assign_on_signup: false });
        const opp = insert("partner_opportunities", { title: "REGRESYON-TEST fırsat", partner_name: "REGRESYON-TEST", kind: "coupon", coupon_id: oc, tier_level: 1, claim_limit: 1, is_active: true });
        const oppHigh = insert("partner_opportunities", { title: "REGRESYON-TEST müdavim fırsatı", partner_name: "REGRESYON-TEST", kind: "coupon", coupon_id: oc, tier_level: 9, claim_limit: 1, is_active: true });
        const c1 = await api("/api/opportunity/claim", { token: F.member.token, body: { opportunityId: opp } });
        ok(c1.status === 403 && c1.json?.needVerify === true, "Doğrulanmamış üye Fırsat kuponu alamıyor", why(c1));
        const a1 = await api("/api/affiliate/apply", { token: F.member.token, body: { answers: {} } });
        ok(a1.status === 403, "Doğrulanmamış üye iş ortağı olamıyor", why(a1));

        // Yeniden gönder → yeni bağlantı; eskisi geçersiz; yenisiyle doğrulanır
        const rs = await api("/api/auth/resend-verification", { token: F.member.token, body: {} });
        const tk2 = token();
        ok(rs.status === 200 && tk2 && tk2 !== tk1, "Doğrulama e-postası yeniden istenebiliyor (yeni bağlantı)", why(rs));
        const old = await api("/api/auth/verify-email", { body: { token: tk1 } });
        ok(old.status === 400 && st(F.member.id) === "unverified", "Eski doğrulama bağlantısı geçersiz", why(old));
        const v = await api("/api/auth/verify-email", { body: { token: tk2 } });
        ok(v.status === 200 && st(F.member.id) === "member", "Bağlantıyla e-posta doğrulandı", `${why(v)} → ${st(F.member.id)}`);
        ok(hasUye(F.member.id) && lvl(F.member.id) >= 2, "Doğrulanınca 'Üye' oldu; ödenmiş siparişi olduğu için seviye Müşteri", `Üye rolü ${hasUye(F.member.id)}, seviye ${lvl(F.member.id)}`);
        const welcome = num("SELECT count(*) FROM public.coupons WHERE auto_assign_on_signup AND is_active");
        if (welcome) {
          const got = num(`SELECT count(*) FROM public.user_coupons uc JOIN public.coupons c ON c.id = uc.coupon_id WHERE uc.user_id = ${lit(F.member.id)} AND c.auto_assign_on_signup`);
          ok(got === welcome, "Doğrulanınca hoş geldin kuponları atandı", `${got}/${welcome}`);
        }

        // Doğrulanmış üye: seviyesi yetiyorsa alır, yetmiyorsa sunucu reddeder
        const c2 = await api("/api/opportunity/claim", { token: F.member.token, body: { opportunityId: opp } });
        ok(c2.status === 200, "Doğrulanmış üye Fırsat kuponunu alıyor", why(c2));
        const c3 = await api("/api/opportunity/claim", { token: F.member.token, body: { opportunityId: oppHigh } });
        ok(c3.status === 403 && !!c3.json?.needLevel, "Üst seviye fırsatı doğrudan istekle alınamıyor", `${why(c3)} — seviye kontrolü yalnız sayfada`);
        const a2 = await api("/api/affiliate/apply", { token: F.member.token, body: { answers: {} } });
        ok(a2.status !== 403, "Doğrulanınca iş ortaklığı başvurusu açılıyor", why(a2));
        const fp = await api("/firsatlar", { method: "GET" });
        ok(!fp.text.includes("REGRESYON-TEST"), "Test fırsatı Fırsatlar sayfasında görünmüyor", "REGRESYON-TEST fırsatı sitede listelendi");

        // Mesaj bildirimi: başkasının siparişi için tetiklenemez
        if (O.guest) {
          const m1 = await api("/api/messages/notify", { token: F.member.token, body: { orderId: O.guest, senderRole: "user" } });
          const m2 = await api("/api/messages/notify", { token: F.member.token, body: { orderId: O.guest, senderRole: "admin" } });
          ok(m1.status === 403 && m2.status === 403, "Üye başkasının siparişi için mesaj e-postası tetikleyemiyor", `${why(m1)} / ${why(m2)}`);
        }
        // Mesaj okundu (2026-11-12): Hesabım › Mesaj rozeti okuyunca kalkar — istemci tabloyu güncelleyemediği için sunucu
        // (/api/messages/read) işaretler; yalnız kendi siparişindeki yönetici mesajı, başkasınınki değişmez
        if (O.paid) {
          const own = one(`INSERT INTO public.messages (order_id, user_id, sender_role, content) VALUES (${lit(O.paid)}, ${lit(F.member.id)}, 'admin', 'REGRESYON-TEST okundu') RETURNING id`);
          const other = O.guest ? one(`INSERT INTO public.messages (order_id, user_id, sender_role, content) SELECT id, coalesce(user_id, ${lit(F.admin.id)}), 'admin', 'REGRESYON-TEST okundu' FROM public.orders WHERE id = ${lit(O.guest)} RETURNING id`) : null;
          const rd = (id) => one(`SELECT is_read FROM public.messages WHERE id = ${lit(id)}`) === "t";
          const direct = await rest(`messages?id=eq.${own}`, { token: F.member.token, method: "PATCH", headers: { Prefer: "return=representation" }, body: { content: "değişti" } });
          const r0 = O.guest ? await api("/api/messages/read", { token: F.member.token, body: { orderId: O.guest } }) : null;
          const r1 = await api("/api/messages/read", { token: F.member.token, body: { orderId: O.paid } });
          const anonR = await api("/api/messages/read", { body: { orderId: O.paid } });
          ok(r1.status === 200 && rd(own) && (!other || (!rd(other) && r0?.json?.read === 0)) && anonR.status === 401
            && one(`SELECT content FROM public.messages WHERE id = ${lit(own)}`) === "REGRESYON-TEST okundu",
            "Mesaj rozeti: müşteri açınca yönetici mesajı okundu olur (sunucu); başkasının siparişi / girişsiz değişmez; müşteri mesaj içeriğini değiştiremez",
            `${why(r1)} okundu ${rd(own)}, başkası ${other ? rd(other) : "-"}, girişsiz ${anonR.status}, doğrudan ${direct?.status}`);
          sql(`DELETE FROM public.messages WHERE content = 'REGRESYON-TEST okundu'`);

          // Mesaj yazma kuralı (2026-12-02, MIG 20261219 — mass assignment): üye gibi (RLS geçerli) dört deneme, hepsi geri alınır
          // (bildirim kuyruğuna da bir şey kalmaz): kendi siparişine müşteri olarak ✓; mağaza adına / başkasının siparişine /
          // başkası adına ✗
          const tryIns = (key, order, user, role) => `BEGIN INSERT INTO public.messages (order_id, user_id, sender_role, content) VALUES (${order ? lit(order) : "NULL"}, ${lit(user)}, ${lit(role)}, 'REGRESYON-TEST kural');
            PERFORM set_config('rg.${key}', 'eklendi', true); EXCEPTION WHEN others THEN PERFORM set_config('rg.${key}', 'engellendi', true); END;`;
          const mr = sql(`BEGIN;
            SET LOCAL ROLE authenticated;
            SELECT set_config('request.jwt.claims', json_build_object('sub', ${lit(F.member.id)}, 'role', 'authenticated')::text, true);
            DO $$ BEGIN
              ${tryIns("own", O.paid, F.member.id, "user")}
              ${tryIns("fake", O.paid, F.member.id, "admin")}
              ${O.guest ? tryIns("other", O.guest, F.member.id, "user") : "PERFORM set_config('rg.other', 'engellendi', true);"}
              ${tryIns("forged", O.paid, F.admin.id, "user")}
            END $$;
            SELECT 'mk:' || current_setting('rg.own') || '/' || current_setting('rg.fake') || '/' || current_setting('rg.other') || '/' || current_setting('rg.forged');
            ROLLBACK;`).flat().map(String).find((x) => x.startsWith("mk:")) || "";
          ok(mr === "mk:eklendi/engellendi/engellendi/engellendi",
            "Mesaj kuralı: üye kendi siparişine yazabiliyor; mağaza adına, başkasının siparişine ya da başkası adına yazamıyor", `kendi / mağaza adına / başka sipariş / başkası adına → ${mr || "sonuç yok"}`);
        }

        // Kupon sayacı tek adımda (2026-12-02, MIG 20261219 — race condition): iki sayım = +2 (toplam + kişi hakkı); geri alınır
        {
          const cr = sql(`BEGIN;
            DO $$ DECLARE cid uuid; u0 int; p0 int; BEGIN
              SELECT id, coalesce(used_count, 0) INTO cid, u0 FROM public.coupons ORDER BY created_at LIMIT 1;
              SELECT coalesce(sum(use_count), 0) INTO p0 FROM public.user_coupons WHERE user_id = ${lit(F.member.id)} AND coupon_id = cid;
              PERFORM public.coupon_count_use(cid, ${lit(F.member.id)}, NULL);
              PERFORM public.coupon_count_use(cid, ${lit(F.member.id)}, NULL);
              PERFORM set_config('rg.c', ((SELECT used_count FROM public.coupons WHERE id = cid) - u0)::text || '/'
                || ((SELECT coalesce(sum(use_count), 0) FROM public.user_coupons WHERE user_id = ${lit(F.member.id)} AND coupon_id = cid) - p0)::text, true);
            END $$;
            SELECT 'ck:' || current_setting('rg.c');
            ROLLBACK;`).flat().map(String).find((x) => x.startsWith("ck:")) || "";
          const cl = (await import("node:fs")).readFileSync(new URL("../../src/lib/coupon-rules.ts", import.meta.url), "utf8");
          ok(cr === "ck:2/2" && /rpc\("coupon_count_use"/.test(cl) && !/used_count: Number\(c\?\.used_count/.test(cl),
            "Kupon kullanımı tek adımda sayılıyor (aynı anda iki sipariş sayacı kaçırmıyor; toplam + kişi hakkı)", `artış ${cr || "sonuç yok"}`);
        }
      });

      // ÜYELİK SÖZLEŞMESİ (2026-11-12, MIG 20261182): üyelik formunda zorunlu sözleşme kutusu (sunucu da ister),
      // onay anı + IP + metnin sürümü üyeye yazılır; kampanya kutusu isteğe bağlı; eski "giriş yaparak kabul" yazısı yok
      await part("Üyelik Sözleşmesi onayı", async () => {
        // Metin (2026-11-14): benzer sitelerle kıyaslanıp eklenen maddeler — tüketici haklarını sınırlamayan dengeli dil
        {
          const sp = (await import("node:fs")).readFileSync(new URL("../../src/config/static-pages.ts", import.meta.url), "utf8");
          const u0 = sp.indexOf('"uyelik-sozlesmesi": {'), u = sp.slice(u0, sp.indexOf("`,", u0));
          const need = ["Üyelik ücretsizdir", "18 yaşını", "Hesabımı Kapat", "<h2>11. Bildirimler</h2>", "<h2>12. Mücbir sebep</h2>",
            "193. maddesi", "ispat ve başvuru haklarını sınırlamaz", "Tüketici Hakem Heyeti", "geçersiz sayılması diğer hükümlerini etkilemez",
            "ticari elektronik ileti", "/cerez-politikasi", "baş harfiyle"];
          const miss = need.filter((x) => !u.includes(x));
          ok(!miss.length && !/kesin delil/i.test(u),
            "Üyelik Sözleşmesi metni: ücretsiz üyelik, 18 yaş, hesap kapatma yolu, bildirim, mücbir sebep, delil (tüketici hakkını sınırlamadan), hakem heyeti, bölünebilirlik, ticari ileti izni ayrı, çerez, yorum adı",
            `eksik: ${miss.join(", ")}`);
        }
        const H = { "x-forwarded-for": F.ip };
        const e1 = `rgt-uyelik1-${RUN}@${DOMAIN}`, e2 = `rgt-uyelik2-${RUN}@${DOMAIN}`;
        const reg = (email, extra) => api("/api/auth/register", { headers: H, body: { email, password: "Deneme123!", firstName: "Ayşe", lastName: "Deneme", _hp: "", _t: 6000, ...extra } });
        const n1 = await reg(e1, {});
        const users = (e) => num(`SELECT count(*) FROM auth.users WHERE email = ${lit(e)}`);
        const y = await reg(e2, { termsAccepted: true, marketingConsent: true });
        const p = row(`SELECT p.terms_accepted_at IS NOT NULL AS at, p.terms_ip IS NOT NULL AS ip, p.marketing_consent AS mc, v.slug
          FROM public.profiles p LEFT JOIN public.legal_text_versions v ON v.hash = p.terms_version WHERE p.email = ${lit(e2)}`) || {};
        ok(n1.status === 400 && n1.json?.terms === true && users(e1) === 0 && y.status === 200 && p.at && p.ip && p.slug === "uyelik-sozlesmesi" && p.mc === true,
          "Üyelik: sözleşme onaysız üyelik açılmıyor; onaylıda onay anı + IP + Üyelik Sözleşmesi sürümü kaydediliyor; kampanya kutusu işaretliyse izin veriliyor",
          `onaysız ${why(n1)} (kullanıcı ${users(e1)}) · onaylı ${why(y)} · ${JSON.stringify(p)}`);
        const fs = await import("node:fs");
        const lg = fs.readFileSync(new URL("../../src/app/login/page.tsx", import.meta.url), "utf8");
        const sp = fs.readFileSync(new URL("../../src/config/static-pages.ts", import.meta.url), "utf8");
        ok(/termsAccepted: termsOk/.test(lg) && /\/uyelik-sozlesmesi/.test(lg) && /<ConsentCheckbox checked=\{marketingOk\}/.test(lg) && /Aydınlatma Metni/.test(lg) && !/kabul etmiş sayılırsınız/.test(lg)
          && /"uyelik-sozlesmesi": \{/.test(sp),
          "Üyelik formu: zorunlu sözleşme kutusu, isteğe bağlı kampanya kutusu, Aydınlatma Metni bilgisi; “giriş yaparak kabul etmiş sayılırsınız” yok; Üyelik Sözleşmesi sayfası var", "form ya da sayfa eksik");
      });

      // MİSAFİR SİPARİŞİ RİSKLERİ (2026-11-12): IBAN sahibi ↔ sipariş sahibi, e-posta yazım önerisi, ortağın kendi siparişi
      await part("Misafir siparişi riskleri (kurallar)", async () => {
        const L = async (f) => { try { return await import(new URL(`../../src/lib/${f}`, import.meta.url)); } catch { return null; } };
        const nm = await L("name-match.ts"), et = await L("email-typo.ts"), ac = await L("affiliate-commission.ts");
        if (nm) ok(nm.ibanNameMatches("AYŞE DENEME", "Ayşe Deneme") && nm.ibanNameMatches("Ayse Nur Deneme", "Ayşe Deneme") && !nm.ibanNameMatches("Mehmet Yılmaz", "Ayşe Deneme")
          && !nm.ibanNameMatches("Ayşe Yılmaz", "Ayşe Deneme"), "IBAN sahibi kontrolü: aynı kişi (Türkçe karakter / ikinci ad farkı) eşleşiyor, başka ad-soyad eşleşmiyor");
        if (et) ok(et.suggestEmail("ali@gmial.com") === "ali@gmail.com" && et.suggestEmail("ali@hotmail.con") === "ali@hotmail.com" && et.suggestEmail("ali@outlok.com") === "ali@outlook.com"
          && et.suggestEmail("ali@gmail.com") === null && et.suggestEmail("ali@ymail.com") === null && et.suggestEmail("ali@firma.com.tr") === null,
          "E-posta yazım önerisi: gmial / .con / outlok düzeltiliyor; doğru ve kurumsal adreslere öneri yok");
        if (ac) {
          const id = { phones: ["0555 111 22 33"], addresses: [{ address: "Moda Caddesi No 12 Daire 3", district: "Kadıköy", city: "İstanbul" }], names: ["Ali Veli"] };
          ok(/telefon/.test(ac.selfOrderSuspect({ phone: "5551112233", name: "X Y" }, id) || "") && /adres/.test(ac.selfOrderSuspect({ address: "moda caddesi no 12 daire 3", district: "KADIKÖY", city: "istanbul" }, id) || "")
            && /ad/.test(ac.selfOrderSuspect({ name: "ALİ VELİ" }, id) || "") && ac.selfOrderSuspect({ phone: "5559999999", name: "Ayşe Deneme", address: "Bağdat Caddesi 5", district: "Maltepe", city: "İstanbul" }, id) === null,
            "Ortağın kendi siparişi olabilir: telefon / adres / alıcı adı eşleşmesi yakalanıyor, başka müşteri yakalanmıyor");
        }
        const fs = await import("node:fs");
        const ck = fs.readFileSync(new URL("../../src/app/checkout/page.tsx", import.meta.url), "utf8");
        const gc = fs.readFileSync(new URL("../../src/lib/guest-checkout.ts", import.meta.url), "utf8");
        ok(/suggestEmail\(personalInfo\.email\)/.test(ck) && /mı demek istediniz/.test(ck) && !/emailKnown/.test(ck) && !/profiles"\)\.update\(fill\)/.test(gc),
          "Ödeme sayfası e-posta önerisi var; “eski müşteri” kutusu ve misafirin profil doldurması kalktı", "e-posta önerisi / profil doldurma");
      });

      // DEĞİŞİMDE GERİ GELEN ÇİFT (2026-11-14): müşteri tek çift ödedi, değişimde iki çift gitti; tutmadığı çift geri
      // gelince "İade al" ekranı ücret iadesi önermez (eskiden o çiftin fiyatını öneriyor, kutu işaretli geliyordu)
      await part("Değişim iadesi: ücretsiz çift geri gelince ücret iadesi yok", async () => {
        let m = null;
        try { m = await import(new URL("../../src/lib/exchange-return.ts", import.meta.url)); } catch { /* eski Node */ }
        if (m) {
          const o = { id: "o", quantity: 1, returned_qty: 0, unit_price: 3499 }, a = { id: "a", quantity: 1, returned_qty: 0, unit_price: 3499, exchange_of: "o" };
          const x = { id: "x", quantity: 1, returned_qty: 0, unit_price: 500 };
          const S = m.returnRefundSuggestion;
          ok(S([o, a], { o: 1 }).amount === 0 && S([o, a], { a: 1 }).amount === 0 && S([o, a], { o: 1, a: 1 }).amount === 3499
            && S([{ ...o, returned_qty: 1 }, a], { a: 1 }).amount === 3499 && S([o, a, x], { a: 1, x: 1 }).amount === 500 && S([x], { x: 1 }).amount === 500
            && [...m.exchangeReturnDefaults([o, a, x], "a")].join() === "o" && m.exchangeReturnDefaults([o, a], null) === null,
            "Değişim iadesi: tutulmayan (ücretsiz) çift geri gelince iade 0; iki çift gelirse bir çiftin bedeli; varsayılan seçili yalnız tutulmayan çift");
        }
        const pg = (await import("node:fs")).readFileSync(new URL("../../src/app/admin/orders/page.tsx", import.meta.url), "utf8");
        ok(/returnRefundSuggestion\(items as any, selOf\(ret\)\)/.test(pg) && /exchangeReturnDefaults\(items as any, kase\.keep_item_id\)/.test(pg),
          "“İade al” ekranı değişim çiftini tanıyor (öneri + varsayılan seçim)", "İade al ekranı eski hesapla");
        // Sıradaki adım: değişim bitince (ücretsiz çift geri geldi) "Ücret iadesi yap" işi açılmaz; tutulan çift de gelirse açılır
        {
          let nx = null;
          try { nx = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url)); } catch { /* eski Node */ }
          if (nx) {
            const base = { channel: "site", status: "processing", payment_status: "paid", shipment_status: "delivered", invoice_status: "invoiced", total_amount: 3499, refunded_amount: 0, fit_status: "ok", created_at: new Date().toISOString() };
            const ex = [{ id: "o", quantity: 1, returned_qty: 1 }, { id: "a", quantity: 1, returned_qty: 0, exchange_of: "o" }];
            const done = nx.orderNextStep({ ...base, order_items: ex });
            const later = nx.orderNextStep({ ...base, order_items: [ex[0], { ...ex[1], returned_qty: 1 }] });
            ok(!done.actions.some((x) => x.key === "refund") && later.actions.some((x) => x.key === "refund"),
              "Değişim bitince ücret iadesi işi açılmıyor; tutulan çift de iade gelince “Ücret iadesi yap” açılıyor", `${done.stage} / ${later.stage}`);
            // Pano: "Ücret iadesi yapılacak" ayrı satır (Bekleyen sipariş işinden düşülür) — kullanıcı 2026-11-14
            const dash = (await import("node:fs")).readFileSync(new URL("../../src/app/admin/page.tsx", import.meta.url), "utf8");
            ok(nx.isRefundDue(later) && !nx.isRefundDue(done) && /label: "Ücret iadesi yapılacak", href: "\/admin\/orders\?iade=refund_due"/.test(dash) && !nx.isGeneralOrderTodo(later, false) && /todoRow\("ship"\)/.test(dash),
              "Pano: “Ücret iadesi yapılacak” ayrı satırda (sipariş listesinde aynı filtre), bekleyen sipariş işinde ikinci kez sayılmıyor", "pano satırı eksik");
            // KISMİ İADE (2026-11-14, YH24721): iki farklı ürünün biri iade geldi, kargo "Teslim edildi"de kaldı → pano ve liste
            // ürün satırlarını (ret_items) okuyup "Ücret iadesi yapılacak" saymalı; öneri yalnız iade gelen ürünün bedeli
            const part2 = nx.orderNextStep({ ...base, total_amount: 6998, order_items: [{ id: "x", quantity: 1, returned_qty: 1 }, { id: "y", quantity: 1, returned_qty: 0 }] });
            const ordersPg = (await import("node:fs")).readFileSync(new URL("../../src/app/admin/orders/page.tsx", import.meta.url), "utf8");
            const emb = await rest("orders?select=id,ret_items:order_items(id,quantity,returned_qty,exchange_of,unit_price)&limit=1", { token: F.admin.token });
            ok(nx.isRefundDue(part2) && emb.status === 200
              && /ret_items:order_items\(id, quantity, returned_qty, exchange_of, unit_price\)/.test(dash) && /order_items: o\.ret_items \?\? null/.test(dash)
              && (ordersPg.match(/ret_items:order_items\(id, quantity, returned_qty, exchange_of, unit_price\)/g) || []).length === 3 && /order_items: o\.order_items \?\? o\.ret_items \?\? null/.test(ordersPg)
              && /mode === "refund" \? String\(refundSuggest\.cash\)/.test(ordersPg) && !/"Bekleyen İşlerim", openOrders\.length/.test(dash),
              "Kısmi iade (kargo teslim edildi): pano ve sipariş listesi ürün satırlarından görüp “Ücret iadesi yapılacak” sayıyor; öneri iade gelen ürünün bedeli; panodaki “Bekleyen İşlerim” listesi kalktı",
              `${part2.stage} · embed HTTP ${emb.status}`);
            ok(/sStatus !== "returned" && paidReturnedUnits\(order\.order_items \?\? \(order as any\)\.ret_items \?\? null\) > 0/.test(ordersPg) && />Kısmi iade geldi<\/span>/.test(ordersPg)
              && nx.paidReturnedUnits(part2.order_items ?? [{ id: "x", quantity: 1, returned_qty: 1 }, { id: "y", quantity: 1, returned_qty: 0 }]) === 1,
              "Sipariş listesinde kısmi iade rozeti (kargo “Teslim edildi”de kalsa da “Kısmi iade geldi” görünür)", "rozet eksik");
          }
        }
        // Değişim siparişinde ücretsiz çift: hakediş matrahına girmez; sonradan iade faturasında "satış faturasında yok" hatası vermez
        const po = (await import("node:fs")).readFileSync(new URL("../../src/app/api/admin/affiliate/payout/route.ts", import.meta.url), "utf8");
        const pi = (await import("node:fs")).readFileSync(new URL("../../src/lib/parasut-invoice.ts", import.meta.url), "utf8");
        ok(/if \(it\.exchange_of\) continue;/.test(po) && /q > 0 && !exPid\.has\(pid\)/.test(pi) && /returned_qty, unit_price, exchange_of/.test(pi),
          "Değişim siparişi: komisyon tek çift üzerinden; tutulan çift sonradan iade edilince iade faturası ücretsiz çifti aramıyor", "hakediş matrahı / iade faturası değişim çiftini sayıyor");
      });

      // TRENDYOL MÜŞTERİ SORULARI (2026-11-14, MIG 20261184): sorular 5 dk'da bir çekilir, Mesajlar › Trendyol soruları'nda
      // cevaplanır. Testte Trendyol'a GERÇEK cevap gitmez: yalnız gönderim öncesi kurallar (kısa / uyarı / durum) denenir.
      await part("Trendyol müşteri soruları (soru-cevap)", async () => {
        let m = null;
        try { m = await import(new URL("../../src/lib/marketplace/qna-rules.ts", import.meta.url)); } catch { /* eski Node */ }
        if (m) {
          const a = m.answerProblems("Kısa"), b = m.answerProblems("Merhaba, bu model kalıbı dar; bir numara büyük almanızı öneririz."),
            c = m.answerProblems("Bize 0532 123 45 67 numarasından ya da www.yerihisset.com adresinden ulaşın"), d = m.answerProblems("x".repeat(2001));
          ok(a.errors.length > 0 && !b.errors.length && !b.warnings.length && c.warnings.length >= 2 && !c.errors.length && d.errors.length > 0,
            "Soru-cevap kuralı: 10–2000 karakter; telefon / site adresi uyarısı (pazaryeri reddeder); normal cevapta uyarı yok");
        }
        const ext = `RGT${RUN.toUpperCase()}Q`;
        const qid = insert("marketplace_questions", { channel: "trendyol", external_id: ext, status: "WAITING_FOR_ANSWER", question: "REGRESYON-TEST 38 numara kalıbı nasıl?", product_name: "REGRESYON-TEST Ayakkabı", asked_at: new Date().toISOString() });
        const A = (body, token = F.admin.token) => api("/api/admin/marketplace-questions", { token, body });
        const mem = await A({ op: "answer", id: qid, text: "Merhaba, kalıp standarttır." }, F.member.token);
        const short = await A({ op: "answer", id: qid, text: "Kısa" });
        const warn = await A({ op: "answer", id: qid, text: "Bize 0532 123 45 67 numarasından ulaşabilirsiniz, yardımcı oluruz." });
        sql(`UPDATE public.marketplace_questions SET status = 'ANSWERED' WHERE id = ${lit(qid)}`);
        const done = await A({ op: "answer", id: qid, text: "Merhaba, kalıp standarttır, kendi numaranızı alabilirsiniz." });
        const tg = num(`SELECT count(*) FROM public.telegram_outbox WHERE topic = 'customer_message' AND ref_id = ${lit(qid)}`);
        ok(mem.status === 403 && short.status === 400 && warn.status === 409 && (warn.json?.warnings || []).length > 0 && done.status === 400
          && one(`SELECT answer IS NULL FROM public.marketplace_questions WHERE id = ${lit(qid)}`) === "t" && tg === 1,
          "Trendyol sorusu: üye cevaplayamaz; kısa cevap reddedilir; telefonlu cevapta uyarı (onaysız gitmez); cevaplanmış soruya ikinci cevap yok; yeni soru Telegram “Müşteri mesajı”na düşer",
          `üye ${mem.status} · kısa ${short.status} · uyarı ${warn.status} · cevaplı ${done.status} · telegram ${tg}`);
        sql(`DELETE FROM public.telegram_outbox WHERE ref_id = ${lit(qid)}; DELETE FROM public.marketplace_questions WHERE id = ${lit(qid)};`);
        const fs = await import("node:fs");
        const cron = fs.readFileSync(new URL("../../src/app/api/cron/marketplace-sync/route.ts", import.meta.url), "utf8");
        const dash = fs.readFileSync(new URL("../../src/app/admin/page.tsx", import.meta.url), "utf8");
        const msg = fs.readFileSync(new URL("../../src/app/admin/messages/page.tsx", import.meta.url), "utf8");
        ok(/getMinutes\(\) % 5 === 1\)[\s\S]{0,80}syncTrendyolQuestions\(supabase\)/.test(cron) && /n: msgCount \+ qnaCount, label: "Cevaplanacak mesaj \/ soru"/.test(dash) && /"\/admin\/messages\?kanal=trendyol"/.test(dash)
          && /<MarketplaceQuestions \/>/.test(msg),
          "Sorular 5 dk'da bir çekiliyor; panoda “Cevaplanacak mesaj / soru”da sayılıyor; Mesajlar'da “Trendyol soruları” sekmesi", "cron / pano / sekme eksik");
        // Soru kartı fotoğrafı (2026-11-15): Trendyol adresi açılmıyordu → önce sitedeki ürün görseli, sonra Trendyol (yol ise CDN öneki), açılmazsa gri kutu
        const qc = fs.readFileSync(new URL("../../src/components/admin/MarketplaceQuestions.tsx", import.meta.url), "utf8");
        ok(/\[siteImg, trendyolImg\(r\.image_url\)\]/.test(qc) && /onError=\{\(\) => setImgIdx/.test(qc) && /from\("products"\)\.select\("id, image_url, images"\)/.test(qc)
          && /https:\/\/cdn\.dsmcdn\.com/.test(qc),
          "Trendyol soru kartında fotoğraf: önce sitedeki ürün görseli, açılmazsa sıradaki / gri kutu (kırık simge yok)", "görsel sırası eksik");
      });

      // ESKİ WORDPRESS ADRESLERİ (2026-11-15, canlıya geçiş): Google / Instagram'daki eski bağlantılar 404'e düşmesin → 301
      // E-POSTA ONAYI (2026-11-15, MIG 20261185): müşteriye ilk kez giden tür onaya düşer; "Gönder" = gider + tür onaylanır
      await part("E-posta onayı: ilk kez giden e-posta türü onayıma düşer", async () => {
        const K = `regresyon_test_${RUN}`;
        const mk = (rcpt) => one(`INSERT INTO public.email_approvals (kind, recipient, subject, html, payload) VALUES (${lit(K)}, ${lit(rcpt)}, 'REGRESYON-TEST onay', '<p>REGRESYON-TEST</p>', ${lit(JSON.stringify({ from: "test@yerihisset.test", to: rcpt }))}::jsonb) RETURNING id`);
        const id1 = mk("onay-a@yerihisset.test"), id2 = mk("onay-b@yerihisset.test");
        try {
          const g = await api("/api/admin/email-approvals", { method: "GET", token: F.admin.token });
          ok(g.status === 200 && (g.json?.pending || []).some((r) => r.id === id1), "Onay bekleyen e-posta listede (yönetici)", why(g));
          const pv = await api(`/api/admin/email-approvals?id=${id1}`, { method: "GET", token: F.admin.token });
          ok(pv.status === 200 && /REGRESYON-TEST/.test(pv.json?.html || ""), "E-postanın içeriği önizlenebiliyor", why(pv));
          const mg = await api("/api/admin/email-approvals", { method: "GET", token: F.member.token });
          const ms = await api("/api/admin/email-approvals", { token: F.member.token, body: { op: "send", id: id1 } });
          ok((mg.status === 401 || mg.status === 403) && (ms.status === 401 || ms.status === 403), "Üye onay listesini göremiyor / gönderemiyor", `GET ${mg.status} · POST ${ms.status}`);
          ok(num(`SELECT count(*) FROM public.email_approvals WHERE id IN (${lit(id1)}, ${lit(id2)}) AND status = 'pending'`) === 2, "Onay bekleyen tablo dışarıya kapalı, kayıtlar duruyor", "durum değişti");
          // Test adresine e-posta asla gitmez → "Gönder" başarısız olur ve tür ONAYLANMAZ
          const sd = await api("/api/admin/email-approvals", { token: F.admin.token, body: { op: "send", id: id1 } });
          ok(sd.status === 400 && one(`SELECT status FROM public.email_approvals WHERE id = ${lit(id1)}`) === "failed"
            && num(`SELECT count(*) FROM public.email_approved_kinds WHERE kind = ${lit(K)}`) === 0,
            "Gönderilemeyen e-postada tür onaylanmıyor (test adresine e-posta gitmez)", why(sd));
          const ds = await api("/api/admin/email-approvals", { token: F.admin.token, body: { op: "discard", id: id2 } });
          ok(ds.status === 200 && one(`SELECT status FROM public.email_approvals WHERE id = ${lit(id2)}`) === "discarded", "“Gönderme” → e-posta gitmez, kayıt kapanır", why(ds));
        } finally {
          sql(`DELETE FROM public.email_approvals WHERE kind = ${lit(K)}; DELETE FROM public.email_approved_kinds WHERE kind = ${lit(K)}; DELETE FROM public.telegram_outbox WHERE topic = 'email_approval' AND ref_id IN (${lit(id1)}, ${lit(id2)});`);
        }
        const fs = await import("node:fs");
        const rd = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
        const mgd = rd("src/lib/mail-guard.ts"), nt = rd("src/lib/notifications.ts"), dash = rd("src/app/admin/page.tsx"), tg = rd("src/lib/telegram.ts");
        const lockAt = mgd.indexOf("if (blocked.length) throw new EmailLockedError(blocked);"), gateAt = mgd.indexOf("holdForApproval(opts, kind, customers)");
        ok(lockAt > 0 && gateAt > lockAt && /!r && !mode\.approved && st\.approval/.test(mgd) && /filter\(\(e\) => !st\.allow\.has\(e\)\)/.test(mgd),
          "Onay kontrolü e-posta kilidinden sonra; yönetici adresleri, deneme yönlendirmesi ve onaylı gönderim onaya düşmez", "sıra / koşul değişmiş");
        ok(/<!--yh-tpl:\$\{trigger\}-->/.test(nt) && (nt.match(/\[TEMPLATE_HEADER\]/g) || []).length >= 9,
          "E-postalar türünü taşıyor (başlık / şablon işareti)", "tür işareti eksik");
        ok(!/headers: \{ \[TEMPLATE_HEADER\]: "[a-z_]+" \}, \/\/ e-posta onayı türü \(mail-guard\)\r?\n(?:[^\n]*\r?\n){0,6}\s*headers: listUnsubHeader/.test(nt),
          "Tür başlığı abonelik başlığıyla ezilmiyor", "aynı e-postada iki headers alanı");
        ok(/label: "Onay bekleyen e-posta", href: "\/admin\/email-onay"/.test(dash) && /key: "email_approval"/.test(tg) && /email_approval: true/.test(tg),
          "Panoda “Onay bekleyen e-posta”; Telegram “E-posta onayı” konusu varsayılan açık", "pano / Telegram eksik");
      });

      // MAĞAZA MOBİL (2026-11-16, MIG 20261187): tek satır süzgeç + alttan panel, kart düğmesi fotoğrafın altında, kategori sırası
      await part("Mağaza (mobil): tek satır süzgeç, düğme fotoğrafın altında, kategori sırası", async () => {
        const fs = await import("node:fs");
        const g = fs.readFileSync(new URL("../../src/components/SizeFilterGrid.tsx", import.meta.url), "utf8");
        const mg = fs.readFileSync(new URL("../../src/app/magaza/[segment]/page.tsx", import.meta.url), "utf8");
        ok(/\{effSize \? `Numara: \$\{effSize\}` : "Numaranı seç"\}/.test(g) && /aria-label=\{sheet === "size" \? "Numara seç"/.test(g) && /sizeFirst \? "hidden md:flex" : "flex"/.test(g),
          "Mobil mağazada Numara / Kategori / Marka tek satırda, seçim alttan açılan panelde", "SizeFilterGrid mobil süzgeç");
        ok(/md:hidden w-full h-10 mb-3[^\n]*\r?\n\s*<ShoppingBag size=\{15\} \/> Sipariş ver/.test(g) && (g.match(/w-\[92%\] md:w-\[88%\] hidden md:flex/g) || []).length === 2 && /transition-all hidden md:flex items-center/.test(g),
          "Mobil kartta fotoğraf üstünde düğme yok; “Sipariş ver” fotoğrafın altında", "kart düğmeleri");
        // 2026-11-21: stokta olmayanın "haber ver" düğmesi yeşil değil (yeşil = satın al); numara seçiliyken numarasız ürün (aksesuar) yok
        const notify = g.slice(g.indexOf("onClick={() => onNotify(product)}"), g.indexOf("Gelince haber ver"));
        ok(notify.length > 0 && !/bg-olive-600/.test(notify) && /bg-white border border-slate-300/.test(notify) && !/hasSizes/.test(g) && /if \(sizeVars\.length === 0\) continue;/.test(g),
          "Stokta olmayan kartın düğmesi yeşil değil; numara seçiliyken aksesuar (numarasız ürün) listelenmiyor", "SizeFilterGrid haber ver düğmesi / numarasız ürün");
        ok(/a\.sort - b\.sort \|\| a\.name\.localeCompare/.test(g) && /categories!inner\(id, name, slug, segment, sort_order\)/.test(mg),
          "Kategoriler ve “Hepsi” listesi paneldeki sırayla", "kategori sırası");
        ok(/hidden md:flex flex-wrap items-center justify-between/.test(mg) && /md:hidden mt-12 space-y-3/.test(mg) && fs.existsSync(new URL("../../src/app/products/[slug]/loading.tsx", import.meta.url)),
          "Mobilde gezinti yolu ve açıklama altta; ürün sayfası açılırken “yükleniyor” görünümü", "mağaza üst kısmı / loading.tsx");
        const cats = one("SELECT count(*) FROM public.categories WHERE sort_order IS NOT NULL");
        ok(Number(cats) > 0, "Kategori sırası alanı veritabanında", `kayıt: ${cats}`);
      });

      // FIRSATLAR / BİLGİ BANKASI AÇ-KAPA (2026-11-15, MIG 20261186) + Sistem / E-posta denemesi Ayarlar'da
      await part("Fırsatlar / Bilgi Bankası menüden kapatılabiliyor; Sistem Ayarlar'da", async () => {
        const bad = await api("/api/admin/section-flags", { token: F.admin.token, body: { field: "role", value: true } });
        const mb = await api("/api/admin/section-flags", { token: F.member.token, body: { field: "kb_enabled", value: true } });
        ok(bad.status === 400 && (mb.status === 401 || mb.status === 403), "Aç-kapa ucu yalnız yönetici + yalnız iki ayar", `geçersiz ${bad.status} · üye ${mb.status}`);
        const fs = await import("node:fs");
        const rd = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
        const nav = rd("src/components/Navbar.tsx"), tab = rd("src/components/MobileTabBar.tsx"), foot = rd("src/components/Footer.tsx"), sm = rd("src/app/sitemap.ts");
        const fp = rd("src/app/firsatlar/page.tsx"), kp = rd("src/app/bilgi-bankasi/page.tsx"), lay = rd("src/app/admin/layout.tsx"), st = rd("src/app/admin/settings/page.tsx");
        ok(/useSectionFlags\(\)/.test(nav) && /useSectionFlags\(\)/.test(tab) && /flags\.kb && <li>/.test(foot) && /flags\.deals && <li>/.test(foot)
          && /!flags\.kb \? \[\]/.test(sm) && /flags\.deals \? \{\} : \{ robots: \{ index: false/.test(fp) && /flags\.kb \? \{\} : \{ robots: \{ index: false/.test(kp),
          "Kapalıyken Fırsatlar / Bilgi Bankası menülerde ve site haritasında yok, sayfa noindex", "menü / harita / noindex bağlantısı eksik");
        ok(!/href="\/admin\/system"/.test(lay) && !/href="\/admin\/crm\/email-test"/.test(lay) && /activeTab === "system"\s+&& <SystemPage \/>/.test(st)
          && /activeTab === "email-approval" && <EmailApprovals \/>/.test(st) && /activeTab === "email-test"\s+&& <EmailTestPage \/>/.test(st),
          "Sistem, E-posta denemesi, E-posta onayı Ayarlar sekmelerinde (sol menüde değil)", "menü taşıması eksik");
        const hct = rd("src/components/admin/settings/HomeContentTab.tsx"), up = rd("src/components/admin/settings/ImageUploadInput.tsx");
        ok(/if \(k === "image"[^)]*\) return [^\n]*<ImageUploadInput /.test(hct) && /storage\.from\("site"\)\.upload\(/.test(up) && /\^image\\\//.test(up) && /5 \* 1024 \* 1024/.test(up),
          "Ana sayfa prensip görseli panelden yüklenebiliyor (yalnız görsel, en çok 5 MB)", "yükleme düğmesi eksik");
        const ps = rd("src/components/PrincipleStories.tsx"), hcf = rd("src/config/homeContent.ts");
        ok(/storyFullscreen: false/.test(hcf) && (hcf.match(/imageTall: ""/g) || []).length === 5 && /const full = !!P\.storyFullscreen/.test(ps) && /it\.imageTall \|\| it\.image/.test(ps)
          && /text-\[26px\][^\n]*>\{P\.eyebrow\}</.test(ps) && !/text-white drop-shadow/.test(ps) && !/\{idx \+ 1\} \/ \{items\.length\}/.test(ps) && !/>Mağazanı seç<\/h2>/.test(ps) && !/Kimin için bakıyorsun/.test(ps)
          && (hcf.match(/shiftUp: 0,/g) || []).length === 5 && /Math\.max\(-25, Math\.min\(25,/.test(ps) && /translateY\(\$\{-shift\}%\)/.test(ps) && /from-\[#F4EFE6\] via-\[#F4EFE6\]\/85/.test(ps)
          && /k === "image" \|\| k === "imageTall"/.test(hct),
          "Hikâye tam ekran seçeneği (varsayılan kapalı; dik görsel, yoksa yatay görsel kırpılır; panelden yüklenir)", "tam ekran hikâye eksik");
        // "Geleneksel / Barefoot" etiketi kalktı (kullanıcı 2026-11-16: görseller karşılaştırma değil, gereksiz)
        ok(!/labelLeft|labelRight/.test(hcf + hct + ps) && !/PrincipleImage/.test(ps + rd("src/components/PrincipleCarousel.tsx")),
          "Prensip görsellerinde 'Geleneksel / Barefoot' etiketi yok", "etiket geri gelmiş");
      });

      await part("Eski site adresleri yeni sayfalara yönleniyor (301)", async () => {
        const loc = async (p) => { try { const r = await fetch(t.APP + p, { redirect: "manual", signal: AbortSignal.timeout(20000) }); return { status: r.status, to: r.headers.get("location") || "" }; } catch (e) { return { status: 0, to: String(e?.message || e) }; } };
        const ends = (r, want) => r.status === 301 && (r.to === want || r.to.endsWith(want));
        const prod = one(`SELECT slug || '|' || lower(model_code) FROM public.products WHERE is_active AND model_code ~ '^[A-Za-z]{2,}[A-Za-z0-9]*[0-9]$' AND slug IS NOT NULL ORDER BY created_at LIMIT 1`);
        if (prod) {
          const [pslug, code] = prod.split("|");
          const r = await loc(`/urun/eski-urun-adi-${code}`);
          ok(ends(r, `/products/${pslug}`), "Eski ürün adresi (/urun/…-modelkodu) aynı model koduyla yeni ürün sayfasına yönleniyor", `HTTP ${r.status} → ${r.to}`);
        } else add("warn", "Model kodlu etkin ürün yok — eski ürün adresi yönlendirmesi denenemedi");
        const cases = [["/urun/olmayan-urun-zz99", "/magaza"], ["/urun-kategori/cocuk", "/magaza/ilkadim"], ["/urun-etiketi/siyah", "/ara?q=siyah"],
          ["/urun-etiketi/attipas", "/marka/attipas"], ["/hesabim", "/account"], ["/hesabim/orders", "/account"], ["/alisveris-sepeti", "/sepet"],
          ["/mesafeli-satis-sozlesmesi", "/mesafeli-satis"], ["/teslimat-ve-iade-sartlari", "/iade-degisim"], ["/wishlist", "/favoriler"], ["/tag/barefoot", "/bilgi-bankasi"]];
        const bad = [];
        for (const [from, to] of cases) { const r = await loc(from); if (!ends(r, to)) bad.push(`${from} → ${r.status} ${r.to} (beklenen ${to})`); }
        const post = await loc("/dogru-is-icin-dogru-arac");
        if (!(post.status === 301 && /\/bilgi-bankasi(\/dogru-is-icin-dogru-arac)?$/.test(post.to))) bad.push(`eski yazı → ${post.status} ${post.to}`);
        ok(!bad.length, "Eski kategori / etiket / sayfa / yazı adresleri karşılığına yönleniyor", bad.join(" · "));
        const nf = await loc("/olmayan-sayfa-regresyon");
        ok(nf.status === 404, "Bilinmeyen adres yine 404 (her şey ana sayfaya atılmıyor)", `HTTP ${nf.status}`);
        const fs = await import("node:fs");
        const cfg = fs.readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
        const lib = fs.readFileSync(new URL("../../src/lib/legacy-redirect.ts", import.meta.url), "utf8");
        const keys = [...(lib.match(/LEGACY_PAGES[\s\S]*?\n\};/)?.[0].matchAll(/^\s+"([a-z0-9-]+)":/gm) ?? [])].map((m) => m[1]).sort().join("|");
        const posts = [...(lib.match(/LEGACY_POSTS = \[[\s\S]*?\];/)?.[0].matchAll(/"([a-z0-9-]+)"/g) ?? [])].map((m) => m[1]).sort().join("|");
        const cPages = (cfg.match(/const pages = "([^"]+)"/)?.[1] || "").split("|").sort().join("|");
        const cPosts = (cfg.match(/const posts = "([^"]+)"/)?.[1] || "").split("|").sort().join("|");
        // Canlıya geçiş betikleri (2026-11-15): Caddy bloğu güvenli eklenir (yedek + doğrulama + geri alma), www → kök, şifre kapısı / noindex yok
        const gc = fs.readFileSync(new URL("../../scripts/golive-caddy.sh", import.meta.url), "utf8");
        const ge = fs.readFileSync(new URL("../../scripts/golive-env.sh", import.meta.url), "utf8");
        const liveBlock = gc.slice(gc.indexOf("yerihisset.com {"), gc.indexOf("www.yerihisset.com {"));
        ok(/caddy validate/.test(gc) && /cp "\$BACKUP" "\$CF"/.test(gc) && /redir https:\/\/yerihisset\.com\{uri\} permanent/.test(gc)
          && !/basic_auth|noindex/i.test(liveBlock) && /reverse_proxy 127\.0\.0\.1:3000/.test(liveBlock) && /respond @wpbot 410/.test(liveBlock) && /dig \+short.*@"\$ns" yerihisset\.com/.test(gc)
          && /NEXT_PUBLIC_SITE_URL https:\/\/yerihisset\.com/.test(ge) && /IYZICO_BASE_URL https:\/\/api\.iyzipay\.com/.test(ge) && !/IYZICO_API_KEY [^ ]/.test(ge),
          "Canlıya geçiş betikleri: Caddy bloğu yedekli + doğrulamalı, şifre kapısı / noindex yok, www → kök; ayar betiği anahtar yazmıyor", "betik değişmiş");
        ok(keys && keys === cPages && posts && posts === cPosts, "next.config yönlendirme listesi ile eski adres kuralları aynı", `sayfa ${cPages === keys ? "aynı" : "FARKLI"} · yazı ${cPosts === posts ? "aynı" : "FARKLI"}`);
      });

      // YÖNETİCİ İZLEME (2026-11-14): yeni yönetici beklenmiyor → bir hesaba yönetici yetkisi verilirse dakikalık işleyici
      // Telegram'a "YENİ YÖNETİCİ" gönderir (konu seçiminden bağımsız, kapatılamaz). Testin yöneticisi işaretle hariç.
      await part("Güvenlik: yönetici izleme (Telegram)", async () => {
        const fs = await import("node:fs");
        const tg = fs.readFileSync(new URL("../../src/lib/telegram.ts", import.meta.url), "utf8");
        const card = fs.readFileSync(new URL("../../src/components/admin/settings/TelegramCard.tsx", import.meta.url), "utf8");
        const sum = fs.readFileSync(new URL("../../src/app/api/admin/dashboard-summary/route.ts", import.meta.url), "utf8");
        const mark = one(`SELECT count(*) FROM public.telegram_state WHERE key = ${lit(`admin_watch_test:${F.admin.id}`)}`);
        ok(/\n  try \{ out\.sent \+= await scanAdminRoles\(sb, cfg\); \}/.test(tg) && /\.eq\("role", "admin"\)/.test(tg) && /YENİ YÖNETİCİ/.test(tg)
          && /if \(sent\) await setState\(sb, "admin_ids", cur\)/.test(tg) && /Güvenlik: yeni yönetici/.test(card) && mark === "1",
          "Yeni yönetici → Telegram uyarısı (her zaman açık, konu seçimine bağlı değil; gönderilemezse sonraki dakika yeniden); test yöneticisi işaretli",
          `test işareti ${mark}`);
        ok(/affiliate: "Satış Ortağı"/.test(sum) && /yonetici: "Yönetici"/.test(sum),
          "Panodaki Kişiler kartında “Affiliate” yerine “Satış Ortağı”");
      });

      await part("Kampanya e-postası izni", async () => {
        const mc = (uid) => row(`SELECT marketing_consent AS c, marketing_consent_source AS s FROM public.profiles WHERE id = ${lit(uid)}`) || {};
        const logs = (uid) => num(`SELECT count(*) FROM public.marketing_consent_log WHERE user_id = ${lit(uid)}`);
        // E-postadaki bağlantının imzası (src/lib/marketing-consent.ts ile aynı kural)
        const tok = (uid) => `${uid}.${createHmac("sha256", `marketing-consent:${process.env.SUPABASE_SERVICE_ROLE_KEY || ""}`).update(uid).digest("base64url").slice(0, 32)}`;

        ok(mc(F.member.id).c === false, "Varsayılan: izin yok", JSON.stringify(mc(F.member.id)));
        const anon = await api("/api/marketing-consent", { body: { granted: true } });
        ok(anon.status === 401, "Girişsiz ve bağlantısız izin verilemiyor", why(anon));
        const a = await api("/api/marketing-consent", { token: F.member.token, body: { granted: true } });
        ok(a.status === 200 && mc(F.member.id).c === true && mc(F.member.id).s === "account" && logs(F.member.id) === 1, "Hesabım'dan izin verildi + ispat kaydı", `${why(a)} ${JSON.stringify(mc(F.member.id))}, kayıt ${logs(F.member.id)}`);
        const p = await rest(`profiles?id=eq.${F.member.id}`, { token: F.member.token, method: "PATCH", headers: { Prefer: "return=representation" }, body: { marketing_consent: false } });
        ok(mc(F.member.id).c === true, "İzin tarayıcıdan doğrudan değiştirilemiyor (kayıtsız)", `HTTP ${p.status} — profiles.marketing_consent istemciye açık`);

        const g = await api(`/api/marketing-consent?t=${encodeURIComponent(tok(F.member.id))}`, { method: "GET" });
        ok(g.status === 200 && g.json?.granted === true && /•/.test(g.json?.email || ""), "E-posta bağlantısı durumu okuyor (adres maskeli)", `${why(g)} ${JSON.stringify(g.json)}`);
        const out = await api("/api/marketing-consent", { body: { t: tok(F.member.id), granted: false } });
        ok(out.status === 200 && mc(F.member.id).c === false && mc(F.member.id).s === "email_link" && logs(F.member.id) === 2, "E-posta bağlantısıyla kampanyadan çıkış", `${why(out)} ${JSON.stringify(mc(F.member.id))}`);
        const bad = await api("/api/marketing-consent", { body: { t: tok(F.member.id).slice(0, -2) + "xx", granted: true } });
        ok(bad.status === 400 && mc(F.member.id).c === false, "Değiştirilmiş bağlantı reddediliyor", why(bad));
        const page = await api(`/kampanya-izni?t=${encodeURIComponent(tok(F.member.id))}`, { method: "GET" });
        ok(page.status === 200, "Kampanya izni sayfası açılıyor", `HTTP ${page.status}`);

        // Ödeme sayfasındaki kutu: üye ve misafir siparişinde izin kaydedilir
        const r = await order([MAIN(1)], { marketingConsent: true });
        ok(!!r.json?.orderId && mc(F.member.id).c === true && mc(F.member.id).s === "checkout", "Siparişte işaretlenen kutu izni kaydetti", `${why(r)} ${JSON.stringify(mc(F.member.id))}`);
        const r0 = await order([MAIN(1)]);
        ok(!!r0.json?.orderId && mc(F.member.id).c === true, "Kutu işaretlenmeden verilen sipariş izni geri almıyor", JSON.stringify(mc(F.member.id)));
        const ge = `rgt-izin-${RUN}@${DOMAIN}`;
        const gr = await api("/api/orders/create", {
          headers: { "x-forwarded-for": F.ip },
          body: { items: [MAIN(1)], guest: { email: ge, firstName: "Elif", lastName: "Deneme", phone: "5551234568", city: "İstanbul", district: "Kadıköy", addressDetail: "Moda Caddesi No 14 Daire 2" }, paymentMethod: "bank_transfer", _hp: "", _t: 6000, marketingConsent: true },
        });
        const gid = one(`SELECT id FROM public.profiles WHERE email = ${lit(ge)}`);
        ok(gr.status === 200 && gid && mc(gid).c === true, "Misafir siparişinde izin kaydedildi", `${why(gr)} ${gid ? JSON.stringify(mc(gid)) : "profil yok"}`);
      });

      await part("Kampanya e-postası kuralı: izinsize gitmez, bülten izni, abonelikten çık", async () => {
        // Kuyruktaki kampanya e-postası izinsiz alıcıya GÖNDERİLMEZ (gönderim anında "skipped") — src/lib/marketing-mail.ts
        sql(`UPDATE public.profiles SET marketing_consent = false, marketing_consent_at = NULL WHERE id = ${lit(F.member.id)}`);
        const qid = one(`INSERT INTO public.email_queue (kind, recipient_email, subject, html_body, status) VALUES ('campaign', ${lit(F.member.email)}, 'REGRESYON-TEST kampanya', '<p>x</p>', 'pending') RETURNING id`);
        const cr = await api("/api/cron/process-email-queue", { headers: { "x-cron-secret": process.env.CRON_SECRET || "" } });
        const st = one(`SELECT status || ':' || coalesce(error_message, '') FROM public.email_queue WHERE id = ${lit(qid)}`);
        ok(cr.status === 200 && String(st).startsWith("skipped"), "İzinsiz üyeye kampanya e-postası gitmiyor", `HTTP ${cr.status} · ${st}`);
        sql(`DELETE FROM public.email_queue WHERE id = ${lit(qid)}`);
        // Bülten ÇİFT ONAY (güvenlik 2026-11-16): form izni YAZMAZ — kişi kaydı izinsiz açılır, adrese onay e-postası
        // gider; izin e-postadaki imzalı bağlantıda "Evet"e basınca yazılır (hoş geldin e-postası o an)
        const ne = `rgt-bulten-${RUN}@${DOMAIN}`;
        // Bülten formu görünmez doğrulama (2026-11-29, src/lib/pow-core.ts): tarayıcı gibi bulmacayı al + çöz, düğmeye basılmış (_s)
        const nlBody = async (email, ip) => {
          const ch = (await api("/api/pow", { method: "GET", headers: { "x-forwarded-for": ip } })).json || {};
          const zero = (buf, bits) => { let n = 0; for (const b of buf) { if (b === 0) { n += 8; continue; } n += Math.clz32(b) - 24; break; } return n >= bits; };
          let nonce = 0;
          while (ch.salt && !zero(createHash("sha256").update(`${ch.salt}|${email.trim().toLowerCase()}|${nonce}`).digest(), ch.bits) && nonce < 5e6) nonce++;
          return { email, _hp: "", _t: 6000, _s: 1, pow: ch.salt ? { ...ch, nonce: String(nonce) } : null };
        };
        const csig = (id) => createHmac("sha256", `contact-marketing-consent:${process.env.SUPABASE_SERVICE_ROLE_KEY || ""}`).update(id).digest("base64url").slice(0, 32);
        const nl = await api("/api/newsletter", { headers: { "x-forwarded-for": F.ip }, body: await nlBody(ne, F.ip) });
        const c = row(`SELECT id, marketing_consent AS mc FROM public.contacts WHERE email = ${lit(ne)}`);
        ok(nl.status === 200 && nl.json?.result === "confirm_sent" && /onay bağlantısı/.test(nl.json?.message || "") && c?.id && c.mc === false,
          "Bülten formu izni yazmıyor: kişi kaydı izinsiz, “onay bağlantısı gönderdik”", `${why(nl)} ${nl.json?.result} ${JSON.stringify(c)}`);
        if (c?.id) {
          // E-postadaki onay bağlantısı ("c." önekli imzalı) → izin
          const yes = await api("/api/marketing-consent", { body: { t: `c.${c.id}.${csig(c.id)}`, granted: true } });
          ok(yes.status === 200 && row(`SELECT marketing_consent AS mc FROM public.contacts WHERE id = ${lit(c.id)}`)?.mc === true,
            "Onay bağlantısıyla bülten izni yazılıyor", why(yes));
          // "Abonelikten çık" bağlantısı
          const un = await api("/api/marketing-consent", { body: { t: `c.${c.id}.${csig(c.id)}`, granted: false } });
          const c2 = row(`SELECT marketing_consent AS mc, marketing_opt_out_at IS NOT NULL AS out FROM public.contacts WHERE id = ${lit(c.id)}`);
          ok(un.status === 200 && c2?.mc === false && c2?.out === true, "Abonelikten çık bağlantısı çalışıyor", `${why(un)} ${JSON.stringify(c2)}`);
        }
        // Çıkmış kişi formla yeniden abone EDİLEMEZ (yalnız yeni onay e-postası); onaylayınca "zaten listemizde";
        // kampanya iznini kapatmış üyenin kararını bülten formu ezmez (Hesabım'a yönlendirir)
        const nl2 = await api("/api/newsletter", { headers: { "x-forwarded-for": F.ip }, body: await nlBody(ne, F.ip) });
        const stillOut = c?.id ? row(`SELECT marketing_consent AS mc FROM public.contacts WHERE id = ${lit(c.id)}`)?.mc === false : false;
        if (c?.id) await api("/api/marketing-consent", { body: { t: `c.${c.id}.${csig(c.id)}`, granted: true } });
        const nl3 = await api("/api/newsletter", { headers: { "x-forwarded-for": F.ip }, body: await nlBody(ne, F.ip) });
        sql(`UPDATE public.profiles SET marketing_consent = false, marketing_consent_at = now() WHERE id = ${lit(F.member.id)}`);
        const nl4 = await api("/api/newsletter", { headers: { "x-forwarded-for": F.ip }, body: await nlBody(F.member.email, F.ip) });
        const memberC = num(`SELECT count(*) FROM public.contacts WHERE email = ${lit(String(F.member.email).toLowerCase())} AND marketing_consent AND marketing_consent_at > now() - interval '1 minute'`);
        sql(`UPDATE public.profiles SET marketing_consent = false, marketing_consent_at = NULL WHERE id = ${lit(F.member.id)}`);
        ok(nl2.json?.result === "confirm_sent" && stillOut && nl3.json?.result === "already" && /zaten/.test(nl3.json?.message || "")
          && nl4.json?.result === "member_opted_out" && memberC === 0,
          "Bülten: çıkan kişi formla yeniden abone edilemiyor (onay ister), onaylı adres “zaten listemizde”, iznini kapatmış üyenin kararı ezilmiyor",
          `${nl2.json?.result} (izin hâlâ kapalı: ${stillOut}) / ${nl3.json?.result} / ${nl4.json?.result} · üye kişi kaydı ${memberC}`);
        // Bülten onay e-postası bir adrese YALNIZ BİR KEZ (MIG 20261208, 2026-11-29): 4 istek de "gönderdik" der, e-posta 1 kez
        // (tüm formlarda ortak 24 saatte 3 sınırı — MIG 20261189 — diğer formlarda geçerli)
        {
          const qe = `rgt-bulten-sinir-${RUN}@${DOMAIN}`;
          const ipQ = `10.252.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`; // ayrı IP: bülten IP sınırından yemesin
          const rs = [];
          for (let i = 0; i < 4; i++) rs.push(await api("/api/newsletter", { headers: { "x-forwarded-for": ipQ }, body: await nlBody(qe, ipQ) }));
          const logged = num(`SELECT count(*) FROM public.form_mail_log WHERE email = ${lit(qe)}`);
          ok(rs.every((r) => r.status === 200 && r.json?.result === "confirm_sent") && logged === 1,
            "Bülten onay e-postası bir adrese bir kez; tekrar isteklerde aynı cevap, e-posta gitmiyor", `${rs.map((r) => r.json?.result || r.status).join(" / ")} · sayılan ${logged} (1 olmalı)`);
          sql(`DELETE FROM public.form_mail_log WHERE email ILIKE '%@${DOMAIN}'`);
        }
        const nodeFs = await import("node:fs");
        const rdS = (p) => nodeFs.readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");
        const nlSrc = rdS("lib/newsletter.ts"), nlRoute = rdS("app/api/newsletter/route.ts"), mcRoute = rdS("app/api/marketing-consent/route.ts");
        ok(/sendNewsletterConfirm\(contactId, email\)/.test(nlRoute) && !/marketing_consent: true/.test(nlRoute) && /sendNewsletterWelcome\(contactId, before\.email\)/.test(mcRoute)
          && /contactConsentUrl\(contactId, true\)/.test(nlSrc) && /yh-tpl:newsletter_confirm/.test(nlSrc)
          && ["campaign-claim", "lead-magnet", "stock-notify"].every((f) => new RegExp(`formMailAllowed\\([^)]*"${f}"\\)`).test(rdS(`app/api/${f === "campaign-claim" ? "coupons/campaign-claim" : f === "lead-magnet" ? "lead-magnet/claim" : "stock-notify"}/route.ts`)))
          && num("SELECT count(*) FROM public.email_templates WHERE trigger = 'newsletter_welcome' AND body_html LIKE '%{{unsubscribe_url}}%' AND body_html LIKE '%abonelikten çık%'") === 1,
          "Bülten: onay e-postası formda, hoş geldin onaydan sonra (çıkış bağlantılı); kampanya kuponu / ücretsiz kargo / stok bildirimi formlarında adres sınırı",
          "kaynakta onay / hoş geldin / adres sınırı satırlarından biri eksik");
      });

      await part("Stok bildirimi (Stoğa girince haber ver)", async () => {
        const H = { "x-forwarded-for": F.ip };
        const email = `rgt-bildirim-${RUN}@${DOMAIN}`;
        const base = { productId: F.prod, variantId: F.var, contact: email, _hp: "", _t: 6000 };
        const pending = () => num(`SELECT count(*) FROM public.stock_notifications WHERE product_id = ${lit(F.prod)} AND status = 'pending'`);
        const b = await api("/api/stock-notify", { headers: H, body: { ...base, _t: undefined } });
        ok(b.status === 429 && pending() === 0, "Formsuz (bot) kayıt reddediliyor", why(b));
        const g = await api("/api/stock-notify", { headers: H, body: base });
        const gRow = row(`SELECT status, contact_id FROM public.stock_notifications WHERE email = ${lit(email)}`);
        ok(g.status === 200 && gRow?.status === "pending", "Misafir kaydı alındı", `${why(g)} kayıt ${JSON.stringify(gRow)}`);
        ok(!!gRow?.contact_id, "Misafir Kişiler listesine eklendi", "contact_id boş");
        const d = await api("/api/stock-notify", { headers: H, body: base });
        ok(d.json?.alreadyRegistered === true && pending() === 1, "Aynı kişi iki kez kaydolmuyor", `${JSON.stringify(d.json)}; bekleyen ${pending()}`);
        const m = await api("/api/stock-notify", { token: F.member.token, body: { productId: F.prod, variantId: F.var } });
        const mRow = row(`SELECT email FROM public.stock_notifications WHERE user_id = ${lit(F.member.id)}`);
        ok(m.status === 200 && mRow?.email === F.member.email, "Üye kaydı (e-postası hesaptan)", `${why(m)} ${JSON.stringify(mRow)}`);
        const nm = await api("/api/stock-notify/dispatch", { token: F.member.token, body: { productId: F.prod, variantId: F.var } });
        ok(nm.status === 403, "Üye 'stok geldi' gönderimini başlatamıyor", why(nm));
        // Test adreslerine e-posta gitmez → gönderim başarısız sayılır, kayıtlar "bekliyor" kalır (sonra tekrar denenebilir)
        const ds = await api("/api/stock-notify/dispatch", { token: F.admin.token, body: { productId: F.prod, variantId: F.var } });
        ok(ds.status === 200 && ds.json?.ok === true, "Yönetici 'stok geldi' gönderimini başlatabiliyor", why(ds));
        ok(ds.json?.sent === 0 && pending() === 2, "Gönderilemeyen bildirim 'bekliyor' kalıyor (test adresine e-posta gitmedi)",
          `gönderilen ${ds.json?.sent}, başarısız ${ds.json?.failed}, bekleyen ${pending()}`);
      });

      await part("Manuel stok bildirimi: yönetici üyeye ekleyebiliyor", async () => {
        // Başka kanaldan (Instagram / WhatsApp) "haber verin" diyen üyeyi yönetici elle ekler → bildirim üyenin hesabına bağlı
        const ins = await rest("stock_notifications", { token: F.admin.token, method: "POST", headers: { Prefer: "return=representation" },
          body: { product_id: F.prod, variant_id: F.var, user_id: F.member.id, email: F.member.email ?? null, status: "pending" } });
        ok(ins.status < 300, "Yönetici üye adına stok bildirimi ekleyebiliyor", `HTTP ${ins.status} ${ins.text?.slice?.(0, 120) ?? ""}`);
        const own = await rest(`stock_notifications?user_id=eq.${F.member.id}&product_id=eq.${F.prod}&select=id`, { token: F.member.token });
        ok(Array.isArray(own.json) && own.json.length >= 1, "Üye kendi stok bildirimini görüyor", `HTTP ${own.status}`);
        // Liste görünümü (2026-11-14): uzun ürün adı kesilmez, iki satıra iner; sağdaki sütunlar içeriği kadar daralır
        {
          const pg = (await import("node:fs")).readFileSync(new URL("../../src/app/admin/crm/stock-notifications/page.tsx", import.meta.url), "utf8");
          ok(/min-w-\[260px\] whitespace-normal/.test(pg) && /line-clamp-2 break-words" title=\{n\.product_title\}/.test(pg) && (pg.match(/<TableHead className="w-px/g) || []).length === 4,
            "Bildirim Talepleri listesi: ürün adı iki satıra iner, sağdaki sütunlar daralır", "sütun düzeni değişmiş");
        }
      });

      await part("Stok talebi 'Model · Numara' (modelin her rengi) + stok geldi → Manuel bildirim", async () => {
        // Geri alınan işlem: iki renkli model; "her renk" talebi diğer rengin aynı numarasında haber alır, farklı numarada almaz
        const r = sql(`BEGIN;
          CREATE TEMP TABLE _mc (k text, v boolean);
          DO $mc$ DECLARE m uuid; o uuid; o2 uuid; p2 uuid; v1 uuid; v2 uuid; v3 uuid; n1 uuid; n2 uuid; BEGIN
            SELECT id INTO o FROM public.variant_options WHERE coalesce(btrim(value), '') <> '' ORDER BY id LIMIT 1;
            SELECT id INTO o2 FROM public.variant_options WHERE coalesce(btrim(value), '') <> '' AND lower(btrim(value)) <> (SELECT lower(btrim(value)) FROM public.variant_options WHERE id = o) LIMIT 1;
            INSERT INTO public.product_models (category_id, code, name) VALUES (${lit(F.cat)}, '98', 'REGRESYON-TEST') RETURNING id INTO m;
            UPDATE public.products SET model_id = m WHERE id = ${lit(F.prod)};
            INSERT INTO public.product_variants (product_id, price, stock, is_active, variant_option_id) VALUES (${lit(F.prod)}, 1, 0, false, o) RETURNING id INTO v1;
            INSERT INTO public.products (title, slug, price, stock, is_active, category_id, model_id) VALUES ('REGRESYON-TEST Renk 2', ${lit(`regresyon-test-renk2-${RUN}`)}, 1, 0, false, ${lit(F.cat)}, m) RETURNING id INTO p2;
            INSERT INTO public.product_variants (product_id, price, stock, is_active, variant_option_id) VALUES (p2, 1, 0, false, o) RETURNING id INTO v2;
            INSERT INTO public.product_variants (product_id, price, stock, is_active, variant_option_id) VALUES (p2, 1, 0, false, o2) RETURNING id INTO v3;
            INSERT INTO public.stock_notifications (product_id, variant_id, email, status, any_color) VALUES (${lit(F.prod)}, v1, ${lit(`rgt-mc1@${DOMAIN}`)}, 'pending', true) RETURNING id INTO n1;
            INSERT INTO public.stock_notifications (product_id, variant_id, email, status) VALUES (${lit(F.prod)}, v1, ${lit(`rgt-mc2@${DOMAIN}`)}, 'pending') RETURNING id INTO n2;
            INSERT INTO _mc VALUES ('her_ayni', n1 IN (SELECT public.stock_notify_targets(p2, v2)));
            INSERT INTO _mc VALUES ('tek_ayni', n2 IN (SELECT public.stock_notify_targets(p2, v2)));
            INSERT INTO _mc VALUES ('her_farkli', n1 IN (SELECT public.stock_notify_targets(p2, v3)));
            INSERT INTO _mc VALUES ('kendi', (SELECT count(*) FROM public.stock_notify_targets(${lit(F.prod)}, v1) x WHERE x IN (n1, n2)) = 2);
            -- Stok geldi kuralı (Manuel bildirim sekmesi + pano): stok yokken ikisi de beklemede
            INSERT INTO _mc VALUES ('hazir_yok', n1 IN (SELECT public.stock_notify_ready()) OR n2 IN (SELECT public.stock_notify_ready()));
            UPDATE public.product_variants SET stock = 1 WHERE id = v2;
            INSERT INTO _mc VALUES ('hazir_her', n1 IN (SELECT public.stock_notify_ready()));
            INSERT INTO _mc VALUES ('hazir_tek', n2 IN (SELECT public.stock_notify_ready()));
            UPDATE public.product_variants SET stock = 1 WHERE id = v1;
            INSERT INTO _mc VALUES ('hazir_kendi', n2 IN (SELECT public.stock_notify_ready()));
            UPDATE public.product_variants SET stock = 0 WHERE id = v1;
            UPDATE public.products SET model_id = NULL WHERE id = p2;
            INSERT INTO _mc VALUES ('modelsiz', n1 IN (SELECT public.stock_notify_targets(p2, v2)));
          END $mc$;
          SELECT k, v FROM _mc;
          ROLLBACK;`);
        const got = Object.fromEntries(r.map((x) => [x[0], x[1] === "t"]));
        ok(got.her_ayni === true, "'Her renk' talebi modelin başka renginde aynı numara gelince haber listesinde", JSON.stringify(got));
        ok(got.tek_ayni === false, "Normal talep başka renkte haber almıyor", JSON.stringify(got));
        ok(got.her_farkli === false, "'Her renk' talebi farklı numarada haber almıyor", JSON.stringify(got));
        ok(got.kendi === true, "Kendi ürünü gelince iki talep de haber listesinde", JSON.stringify(got));
        ok(got.modelsiz === false, "Model kaldırılınca başka renk eşleşmiyor", JSON.stringify(got));
        ok(got.hazir_yok === false, "Stok yokken talep 'Stok bekleniyor'da (Manuel bildirime düşmüyor)", JSON.stringify(got));
        ok(got.hazir_her === true && got.hazir_tek === false, "Başka renkte stok gelince yalnız 'her renk' talebi Manuel bildirime düşüyor", JSON.stringify(got));
        ok(got.hazir_kendi === true, "Kendi numarası stoğa girince talep Manuel bildirime düşüyor", JSON.stringify(got));
        const an = await rest("rpc/stock_notify_ready", { method: "POST", body: {} });
        const ar = await rest("rpc/stock_notify_ready", { token: F.admin.token, method: "POST", body: {} });
        const mr = await rest("rpc/stock_notify_ready", { token: F.member.token, method: "POST", body: {} });
        const mIds = Array.isArray(mr.json) ? mr.json : [];
        const foreign = mIds.length ? one(`SELECT count(*) FROM public.stock_notifications WHERE id IN (${mIds.map(lit).join(",")}) AND user_id IS DISTINCT FROM ${lit(F.member.id)}`) : "0";
        ok(an.status >= 400 && ar.status === 200 && Array.isArray(ar.json) && mr.status === 200 && foreign === "0",
          "'Stok geldi' listesi: girişsize kapalı, yönetici görür, üye yalnız kendi kaydını", `girişsiz ${an.status} · yönetici ${ar.status} · üye ${mr.status} (başkasının ${foreign})`);
        const body = { p_product_id: F.prod, p_variant_id: F.var };
        const mb = await rest("rpc/stock_notify_targets", { token: F.member.token, method: "POST", body });
        const ad = await rest("rpc/stock_notify_targets", { token: F.admin.token, method: "POST", body });
        ok(mb.status >= 400 && ad.status >= 400, "Eşleştirme fonksiyonu dışarıdan çağrılamıyor (yalnız sunucu)", `üye ${mb.status} · yönetici ${ad.status}`);
      });

      await part("Pano: sistem durumu ve müşteri hata kaydı", async () => {
        const st = await api("/api/admin/system-status", { method: "GET", token: F.admin.token });
        const keys = (st.json?.tiles ?? []).map((x) => x.key).join(",");
        ok(st.status === 200 && keys === "server,integrations,mail,backup,attacks,access,customer_errors", "Yönetici sistem durumunu görebiliyor (7 kutu, e-posta dahil)", `HTTP ${st.status} · ${keys || why(st)}`);
        const tm = await api("/api/admin/system-status", { token: F.member.token, body: { action: "test_mail" } });
        ok(tm.status === 401 || tm.status === 403, "Üye deneme e-postası gönderemiyor", `HTTP ${tm.status}`);
        // Göndermeden alıcıyı çöz (dryRun): "Yönetici e-posta adresi ayarlı değil" hatası yakalansın
        // mail-tester adresi kabul, başka adres reddedilir (panel e-posta aracı olmasın)
        const mtOk = await api("/api/admin/system-status", { token: F.admin.token, body: { action: "test_mail", dryRun: true, to: "test-rgt123@srv1.mail-tester.com" } });
        const mtBad = await api("/api/admin/system-status", { token: F.admin.token, body: { action: "test_mail", dryRun: true, to: `rgt-baska@${DOMAIN}` } });
        ok(mtOk.status === 200 && mtOk.json?.to === "test-rgt123@srv1.mail-tester.com" && mtBad.status === 400,
          "Deneme e-postası mail-tester adresine gönderilebilir, başka adrese gönderilemez", `mail-tester ${mtOk.status} · başka ${mtBad.status}`);
        const dr = await api("/api/admin/system-status", { token: F.admin.token, body: { action: "test_mail", dryRun: true } });
        ok(dr.status === 200 && /@/.test(dr.json?.to || ""), "Deneme e-postasının alıcısı bulunuyor (yönetici adresi)", why(dr));
        const bad = await api("/api/admin/system-status", { token: F.admin.token, body: { action: "yok" } });
        ok(bad.status === 400, "Sistem ucu bilinmeyen işlemi reddediyor", `HTTP ${bad.status}`);
        ok(["ok", "warn", "fail"].includes(st.json?.overall), "Sistem durumu genel sonuç veriyor", `overall=${st.json?.overall}`);
        const mm = await api("/api/admin/system-status", { method: "GET", token: F.member.token });
        ok(mm.status === 401 || mm.status === 403, "Üye sistem durumunu göremiyor", `HTTP ${mm.status}`);
        const ce = await api("/api/client-error", { body: { kind: "checkout", message: `REGRESYON-TEST ${RUN}`, path: "/checkout" } });
        ok(ce.status === 200, "Müşteri hata kaydı ucu çalışıyor", why(ce));
        await sleep(500);
        const n = num(`SELECT count(*) FROM public.client_errors WHERE message = ${lit(`REGRESYON-TEST ${RUN}`)}`);
        ok(n === 1, "Ödeme sayfası hatası kaydedildi (panoda 'Hata alan müşteriler')", `${n} kayıt`);
        // SİTE HATASI İZLEME (2026-11-15, canlıya geçiş): sayfa çökmesi + sunucu hatası aynı tabloya, oradan Telegram "Site hatası"
        const cr = await api("/api/client-error", { body: { kind: "crash", message: `REGRESYON-TEST çökme ${RUN}`, path: "/regresyon" } });
        await sleep(500);
        ok(cr.status === 200 && num(`SELECT count(*) FROM public.client_errors WHERE kind = 'crash' AND message = ${lit(`REGRESYON-TEST çökme ${RUN}`)}`) === 1,
          "Sayfa çökmesi kaydediliyor (tür “crash”)", why(cr));
        {
          const fs = await import("node:fs");
          const rd = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
          const tg = rd("src/lib/telegram.ts"), ins = rd("src/instrumentation.ts"), er = rd("src/app/error.tsx"), ge = rd("src/app/global-error.tsx"), rc = rd("src/lib/report-crash.ts");
          ok(/key: "site_error"/.test(tg) && /topics: \{ site_error: true,[^}\n]*\.\.\./.test(tg) && /if \(on\(cfg, "site_error"\)\) \{[\s\S]{0,120}scanSiteErrors\(sb, cfg\)[\s\S]{0,160}maybeNoOrderAlarm\(sb, cfg\)/.test(tg)
            && /!\/REGRESYON\/i\.test/.test(tg) && /isTestEmail\(p\.email\)/.test(tg),
            "Telegram “Site hatası” konusu varsayılan açık; müşteri hataları dakikalık taranır; test kayıtları gönderilmez", "konu / tarama eksik");
          ok(/export const onRequestError/.test(ins) && /from\("client_errors"\)\.insert/.test(ins) && /split\("\?"\)\[0\]/.test(ins) && /NEXT_\(REDIRECT\|NOT_FOUND/.test(ins),
            "Sunucu hataları (instrumentation onRequestError) kaydediliyor; adresin sorgu kısmı atılıyor; yönlendirme / 404 sayılmıyor", "instrumentation eksik");
          // 2026-12-04: "The destination stream closed early" (ziyaretçi sayfa gelmeden ayrıldı) Telegram'a site hatası diye düştü
          { const m = ins.match(/const CLIENT_GONE = (\/.*\/i);/); let re = null; try { re = m && new Function(`return ${m[1]}`)(); } catch { /* yok */ }
            ok(!!re && re.test("The destination stream closed early.") && re.test("aborted") && !re.test("Cannot read properties of undefined") && /if \(CLIENT_GONE\.test\(message\)\) return;/.test(ins),
              "Ziyaretçi sayfa gelmeden ayrılınca (bağlantı koptu) site hatası sayılmıyor; gerçek hatalar sayılıyor", "CLIENT_GONE süzgeci eksik"); }
          ok(/reportCrash\(error, "page"\)/.test(er) && /reportCrash\(error, "root"\)/.test(ge) && !/from "@\/lib\/supabase"/.test(rc),
            "Hata ekranları (sayfa + kök) çökmeyi bildiriyor; bildirim Supabase istemcisine bağlı değil", "hata ekranı bildirimi eksik");
          ok(/NO_ORDER_HOURS = 4/.test(tg) && /NO_ORDER_MIN_SESSIONS = 3/.test(tg) && /eq\("event_type", "checkout_step"\)/.test(tg) && /hour < 10 \|\| hour >= 23/.test(tg),
            "“Sipariş gelmiyor” alarmı: gündüz, 4 saat site siparişi yok + en az 3 ziyaretçi ödeme adımında", "alarm koşulu değişmiş");
        }
      });

      await part("Bugünün işleri: sonuçsuz arama → sil / talebe ekle", async () => {
        // İnsan oturumunda sonuçsuz aramalar + bot oturumunda bir tane (bot sayılmamalı)
        const term = `regresyon-test ${RUN}`, junk = `regresyon-test-sacma ${RUN}`, botTerm = `regresyon-test-bot ${RUN}`;
        const sid = one(`INSERT INTO public.analytics_sessions (session_id, landing_path) VALUES (gen_random_uuid(), '/regresyon-test') RETURNING session_id`);
        const bid = one(`INSERT INTO public.analytics_sessions (session_id, landing_path, is_bot) VALUES (gen_random_uuid(), '/regresyon-test', true) RETURNING session_id`);
        const ev = (s, t) => `(${lit(s)}, 'search', '/ara', jsonb_build_object('term', ${lit(t)}, 'results_count', 0))`;
        sql(`INSERT INTO public.analytics_events (session_id, event_type, path, meta) VALUES ${[ev(sid, term), ev(sid, term), ev(sid, junk), ev(bid, botTerm)].join(", ")}`);
        const mine = (L) => JSON.stringify(L.filter((x) => String(x.term).startsWith("regresyon-test")));
        const list = async () => {
          const r = await rest("rpc/no_result_searches", { token: F.admin.token, method: "POST", body: { p_days: 1 } });
          return Array.isArray(r.json) ? r.json : [];
        };
        let L = await list();
        const hit = L.find((x) => x.term === term);
        ok(!!hit && Number(hit.cnt) === 2 && L.some((x) => x.term === junk), "Sonuçsuz aramalar listeleniyor (adetle)", mine(L));
        ok(!L.some((x) => x.term === botTerm), "Bot aramaları sayılmıyor");
        const an = await rest("rpc/no_result_searches", { method: "POST", body: { p_days: 1 } });
        ok(an.status >= 400 || (Array.isArray(an.json) && an.json.length === 0), "Sonuçsuz aramalar dışarıya kapalı", `HTTP ${an.status}`);
        const mem = await rest("rpc/no_result_searches", { token: F.member.token, method: "POST", body: { p_days: 1 } });
        ok(mem.status >= 400 || (Array.isArray(mem.json) && mem.json.length === 0), "Üye sonuçsuz aramaları göremiyor", `HTTP ${mem.status}`);
        // Sil (saçma) → listeden düşer
        const del = await rest("search_dismissals", { token: F.admin.token, method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: { term: junk, action: "deleted" } });
        ok(del.status < 300, "Yönetici sonuçsuz aramayı silebiliyor", `HTTP ${del.status}`);
        // Talebe ekle → talep kaydı + listeden düşer
        const fb = await rest("feedback", { token: F.admin.token, method: "POST", body: { message: `Sonuçsuz arama: "${term}"`, source: "search" } });
        ok(fb.status < 300, "Yönetici talep ekleyebiliyor (Yeni ekle / Talebe ekle)", `HTTP ${fb.status}`);
        await rest("search_dismissals", { token: F.admin.token, method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: { term, action: "to_feedback" } });
        L = await list();
        ok(!L.some((x) => x.term === junk || x.term === term), "Silinen / talebe eklenen arama listeden kalktı (sayı azaldı)", mine(L));
        const mdis = await rest("search_dismissals", { token: F.member.token, method: "POST", body: { term: `regresyon-test-uye ${RUN}` } });
        ok(mdis.status >= 400, "Üye sonuçsuz arama silemiyor", `HTTP ${mdis.status}`);
        // Aynı terim silindikten SONRA yeniden aranırsa geri gelir
        await sleep(1100);
        sql(`INSERT INTO public.analytics_events (session_id, event_type, path, meta) VALUES ${ev(sid, junk)}`);
        L = await list();
        ok(L.some((x) => x.term === junk && Number(x.cnt) === 1), "Silinen terim yeniden aranınca listeye geri geliyor", mine(L));
      });

      await part("Çerez onayı: seçim kaydı, reddedince anonimleşme, kimliksiz sayım", async () => {
        const UA = { "User-Agent": "Mozilla/5.0 (regresyon testi)", "X-Forwarded-For": "203.0.113.7" };
        const m = await api("/api/track", { method: "GET" });
        ok(m.status === 200 && typeof m.json?.strict === "boolean", "Çerez modu okunuyor (Ayarlar › Çerez onayı)", `HTTP ${m.status} · strict=${m.json?.strict}`);
        // Tam kayıt (istatistik izni var): ziyaret satırı IP ile oluşur
        const sid = one("SELECT gen_random_uuid()");
        const full = await api("/api/track", { headers: UA, body: { session_id: sid, cs: "1", landing_path: "/regresyon-test", events: [{ type: "page_view", path: "/regresyon-test", ts: Date.now() }] } });
        const s1 = sql(`SELECT ip, coalesce(consent, '') FROM public.analytics_sessions WHERE session_id = ${lit(sid)}`)[0] || [];
        ok(full.status === 200 && s1[0] === "203.0.113.7", "İzinli ziyaret IP ile kaydediliyor", `HTTP ${full.status} · ip=${s1[0] ?? "satır yok"}`);
        // Reddet: seçim satıra yazılır, IP silinir, onay defterine düşer
        await api("/api/track", { headers: UA, body: { session_id: sid, consent: { stats: false, marketing: false } } });
        const s2 = sql(`SELECT coalesce(ip, ''), coalesce(consent, '') FROM public.analytics_sessions WHERE session_id = ${lit(sid)}`)[0] || [];
        ok(s2[1] === "rejected" && s2[0] === "", "Reddedince ziyaret anonimleşiyor (IP silindi, seçim: red)", `consent=${s2[1]} ip=${s2[0] || "yok"}`);
        const lg = num(`SELECT count(*) FROM public.consent_log WHERE session_id = ${lit(sid)} AND NOT stats AND NOT marketing`);
        ok(lg === 1, "Çerez seçimi onay defterine yazıldı", `${lg} kayıt`);
        // Kimliksiz sayım: IP / kimlik olmadan gün · sayfa · kaynak · cihaz
        const an = await api("/api/track", { headers: UA, body: { anon: true, views: [{ path: "/regresyon-test-anonim", source: "regresyon" }] } });
        const v = num(`SELECT coalesce(sum(views), 0) FROM public.analytics_anon_daily WHERE path = '/regresyon-test-anonim'`);
        ok(an.status === 200 && v >= 1, "İzinsiz ziyaret kimliksiz sayılıyor", `HTTP ${an.status} · ${v} görüntüleme`);
      });

      await part("Kategori sayfa metni: tanıtım + SSS (yapısal veri)", async () => {
        const up = await rest(`categories?id=eq.${F.cat}`, { token: F.admin.token, method: "PATCH", headers: { Prefer: "return=representation" },
          body: { intro: "REGRESYON-TEST tanıtım metni", faq: [{ q: "REGRESYON-TEST soru?", a: "REGRESYON-TEST cevap." }] } });
        ok(up.status < 300, "Yönetici kategori sayfa metnini kaydedebiliyor", `HTTP ${up.status}`);
        const mu = await rest(`categories?id=eq.${F.cat}`, { token: F.member.token, method: "PATCH", body: { intro: "üye yazdı" } });
        ok(one(`SELECT intro FROM public.categories WHERE id = ${lit(F.cat)}`) === "REGRESYON-TEST tanıtım metni", "Üye kategori metnini değiştiremiyor", `HTTP ${mu.status}`);
        const pg = await api("/kategori/regresyon-test", { method: "GET" });
        ok(pg.text.includes("REGRESYON-TEST tanıtım metni") && pg.text.includes("REGRESYON-TEST soru?") && pg.text.includes('"FAQPage"'),
          "Tanıtım + SSS sayfada ve FAQPage yapısal verisinde", `HTTP ${pg.status}`);
      });

      await part("Düzenlenebilir sayfalar: taslak gizli, yayında açık", async () => {
        const slug = `regresyon-sayfa-${RUN}`;
        const up = await rest("static_pages", { token: F.admin.token, method: "POST", body: { slug, title: "REGRESYON", body: "<p>x</p>", draft: true } });
        ok(up.status < 300, "Yönetici sayfa metnini kaydedebiliyor", `HTTP ${up.status}`);
        const m1 = await rest(`static_pages?slug=eq.${slug}&select=slug`, { token: F.member.token });
        const a1 = await rest(`static_pages?slug=eq.${slug}&select=slug`);
        ok(!(Array.isArray(m1.json) && m1.json.length) && !(Array.isArray(a1.json) && a1.json.length), "Taslak sayfa dışarıya ve üyeye kapalı", `üye ${m1.json?.length ?? m1.status} · anon ${a1.json?.length ?? a1.status}`);
        const mu = await rest(`static_pages?slug=eq.${slug}`, { token: F.member.token, method: "PATCH", body: { draft: false } });
        ok(sql(`SELECT draft FROM public.static_pages WHERE slug = ${lit(slug)}`)[0]?.[0] === "t", "Üye sayfayı yayına alamıyor", `HTTP ${mu.status}`);
        await rest(`static_pages?slug=eq.${slug}`, { token: F.admin.token, method: "PATCH", body: { draft: false } });
        const a2 = await rest(`static_pages?slug=eq.${slug}&select=slug`);
        ok(Array.isArray(a2.json) && a2.json.length === 1, "Yayındaki sayfa herkese açık (site haritası)", `HTTP ${a2.status}`);
      });

      await part("Pazaryeri stok görevi: entegre kanala görev açılmaz", async () => {
        // jsonb_agg: tek satır çıktı (json_agg satır sonu ekler, one() yalnız ilk satırı okur)
        const parse = (q) => JSON.parse(one(q) || "[]");
        const chans = parse(`SELECT coalesce(jsonb_agg(json_build_object('id', id, 'name', name, 'api', integration = 'api')), '[]') FROM public.marketplace_channels WHERE is_active`);
        const s0 = stock();
        sql(`UPDATE public.product_variants SET stock = 0 WHERE id = ${lit(F.var)}`);
        const tasks = parse(`SELECT coalesce(jsonb_agg(channel_id), '[]') FROM public.stock_sync_tasks WHERE variant_id = ${lit(F.var)} AND status = 'pending'`);
        sql(`UPDATE public.product_variants SET stock = ${Number(s0)} WHERE id = ${lit(F.var)}`);
        sql(`DELETE FROM public.stock_sync_tasks WHERE variant_id = ${lit(F.var)}`);
        const apiCh = chans.filter((c) => c.api), manCh = chans.filter((c) => !c.api);
        ok(chans.length > 0, "Aktif pazaryeri kanalları okundu", "kanal listesi boş — test anlamsız kalır");
        ok(!tasks.some((id) => apiCh.some((c) => c.id === id)), "Entegrasyonu açık kanala manuel görev açılmıyor", `entegre: ${apiCh.map((c) => c.name).join(", ") || "yok"}`);
        ok(manCh.every((c) => tasks.includes(c.id)), "Entegrasyonu olmayan aktif kanala görev açılıyor", `manuel: ${manCh.map((c) => c.name).join(", ") || "yok"} · açılan ${tasks.length}`);
        ok(stock() === s0, "Test stoğu geri alındı", `stok ${stock()} (beklenen ${s0})`);
      });

      await part("Satış kanalları bağımsız: sitede / Trendyol'da kapat-aç, Amazon fiyatı", async () => {
        const buf = num("SELECT coalesce(trendyol_stock_buffer, 0) FROM public.settings ORDER BY id LIMIT 1");
        const sendQty = () => num(`SELECT public.marketplace_send_qty('trendyol', ${lit(F.var)}, 30)`);
        const expect = Math.min(Math.max(0, 30 - buf), 20000);
        const vActive = () => one(`SELECT is_active FROM public.product_variants WHERE id = ${lit(F.var)}`);
        // Sitede kapat (Fiyatlar › Site satış ile aynı istek) → sitede satılmaz, Trendyol'a gerçek stok gider
        const off = await rest(`product_variants?id=eq.${F.var}`, { token: F.admin.token, method: "PATCH", body: { is_active: false } });
        ok(off.status < 300 && vActive() === "f", "Yönetici numarayı sitede kapatabiliyor", `HTTP ${off.status}`);
        const n0 = memberOrders();
        const r1 = await order([MAIN(1)]);
        ok(r1.status === 400 && memberOrders() === n0, "Sitede kapalı numara sipariş edilemiyor", why(r1));
        ok(sendQty() === expect, "Sitede kapalı numara Trendyol'a gerçek stokla gidiyor", `gönderilecek ${sendQty()} (beklenen ${expect})`);
        const mu = await rest(`product_variants?id=eq.${F.var}`, { token: F.member.token, method: "PATCH", body: { is_active: true } });
        ok(vActive() === "f", "Üye numarayı sitede açamıyor", `HTTP ${mu.status}`);
        sql(`UPDATE public.product_variants SET is_active = true WHERE id = ${lit(F.var)}`);
        // Trendyol'da kapat → Trendyol'a 0 gider, sitede satış sürer
        const closeTy = (closed) => rest("rpc/set_marketplace_closed", { token: F.admin.token, method: "POST", body: { p_items: [{ channel: "trendyol", variant_id: F.var, closed }] } });
        const c1 = await closeTy(true);
        ok(c1.status < 300 && sendQty() === 0, "Trendyol'da kapatınca Trendyol'a stok 0 gidiyor", `HTTP ${c1.status}, gönderilecek ${sendQty()}`);
        const r2 = await order([MAIN(1)]);
        ok(!!r2.json?.orderId, "Trendyol'da kapalıyken sitede satış sürüyor", why(r2));
        const c2 = await closeTy(false);
        ok(c2.status < 300 && sendQty() === expect, "Trendyol'da açınca gerçek stok gidiyor", `HTTP ${c2.status}, gönderilecek ${sendQty()}`);
        // Ürünün tamamı sitede kapalı (test ürünü zaten pasif) → açık numarası da eski sepetten satılmaz
        const n1 = memberOrders();
        const r3 = await rawApi("/api/orders/create", { token: F.member.token, body: { items: [MAIN(1)], shippingAddressId: F.addr, billingSameAsShipping: true, paymentMethod: "bank_transfer", termsAccepted: true } });
        ok(r3.status === 400 && memberOrders() === n1, "Sitede kapalı ürünün numarası sipariş edilemiyor (eski sepet)", why(r3));
        // Amazon fiyatı kuyruğa giriyor (geri alınan işlem: gerçek kuyruğa / pazaryerine bir şey gitmez)
        const key = `RGT-AZ-${RUN}`.toUpperCase();
        // İki ayrı SELECT: aynı sorgudaki alt sorgu, fonksiyonun eklediği satırı görmez (sorgu başı görüntüsü)
        const az = sql(`BEGIN;
          UPDATE public.product_variants SET sku = ${lit(key)} WHERE id = ${lit(F.var)};
          INSERT INTO public.marketplace_listings (channel, listing_key) VALUES ('amazon', ${lit(key)}) ON CONFLICT DO NOTHING;
          INSERT INTO public.item_prices (product_id, variant_id, price_list_id, amount)
            SELECT ${lit(F.prod)}, ${lit(F.var)}, id, 1234.5 FROM public.price_lists WHERE code = 'amazon_sale';
          SELECT public.enqueue_marketplace_prices('amazon', ARRAY[${lit(F.var)}]::uuid[]);
          SELECT coalesce((SELECT sale_price::text FROM public.marketplace_price_sync WHERE channel = 'amazon' AND variant_id = ${lit(F.var)}), '-');
          ROLLBACK;`);
        const [qn, price] = [az[0]?.[0], az[1]?.[0]];
        ok(qn === "1" && Number(price) === 1234.5, "Amazon satış fiyatı pazaryeri kuyruğuna giriyor", `kuyruk ${qn ?? "?"}, fiyat ${price ?? "?"}`);
      });

      await part("Kargonomi: yetki ve ödemesiz sipariş", async () => {
        // Gerçek gönderi açılmaz: ödemesi alınmamış sipariş Kargonomi'ye hiç gitmez (teklif / firma seçimi / kod bekleme akışı)
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "Kargonomi testi için sipariş oluşturulamadı", why(r));
        const ship = (token, body) => rawApi("/api/kargonomi/ship", { ...(token ? { token } : {}), body: { order_id: id, ...body } });
        const a = await ship(null, { op: "quote", desi: 2 });
        ok(a.status === 401, "Kargonomi: girişsiz istek reddediliyor", why(a));
        const m = await ship(F.member.token, { op: "quote", desi: 2 });
        ok(m.status === 403, "Kargonomi: üye kargo oluşturamıyor", why(m));
        const bad = await ship(F.admin.token, { op: "yok" });
        ok(bad.status === 400, "Kargonomi: geçersiz işlem reddediliyor", why(bad));
        const q = await ship(F.admin.token, { op: "quote", desi: 2 });
        ok([400, 409].includes(q.status) && one(`SELECT kargonomi_shipment_id IS NULL FROM public.orders WHERE id = ${lit(id)}`) === "t",
          "Kargonomi: ödemesi alınmamış sipariş için gönderi açılmıyor", why(q));
      });

      await part("Paraşüt: yetki ve gizli bilgiler", async () => {
        const pa = (token, body) => rawApi("/api/admin/parasut", { ...(token ? { token } : {}), body });
        const a = await pa(null, { op: "status" });
        ok(a.status === 401, "Paraşüt: girişsiz istek reddediliyor", why(a));
        const m = await pa(F.member.token, { op: "status" });
        ok(m.status === 403, "Paraşüt: üye erişemiyor", why(m));
        const mk = await pa(F.member.token, { op: "categories" });
        ok(mk.status === 403, "Paraşüt: üye fatura kategorilerini göremiyor", why(mk));
        const s = await pa(F.admin.token, { op: "status" });
        ok(s.status === 200 && s.json?.ok === true && !("clientSecret" in (s.json || {})), "Paraşüt: yönetici bağlantı durumunu görüyor (gizli bilgi dönmeden)", why(s));
        // Yeni kimlik altyapısı (id.parasut.com, PKCE): üye bağlanamaz; yabancı adresten giriş adresi üretilmez; yanlış state mevcut bağlantıya dokunmaz
        const ma = await pa(F.member.token, { op: "authorize", origin: "https://dev.yerihisset.com" });
        ok(ma.status === 403, "Paraşüt: üye yeni bağlantı başlatamıyor", why(ma));
        const ea = await pa(F.admin.token, { op: "authorize", origin: "https://kotu.example.com" });
        ok(ea.status === 400 && !ea.json?.url, "Paraşüt: kayıtlı olmayan adresten bağlantı başlatılamıyor", why(ea));
        const rt0 = one("SELECT coalesce(md5(refresh_token), '-') FROM public.parasut_auth WHERE id = 1") || "-";
        const bs = await pa(F.admin.token, { op: "connect_oidc", code: "REGRESYON", state: "yanlis-state" });
        ok(bs.status === 400 && (one("SELECT coalesce(md5(refresh_token), '-') FROM public.parasut_auth WHERE id = 1") || "-") === rt0,
          "Paraşüt: yanlış state ile gelen dönüş reddediliyor, mevcut bağlantı değişmiyor", why(bs));
        const v2 = await rest("settings?select=parasut_v2_client_secret");
        ok(v2.status >= 400, "Paraşüt yeni Client Secret dışarıdan okunamıyor", `HTTP ${v2.status}`);
        // Gizli bilgiler tarayıcıya kapalı: settings'teki secret, oturum tablosu
        const sec = await rest("settings?select=parasut_client_secret");
        ok(sec.status >= 400, "Paraşüt Client Secret dışarıdan okunamıyor", `HTTP ${sec.status}`);
        const au = await rest("parasut_auth?select=refresh_token", { token: F.admin.token });
        ok(au.status >= 400 || (Array.isArray(au.json) && au.json.length === 0), "Paraşüt oturum anahtarı yöneticinin tarayıcısına bile açık değil", `HTTP ${au.status}`);
        // Kanal / kargo ayarları yalnız yöneticide
        const mc = await rest("parasut_channel_settings?select=channel", { token: F.member.token });
        ok(Array.isArray(mc.json) ? mc.json.length === 0 : mc.status >= 400, "Üye Paraşüt kanal ayarlarını göremiyor", `HTTP ${mc.status}`);
        const ac = await rest("parasut_channel_settings?select=channel", { token: F.admin.token });
        ok(Array.isArray(ac.json) && ac.json.some((x) => x.channel === "trendyol"), "Yönetici kanal ayarlarını görüyor (Trendyol satırı var)", `HTTP ${ac.status}`);
        const mw = await rest("cargo_carriers", { token: F.member.token, method: "POST", body: { name: "REGRESYON-TEST kargo", vkn: "1234567890" } });
        ok(mw.status >= 400 && num("SELECT count(*) FROM public.cargo_carriers WHERE name LIKE 'REGRESYON-TEST%'") === 0, "Üye kargo firması VKN'si ekleyemiyor", `HTTP ${mw.status}`);
        // Fatura: üye kesemez; ödemesi alınmamış sipariş Paraşüt'e hiç gitmez (gerçek fatura kesilmez)
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "Paraşüt testi için sipariş oluşturulamadı", why(r));
        const mi = await pa(F.member.token, { op: "invoice", order_id: id });
        ok(mi.status === 403, "Paraşüt: üye fatura kesemiyor", why(mi));
        const ai = await pa(F.admin.token, { op: "invoice", order_id: id });
        ok([400, 422].includes(ai.status) && one(`SELECT parasut_invoice_id IS NULL AND parasut_status IS NULL FROM public.orders WHERE id = ${lit(id)}`) === "t",
          "Paraşüt: ödemesi alınmamış sipariş için fatura açılmıyor", why(ai));
        // Kargo firması seçtirme (entegrasyon dışı gönderim): listede olmayan firma siparişe yazılmaz
        const ac2 = await pa(F.admin.token, { op: "invoice", order_id: id, carrier: "REGRESYON-YOK kargo" });
        ok(ac2.status >= 400 && one(`SELECT cargo_provider IS NULL FROM public.orders WHERE id = ${lit(id)}`) === "t",
          "Paraşüt: listede olmayan kargo firması siparişe yazılmıyor", why(ac2));
        // İade faturası: üye kesemez; faturası olmayan siparişte Paraşüt'e gidilmez
        const mr = await pa(F.member.token, { op: "refund_invoice", order_id: id });
        ok(mr.status === 403, "Paraşüt: üye iade faturası kesemiyor", why(mr));
        const ar = await pa(F.admin.token, { op: "refund_invoice", order_id: id });
        ok([400, 409].includes(ar.status) && one(`SELECT parasut_refund_id IS NULL AND coalesce(invoice_status, 'pending') <> 'return_invoiced' FROM public.orders WHERE id = ${lit(id)}`) === "t",
          "Paraşüt: satış faturası olmayan siparişte iade faturası kesilmiyor", why(ar));
        // Satış faturası okunurken müşteri + kategori de istenir (Paraşüt ilişki kimliğini yalnız include'da verir)
        const pinv = (await import("node:fs")).readFileSync(new URL("../../src/lib/parasut-invoice.ts", import.meta.url), "utf8");
        ok(/sales_invoices\/\$\{o\.parasut_invoice_id\}\?include=contact,category,details/.test(pinv),
          "Paraşüt iade faturası: satış faturası müşteri + kategori + kalemleriyle okunuyor", "include=contact,category,details yok");
        // Oturum yenileme süreçler arası kilitli (4 pm2 işlemi aynı token'la yenilerse Paraşüt oturumu kapatıyordu — 2026-11-08);
        // koptuğunda panel "Bağlantı koptu" + "Paraşüt ile yeniden bağlan" gösterir
        const card = (await import("node:fs")).readFileSync(new URL("../../src/components/admin/settings/ParasutCard.tsx", import.meta.url), "utf8");
        const plib = (await import("node:fs")).readFileSync(new URL("../../src/lib/parasut.ts", import.meta.url), "utf8");
        ok(/refresh_lock_until: new Date\(Date\.now\(\) \+ 30_000\)/.test(plib) && /\.eq\("refresh_token", a\.refresh_token\)\.or\(lockFree\)/.test(plib)
          && /st\?\.connected && st\.lastError \?/.test(card) && /Paraşüt ile yeniden bağlan/.test(card),
          "Paraşüt oturum yenilemesi işlemler arası kilitli; koptuğunda panelde “Bağlantı koptu” + yeniden bağlan");
        // "Session not active" (2026-11-10): bağlanırken süresiz oturum (offline_access) istenir, reddedilirse normal oturum;
        // yeniden bağlanınca son kopmanın nedeni saklanır ve panelde "Son kopma" görünür
        ok(/prev\?\.offline_denied \? "openid" : "openid offline_access"/.test(plib) && /last_drop_error: a\.last_error/.test(plib)
          && /Son kopma:/.test(card) && /süresiz oturum/.test(card),
          "Paraşüt: süresiz oturum isteniyor (reddedilirse normal); son kopma nedeni panelde", "offline_access / Son kopma yok");
        // İade kaydı asıl faturaya + her kalem asıl kalemine bağlanır (Paraşüt 422 "İadeye konu olan fatura doldurulmalı")
        ok(/refund_of: \{ data: \{ id: x\.invoiceId, type: "sales_invoices"/.test(pinv) && /type: "sales_invoice_details"/.test(pinv) && /refund_of_id/.test(pinv),
          "Paraşüt iade faturası: asıl faturaya ve kalemlerine bağlanıyor (refund_of)", "refund_of bağı yok");
        // Kendi web sitelerimiz (site + attipas): kargo ücreti ve aktarılan WooCommerce ek ücreti / indirimi faturaya girer;
        // havale siparişinde e-Arşiv platformu "Banka" (2026-11-09 Attipas: "Kalemler 1099 TL sipariş tutarıyla 1142.5 TL tutmuyor")
        ok(/const ownWeb = !MARKETPLACES\.includes\(channel\)/.test(pinv) && /const ship = ownWeb \?/.test(pinv) && /extra_fee/.test(pinv)
          && /x\.ch\?\.payment_type \? x\.ch\?\.payment_platform \|\| "Banka" : card \?/.test(pinv) && /attipas: "Attipas/.test(card),
          "Paraşüt: attipas kanalı; kendi sitelerde kargo + ek ücret faturada; havalede platform Banka", "ownWeb / extra_fee / platform kuralı yok");
        // Ürün sayfası stok adedini göstermez: 1 → "Son 1 adet", 2 → "Hızla tükeniyor", fazlası → "Stokta" (2026-11-10)
        const ppc = (await import("node:fs")).readFileSync(new URL("../../src/app/products/[slug]/ProductPageClient.tsx", import.meta.url), "utf8");
        ok(!/\{currentStock\} Adet Stokta/.test(ppc) && /currentStock === 1 \? "Son 1 adet" : "Hızla tükeniyor"/.test(ppc),
          "Ürün sayfası: stok adedi yazmıyor (Son 1 adet / Hızla tükeniyor / Stokta)", "adet yazısı duruyor");
        // Faturayı pazaryerine yükleme: üye yapamaz; site siparişinde reddedilir (yalnız Trendyol)
        const mt = await pa(F.member.token, { op: "push_marketplace_invoice", order_id: id });
        ok(mt.status === 403, "Paraşüt: üye faturayı pazaryerine (Trendyol / Hepsiburada) yükleyemiyor", why(mt));
        const st2 = await pa(F.admin.token, { op: "push_marketplace_invoice", order_id: id });
        ok(st2.status === 400 && one(`SELECT mp_invoice_sent_at IS NULL FROM public.orders WHERE id = ${lit(id)}`) === "t", "Site siparişinin faturası pazaryerine gönderilmiyor", why(st2));
        const pdf = await pa(F.admin.token, { op: "invoice_pdf", order_id: id });
        ok(pdf.status === 404, "Paraşüt: faturası olmayan siparişte PDF yok", why(pdf));
      });

      await part("Google Merchant API: kuyruk ve yetki", async () => {
        const g = (token, body) => rawApi("/api/admin/gmc", { ...(token ? { token } : {}), body });
        const a = await g(null, { op: "status" });
        ok(a.status === 401, "Google Merchant: girişsiz istek reddediliyor", why(a));
        const m = await g(F.member.token, { op: "status" });
        ok(m.status === 403, "Google Merchant: üye erişemiyor", why(m));
        const s = await g(F.admin.token, { op: "status" });
        ok(s.status === 200 && !/private_key|BEGIN PRIVATE/.test(s.text), "Google Merchant: yönetici durumu görüyor (anahtar dönmeden)", why(s));
        const sec = await rest("settings?select=gmc_service_account");
        ok(sec.status >= 400, "Servis hesabı anahtarı dışarıdan okunamıyor", `HTTP ${sec.status}`);
        // Tetikleyici (geri alınan işlem — gerçek kuyruğa / Google'a bir şey gitmez): açıkken stok değişimi kuyruğa girer, kapalıyken girmez
        const q = (on) => one(`BEGIN;
          UPDATE public.settings SET gmc_api_enabled = ${on} WHERE id IS NOT NULL;
          UPDATE public.product_variants SET stock = stock + 1 WHERE id = ${lit(F.var)};
          SELECT count(*) FROM public.gmc_sync_queue WHERE product_id = ${lit(F.prod)};
          ROLLBACK;`);
        ok(q(true) === "1", "API açıkken numara stoğu değişince ürün Google kuyruğuna giriyor", `kuyruk ${q(true)}`);
        ok(q(false) === "0", "API kapalıyken kuyruğa bir şey girmiyor", `kuyruk ${q(false)}`);
      });

      await part("Üye temizliği: misafir süzgeci ve silme", async () => {
        // Siparişsiz misafir (şifresiz) test hesabı
        const email = `rgt-sil-${RUN}@${DOMAIN}`;
        const c = await auth("admin/users", { method: "POST", service: true, body: { email, email_confirm: true } });
        const gid = c.json?.id;
        if (!gid) return add("fail", "Silme testi için hesap oluşturulamadı", `HTTP ${c.status}`);
        sql(`INSERT INTO public.profiles (id, email, first_name, last_name) VALUES (${lit(gid)}, ${lit(email)}, 'Regresyon', 'Sil') ON CONFLICT (id) DO NOTHING`);
        // Şifresiz = misafir (eski siteden aktarılan hesaplar gibi); GoTrue şifresiz oluştururken de bir değer yazabiliyor
        sql(`UPDATE auth.users SET encrypted_password = '' WHERE id = ${lit(gid)}`);
        const s = await rest("rpc/admin_search_members", { token: F.admin.token, method: "POST", body: { p_q: email, p_state: "guest", p_orders: "none" } });
        ok(Array.isArray(s.json) && s.json.some((r) => r.id === gid), "Misafir + siparişsiz süzgeci hesabı buluyor",
          `HTTP ${s.status}, ${Array.isArray(s.json) ? s.json.length : "?"} satır, durum: ${one(`SELECT public.member_account_state(${lit(gid)})`)}, profil: ${one(`SELECT count(*) FROM public.profiles WHERE id = ${lit(gid)}`)}`);
        const s2 = await rest("rpc/admin_search_members", { token: F.admin.token, method: "POST", body: { p_q: F.member.email, p_orders: "none" } });
        ok(Array.isArray(s2.json) && !s2.json.some((r) => r.id === F.member.id), "Siparişi olan üye “siparişi yok” süzgecine girmiyor", `HTTP ${s2.status}`);
        // Pano grubu süzgeci (kullanıcı 2026-12-01, MIG 20261216): şifresiz + siparişsiz hesap "Kişi" grubunda, "Meraklı"da değil
        const g1 = await rest("rpc/admin_search_members", { token: F.admin.token, method: "POST", body: { p_q: email, p_tier: "kisi" } });
        const g2 = await rest("rpc/admin_search_members", { token: F.admin.token, method: "POST", body: { p_q: email, p_tier: "musteri" } });
        ok(Array.isArray(g1.json) && g1.json.some((r) => r.id === gid) && Array.isArray(g2.json) && !g2.json.some((r) => r.id === gid),
          "Üyeler › Grup süzgeci panodaki grupla aynı (misafir + siparişsiz = Kişi)", `HTTP ${g1.status} / ${g2.status}`);
        const md = await rest("rpc/admin_delete_members", { token: F.member.token, method: "POST", body: { p_ids: [gid] } });
        ok(md.status >= 400 && one(`SELECT count(*) FROM public.profiles WHERE id = ${lit(gid)}`) === "1", "Üye hesap silemiyor", `HTTP ${md.status}`);
        const d = await rest("rpc/admin_delete_members", { token: F.admin.token, method: "POST", body: { p_ids: [gid, F.member.id, F.admin.id] } });
        const skipped = (d.json?.skipped || []).map((x) => x.reason);
        ok(d.status === 200 && d.json?.deleted === 1 && one(`SELECT count(*) FROM auth.users WHERE id = ${lit(gid)}`) === "0" && one(`SELECT count(*) FROM public.profiles WHERE id = ${lit(gid)}`) === "0",
          "Yönetici siparişsiz misafiri siliyor (hesap + profil)", `HTTP ${d.status} ${d.text.slice(0, 120)}`);
        ok(skipped.includes("siparişi var") && skipped.includes("yönetici hesabı") && one(`SELECT count(*) FROM public.profiles WHERE id IN (${lit(F.member.id)}, ${lit(F.admin.id)})`) === "2",
          "Siparişi olan ve yönetici hesaplar silinmiyor", JSON.stringify(d.json?.skipped));
      });

      await part("Yorum isteme (bağlantıyla yorum) + seni özledik (geri dönüş algılama)", async () => {
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "Yorum testi için sipariş oluşturulamadı", why(r));
        const tok = randomBytes(16).toString("hex");
        sql(`UPDATE public.orders SET review_token = ${lit(tok)}, review_requested_at = now() WHERE id = ${lit(id)}`);
        const g = await rawApi(`/api/review?t=${tok}`, { method: "GET" });
        ok(g.status === 200 && Array.isArray(g.json?.questions) && !g.json?.done, "Yorum bağlantısı soruları getiriyor (giriş gerekmeden)", why(g));
        const bad = await rawApi(`/api/review?t=${"0".repeat(32)}`, { method: "GET" });
        ok(bad.status === 404, "Geçersiz yorum bağlantısı reddediliyor", why(bad));
        const fit = (g.json?.questions || []).find((q) => q.type === "choice");
        const body = { t: tok, overall: 4, answers: fit ? { [fit.key]: fit.options[0] } : {}, comment: "REGRESYON-TEST yorum", _hp: "", _t: 5000 };
        const p = await rawApi("/api/review", { body });
        const rv = row(`SELECT rating_overall, is_approved, source, jsonb_array_length(answers) AS n FROM public.order_reviews WHERE order_id = ${lit(id)}`);
        ok(p.status === 200 && rv && Number(rv.rating_overall) === 4 && rv.is_approved === false && rv.source === "email" && (!fit || Number(rv.n) >= 1),
          "Yorum kaydediliyor (genel puan + cevaplar, onay bekliyor)", `${why(p)} ${JSON.stringify(rv)}`);
        const again = await rawApi("/api/review", { body });
        ok(again.status === 200 && again.json?.already === true && num(`SELECT count(*) FROM public.order_reviews WHERE order_id = ${lit(id)}`) === 1, "Aynı bağlantıyla ikinci yorum yazılmıyor", why(again));
        // Seni özledik: uzun aradan sonra görülen üye işaretleniyor (geri alınan işlem)
        const w = one(`BEGIN;
          UPDATE public.settings SET winback = jsonb_set(winback, '{enabled}', 'true') WHERE id IS NOT NULL;
          UPDATE public.profiles SET last_active_at = now() - interval '200 days', winback_detected_at = NULL WHERE id = ${lit(F.member.id)};
          UPDATE public.profiles SET last_active_at = now() WHERE id = ${lit(F.member.id)};
          SELECT (winback_detected_at IS NOT NULL)::text FROM public.profiles WHERE id = ${lit(F.member.id)};
          ROLLBACK;`);
        ok(w === "true", "Uzun süre gelmeyip dönen üye “seni özledik” için işaretleniyor", `işaret ${w}`);
      });

      await part("Varyasyon değeri başka gruba taşınıyor (ürünler etkilenmeden)", async () => {
        const g1 = one(`INSERT INTO public.variant_groups (name) VALUES ('REGRESYON-TEST Numara') RETURNING id`);
        const g2 = one(`INSERT INTO public.variant_groups (name) VALUES ('REGRESYON-TEST İlkadım Numara') RETURNING id`);
        const opt = one(`INSERT INTO public.variant_options (group_id, value) VALUES (${lit(g1)}, '21,5') RETURNING id`);
        try {
          const mu = await rest(`variant_options?id=eq.${opt}`, { token: F.member.token, method: "PATCH", body: { group_id: g2 } });
          ok(one(`SELECT group_id FROM public.variant_options WHERE id = ${lit(opt)}`) === g1, "Üye varyasyon değerini taşıyamıyor", `HTTP ${mu.status}`);
          const ad = await rest(`variant_options?id=eq.${opt}`, { token: F.admin.token, method: "PATCH", body: { group_id: g2 } });
          ok(ad.status < 300 && one(`SELECT group_id FROM public.variant_options WHERE id = ${lit(opt)}`) === g2, "Yönetici değeri başka gruba taşıyabiliyor (aynı kimlik — ürünler bağlı kalır)", `HTTP ${ad.status}`);
        } finally {
          sql(`DELETE FROM public.variant_options WHERE id = ${lit(opt)}`);
          sql(`DELETE FROM public.variant_groups WHERE id IN (${lit(g1)}, ${lit(g2)})`);
        }
      });

      await part("Telegram: yeni sipariş kuyruğu, yetki, gizli token, test siparişi gönderilmez", async () => {
        const anon = await api("/api/admin/telegram", { body: { op: "status" } });
        const mem = await api("/api/admin/telegram", { token: F.member.token, body: { op: "status" } });
        ok(anon.status === 401 && mem.status === 403, "Girişsiz / üye Telegram ayarına erişemiyor", `girişsiz ${anon.status} · üye ${mem.status}`);
        const ad = await api("/api/admin/telegram", { token: F.admin.token, body: { op: "status" } });
        ok(ad.status === 200 && !/"(token|telegram_bot_token)"\s*:/.test(ad.text), "Yönetici durumu görüyor, bot token yanıtta yok", why(ad));
        const sAnon = await rest("settings?select=telegram_bot_token&limit=1");
        const sMem = await rest("settings?select=telegram_bot_token&limit=1", { token: F.member.token });
        ok(sAnon.status >= 400 && sMem.status >= 400, "Bot token dışarıdan / üyeden okunamıyor", `girişsiz ${sAnon.status} · üye ${sMem.status}`);
        const qMem = await rest("telegram_outbox?select=id&limit=1", { token: F.member.token });
        ok(qMem.status >= 400 || !(qMem.json || []).length, "Gönderim kuyruğu üyeye kapalı", `HTTP ${qMem.status}`);
        const tr = await order([MAIN(1)]); // bu bölümün kendi havale siparişi (önceki senaryolar ilk siparişi iptal / iade ediyor)
        const tid = tr.json?.orderId;
        if (!tid) return add("fail", "Telegram için havale siparişi açılamadı", why(tr));
        ok(one(`SELECT count(*) FROM public.telegram_outbox WHERE topic = 'new_order' AND ref_id = ${lit(tid)}`) === "1", "Havale siparişi verilince Telegram kuyruğuna giriyor");
        // Geri alınan işlem: kart siparişi ödeme gelince girer; eski siteden aktarılan sipariş girmez
        const r = sql(`BEGIN;
          DELETE FROM public.telegram_outbox WHERE ref_id = ${lit(tid)};
          UPDATE public.orders SET payment_method = 'iyzico', payment_status = 'pending', import_source = NULL WHERE id = ${lit(tid)};
          SELECT 'kart-bekliyor:' || count(*) FROM public.telegram_outbox WHERE ref_id = ${lit(tid)};
          UPDATE public.orders SET payment_status = 'paid' WHERE id = ${lit(tid)};
          SELECT 'kart-odendi:' || count(*) FROM public.telegram_outbox WHERE ref_id = ${lit(tid)};
          DELETE FROM public.telegram_outbox WHERE ref_id = ${lit(tid)};
          UPDATE public.orders SET payment_status = 'pending', import_source = 'regresyon' WHERE id = ${lit(tid)};
          UPDATE public.orders SET payment_status = 'paid' WHERE id = ${lit(tid)};
          SELECT 'aktarilan:' || count(*) FROM public.telegram_outbox WHERE ref_id = ${lit(tid)};
          ROLLBACK;`).flat().map(String).filter((x) => /^(kart|aktarilan)/.test(x));
        ok(r.includes("kart-bekliyor:0") && r.includes("kart-odendi:1"), "Kart siparişi ödeme gelmeden bildirilmiyor, ödeme gelince kuyruğa giriyor", r.join(" / "));
        ok(r.includes("aktarilan:0"), "Eski siteden aktarılan sipariş bildirilmiyor", r.join(" / "));
        const pv = await api("/api/admin/telegram", { token: F.admin.token, body: { op: "preview", orderId: tid } });
        const no = one(`SELECT order_number FROM public.orders WHERE id = ${lit(tid)}`);
        ok(pv.status === 200 && pv.json?.text?.includes(`YH${no}`) && pv.json.text.includes("REGRESYON-TEST Ayakkabı") && pv.json.text.includes("→"),
          "Mesaj: sipariş no, ürün, stok kaçtan kaça", why(pv) + ` ${String(pv.json?.text || "").slice(0, 160)}`);
        ok(pv.json?.test === true, "Test siparişi Telegram'a gönderilmiyor (test olarak tanınıyor)", `test=${pv.json?.test}`);
        // Diğer konular (geri alınan işlem): müşteri mesajı / iade talebi / stok talebi kuyruğa girer, yönetici mesajı girmez
        const k = sql(`BEGIN;
          INSERT INTO public.messages (order_id, user_id, sender_role, content) VALUES (${lit(tid)}, ${lit(F.member.id)}, 'user', 'REGRESYON-TEST mesaj');
          INSERT INTO public.messages (order_id, user_id, sender_role, content) VALUES (${lit(tid)}, ${lit(F.member.id)}, 'admin', 'REGRESYON-TEST yanıt');
          SELECT 'mesaj:' || count(*) FROM public.telegram_outbox o JOIN public.messages m ON m.id = o.ref_id WHERE o.topic = 'customer_message' AND m.order_id = ${lit(tid)};
          INSERT INTO public.order_cases (order_id, kind, status, reason) VALUES (${lit(tid)}, 'return', 'requested', 'Numara küçük');
          SELECT 'talep:' || count(*) FROM public.telegram_outbox o JOIN public.order_cases c ON c.id = o.ref_id WHERE o.topic = 'after_sale_request' AND c.order_id = ${lit(tid)};
          INSERT INTO public.stock_notifications (product_id, variant_id, email, status) VALUES (${lit(F.prod)}, ${lit(F.var)}, 'rgt-tg@${DOMAIN}', 'pending');
          SELECT 'stok:' || count(*) FROM public.telegram_outbox o JOIN public.stock_notifications n ON n.id = o.ref_id WHERE o.topic = 'stock_request' AND n.email = 'rgt-tg@${DOMAIN}';
          ROLLBACK;`).flat().map(String).filter((x) => /^(mesaj|talep|stok):/.test(x));
        ok(k.includes("mesaj:1"), "Müşteri mesajı kuyruğa giriyor, yönetici yanıtı girmiyor", k.join(" / "));
        ok(k.includes("talep:1"), "İade / değişim talebi kuyruğa giriyor", k.join(" / "));
        // Talep mesajında ürün adı + numara + ürün kodu (2026-11-06)
        const tg = (await import("node:fs")).readFileSync(new URL("../../src/lib/telegram.ts", import.meta.url), "utf8");
        ok(/Talepteki ürünler/.test(tg) && /from\("product_variants"\)\.select\("id, sku"\)/.test(tg), "İade / değişim talebi mesajında ürün adı, numara ve ürün kodu var", "telegram.ts after_sale_request ürün satırı yok");
        // Müşteri "oldu" dedi → Telegram "👍 Oldu" (kullanıcı 2026-11-30); yönetici müşteri adına işaretlerse gitmez, sipariş başına bir kez
        const asr = (await import("node:fs")).readFileSync(new URL("../../src/app/api/after-sale/route.ts", import.meta.url), "utf8");
        ok(/export async function notifyFitOk/.test(tg) && /on\(cfg, "after_sale_request"\)/.test(tg) && /fit_ok:\$\{orderId\}/.test(tg) && /o\.test\) return false/.test(tg)
          && /if \(!view\.admin\) void notifyFitOk\(sb, orderId\)/.test(asr),
          "Müşteri “oldu” deyince Telegram’a “👍 Oldu” gelir (iade / değişim konusuyla; yönetici işaretlerse ve test siparişinde gelmez)", "notifyFitOk bağlı değil");
        ok(k.includes("stok:1"), "Yeni stok talebi kuyruğa giriyor", k.join(" / "));
        const dl = await api("/api/admin/telegram", { token: F.admin.token, body: { op: "preview_daily" } });
        ok(dl.status === 200 && /Günlük özet/.test(dl.json?.text || "") && /Dünkü satış/.test(dl.json?.text || ""), "Günlük özet hazırlanıyor (dünkü satış + bekleyen işler)", why(dl));
        const dm = await api("/api/admin/telegram", { token: F.member.token, body: { op: "send_daily" } });
        ok(dm.status === 403, "Üye günlük özet gönderemiyor", `HTTP ${dm.status}`);
      });

      await part("Kargonomi kodu: firma siparişi oluşunca entegrasyon kodu (ref no), takip kodu sonra", async () => {
        let k;
        try { k = await import(new URL("../../src/lib/kargonomi.ts", import.meta.url)); }
        catch (e) { return add("warn", "Kargonomi kod kuralı denenemedi", `kargonomi.ts yüklenemedi: ${String(e?.message || e).slice(0, 120)}`); }
        const created = { id: 1, status: "webservice_order_created", shipping_webservice_order_id: "KSURTEST1", shipping_webservice_tracking_code: null };
        ok(k.trackingOf(created) === "KSURTEST1" && k.carrierTrackingOf(created) === null, "Takip kodu yokken entegrasyon kodu (ref no) siparişe yazılır — bekleme ekranında kalmaz", String(k.trackingOf(created)));
        const moving = { ...created, status: "webservice_shipment_started", shipping_webservice_tracking_code: "0521TEST" };
        ok(k.trackingOf(moving) === "KSURTEST1" && k.carrierTrackingOf(moving) === "0521TEST", "Firmanın takip kodu gelince etiket kodu değişmez, müşteri takip kodu ayrı", `${k.trackingOf(moving)} / ${k.carrierTrackingOf(moving)}`);
        ok(k.trackingOf({ id: 1, status: "draft" }) === null, "Taslakta kod yok");
        // Panelden elle açılmış gönderi: siparişteki takip kodu / ref no ile eşleşir (boşluk, harf büyüklüğü yok sayılır)
        const mm = k.matchShipments([{ id: "a", code: "0521 4676 765861" }, { id: "b", code: "ksur999xx" }, { id: "c", code: "YOK123456" }],
          [{ id: 11, shipping_webservice_tracking_code: "05214676765861" }, { id: 12, shipping_webservice_order_id: "KSUR999XX" }]);
        ok(mm.map((x) => `${x.order.id}:${x.shipment.id}`).join(",") === "a:11,b:12", "Panelden açılmış Kargonomi gönderisi takip kodu / ref no ile siparişe eşleşir", JSON.stringify(mm.map((x) => x.order.id)));
      });

      await part("Ürünü yayına alma: fiyat kuralı açık numaraya bakar (önce numaralar, sonra ürün)", async () => {
        const r = one(`BEGIN;
          UPDATE public.products SET is_active = false, price = 0 WHERE id = ${lit(F.prod)};
          UPDATE public.product_variants SET is_active = false, price = greatest(coalesce(price, 0), 1) WHERE product_id = ${lit(F.prod)};
          CREATE TEMP TABLE _rg_act (k text) ON COMMIT DROP;
          DO $$ BEGIN UPDATE public.products SET is_active = true WHERE id = ${lit(F.prod)}; INSERT INTO _rg_act VALUES ('a_closed_ok');
            EXCEPTION WHEN others THEN INSERT INTO _rg_act VALUES ('a_closed_blocked'); END $$;
          UPDATE public.product_variants SET is_active = true WHERE product_id = ${lit(F.prod)};
          DO $$ BEGIN UPDATE public.products SET is_active = true WHERE id = ${lit(F.prod)}; INSERT INTO _rg_act VALUES ('b_open_ok');
            EXCEPTION WHEN others THEN INSERT INTO _rg_act VALUES ('b_open_blocked'); END $$;
          SELECT string_agg(k, ',' ORDER BY k) FROM _rg_act;
          ROLLBACK;`);
        ok(r === "a_closed_blocked,b_open_ok", "Numaralar kapalıyken ürün yayına alınamıyor; fiyatlı numara açılınca alınabiliyor (ürün formu numaraları önce kaydeder)", r);
      });

      await part("Entegrasyonla kargo hazırlandı: yöneticiden iş beklenmez (Kurye aldı yalnız 2 gün gecikmede)", async () => {
        let m;
        try { m = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url)); }
        catch (e) { return add("warn", "Kargo hazırlandı kuralı denenemedi", `order-next-step.ts yüklenemedi: ${String(e?.message || e).slice(0, 120)}`); }
        const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
        const base = { channel: "site", payment_status: "paid", status: "processing", shipment_status: "preparing", invoice_status: "invoiced", total_amount: 100 };
        const fresh = m.orderNextStep({ ...base, kargonomi_tracking_code: "KSURTEST", packed_at: ago(0) });
        ok(!fresh.needsAction && !fresh.actions.some((a) => a.key === "picked_up"), "Entegrasyon kodlu paket hazır: bekleyen işlerde yok, 'Kurye aldı' düğmesi yok", fresh.stage);
        const late = m.orderNextStep({ ...base, kargonomi_tracking_code: "KSURTEST", packed_at: ago(3) });
        ok(late.needsAction && late.actions.some((a) => a.key === "picked_up"), "2 günü geçince bekleyen işe düşer, 'Kurye aldı' (yedek) çıkar", late.stage);
        const manual = m.orderNextStep({ ...base, cargo_tracking_number: "ELLE1", packed_at: ago(0) });
        ok(manual.actions.some((a) => a.key === "picked_up"), "Elle girilmiş kodda 'Kurye aldı' düğmesi durur", manual.stage);
        // Pano, sipariş listesiyle aynı alanları okumalı (eksik alan → panoda farklı "Bekleyen işlerim" sayısı, 2026-11-04)
        const dash = (await import("node:fs")).readFileSync(new URL("../../src/app/admin/page.tsx", import.meta.url), "utf8");
        ok(/from\('orders'\)\s*(\/\/[^\n]*\n\s*)*\.select\('\*/.test(dash), "Pano bekleyen işleri siparişin tüm alanlarıyla hesaplar (sipariş listesiyle aynı sayı)");
      });

      await part("Satış sonrası: aktarılıp kargosu buradan yapılan siparişte de değişim / iade açılır", async () => {
        let m;
        try { m = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url)); }
        catch (e) { return add("warn", "Satış sonrası kuralı denenemedi", `order-next-step.ts yüklenemedi: ${String(e?.message || e).slice(0, 120)}`); }
        const base = { channel: "site", import_source: "woo_yerihisset", status: "delivered", payment_status: "paid", shipment_status: "delivered", invoice_status: "pending",
          total_amount: 3499, order_items: [{ quantity: 1 }], delivered_at: new Date(Date.now() - 2 * 86400_000).toISOString(), fit_status: null };
        // old = aktarımdan önce eski sitede teslim edilmiş (delivered_at boş)
        const old = { ...base, delivered_at: null };
        ok(m.afterSaleHere({ ...old, kargonomi_tracking_code: "KSURTEST" }) && m.afterSaleHere(base) && !m.afterSaleHere(old) && m.afterSaleHere({ channel: "site" }) && !m.afterSaleHere({ channel: "trendyol", delivered_at: base.delivered_at }),
          "Kural: sitede verilen, aktarılıp kargosu buradan yapılan ya da teslimi bu sistemde kaydedilen (YH24395) sipariş satış sonrasına açık; aktarımdan önce teslim edilen ve pazaryeri değil");
        ok(m.caseReasonLabel("big") === "Büyük geldi" && m.caseReasonLabel("small") === "Küçük geldi" && m.caseReasonLabel("Beğenmedim") === "Beğenmedim",
          "Talep sebebi okunur yazılıyor (Telegram / panel: “big” değil “Büyük geldi”)");
        const keys = (o) => m.orderNextStep(o).actions.map((a) => a.key);
        ok(keys({ ...base, kargonomi_tracking_code: "KSURTEST" }).includes("case_link") && keys(base).includes("case_link") && !keys(old).includes("case_link"),
          "Cevapsız teslim edilmiş siparişte “Müşteri adına değişim / iade aç” var (aktarımdan önce teslim edilende yok)", JSON.stringify(keys(base)));
        // 2026-11-26: yönetici "müşteri adına" süre sınırı olmadan açabilir (müşteri e-postayla ulaşsa da yardım)
        ok(keys({ ...base, kargonomi_tracking_code: "KSURTEST", delivered_at: new Date(Date.now() - 20 * 86400_000).toISOString() }).includes("case_link"),
          "14 günlük deneme süresi geçse de yönetici müşteri adına değişim / iade açabiliyor");
        ok(!keys({ ...old, fit_status: "trial" }).includes("case_link") && keys({ ...base, fit_status: "trial" }).includes("case_link"),
          "“Müşteri deniyor” durumunda da düğme yalnız sayfası açılabilen siparişte (aktarımdan önce teslim edilende yok)");
        const as = await api("/api/after-sale?r=00000000-0000-0000-0000-000000000000.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", { method: "GET" }).catch(() => null);
        ok(!as || as.status === 400, "Satış sonrası sayfası: imzası tutmayan bağlantı reddediliyor", as ? why(as) : "istek atılamadı");
      });

      await part("Pano: 'Süren değişim' ayrı satır, 'Bekleyen sipariş işi'nde sayılmaz", async () => {
        const fs = await import("node:fs");
        const dash = fs.readFileSync(new URL("../../src/app/admin/page.tsx", import.meta.url), "utf8");
        const list = fs.readFileSync(new URL("../../src/app/admin/orders/page.tsx", import.meta.url), "utf8");
        ok(/label: "Süren değişim", href: "\/admin\/orders\?iade=exchange_waiting"/.test(dash) && /isGeneralOrderTodo\(o\.step, hasOpenExchange\(o\), isUninvoicedShipped\(o\)\)/.test(dash)
          && /fRet === "exchange_waiting"/.test(list) && /value="exchange_waiting"/.test(list),
          "Panoda “Süren değişim” satırı (açık değişim talepleri), sipariş listesinde aynı filtre; bekleyen sipariş işinde iki kez sayılmıyor");
        // 2026-11-14: panoda "Bekleyen sipariş işi" 1 diyordu, tıklayınca liste 4 açıyordu (ücret iadesi işleri de geliyordu) →
        // pano ve liste (?todo=diger) AYNI kural: ücret iadesi / iade faturası / süren değişim kendi satırında, burada yok
        let g = null;
        try { g = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url)); } catch { /* eski Node */ }
        if (g) {
          const st = (actions, needsAction = true) => ({ stage: "x", actions: actions.map((key) => ({ key, label: key, kind: "primary" })), needsAction });
          ok(g.isGeneralOrderTodo(st(["mark_paid"]), false) && !g.isGeneralOrderTodo(st(["refund"]), false) && !g.isGeneralOrderTodo(st(["return_invoice"]), false)
            && !g.isGeneralOrderTodo(st(["send_label"]), true) && !g.isGeneralOrderTodo(st(["mark_paid"], false), false),
            "“Bekleyen sipariş işi” kuralı: ücret iadesi / iade faturası / süren değişim / işi olmayan sayılmaz");
          // AYNI SİPARİŞTE İKİ İŞ (kullanıcı 2026-11-14: "olabilirse her iki satırda da görünmeli"): her satır kendi işini
          // bağımsız sayar; "Bekleyen sipariş işi" yalnız başka satırı olmayan işler (aynı iş iki kez sayılmaz)
          const D = new Date().toISOString();
          const del = { channel: "site", import_source: null, status: "processing", payment_status: "paid", shipment_status: "delivered", invoice_status: "pending",
            fit_status: "ok", total_amount: 6998, refunded_amount: 0, created_at: D, delivered_at: D };
          // (1) Kargolanmış, faturası kesilmemiş, sırada yalnız fatura (YH24765) → yalnız "Faturası kesilmemiş"
          const inv1 = g.orderNextStep({ ...del, order_items: [{ id: "a", quantity: 1, returned_qty: 0 }] });
          // (2) Kısmi iade geldi + kalan ürünün faturası kesilmemiş → "Ücret iadesi yapılacak" VE "Faturası kesilmemiş"
          const two = g.orderNextStep({ ...del, order_items: [{ id: "a", quantity: 1, returned_qty: 1 }, { id: "b", quantity: 1, returned_qty: 0 }] });
          // (3) Ödeme bekleyen (kargolanmamış) → yalnız "Bekleyen sipariş işi"
          const pay = g.orderNextStep({ ...del, payment_status: "pending", shipment_status: "waiting", fit_status: null });
          ok(g.isUninvoicedShipped(del) && g.isInvoiceOnlyStep(inv1) && !g.isGeneralOrderTodo(inv1, false, true)
            && g.isRefundDue(two) && g.isUninvoicedShipped(del) && !g.isGeneralOrderTodo(two, false, true)
            && g.isGeneralOrderTodo(pay, false, g.isUninvoicedShipped({ ...del, shipment_status: "waiting" })),
            "Aynı siparişte iki iş: kısmi iade + fatura → hem “Ücret iadesi yapılacak” hem “Faturası kesilmemiş”; yalnız fatura işi → yalnız “Faturası kesilmemiş” (“Bekleyen sipariş işi”nde ikinci kez yok)",
            `${inv1.stage} / ${two.stage} / ${pay.stage}`);
        }
        // 2026-11-25: "Bekleyen sipariş işi" iş türüne bölündü (Ödeme beklenen / Sevk edilecek / Fatura kesilecek / İade-talep-diğer)
        ok(/todoRow\("payment"\)/.test(dash) && /href: `\/admin\/orders\?todo=\$\{t\.param\}`/.test(dash) && /fTodo && fTodo !== "all" && !inTodoKind\(o, fTodo\)/.test(list)
          && /TODO_KINDS\.find\(\(t\) => t\.param === v\)/.test(list),
          "Panodan iş türü satırına (ödeme / sevk / fatura / diğer) tıklayınca liste yalnız o işleri açıyor (pano sayısıyla aynı kural)", "pano bağlantısı / liste süzgeci eksik");
        // Satırın saydığı: açık değişim talebi (kapanan sayılmaz) — geri alınan işlemle
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "Süren değişim testi için sipariş oluşturulamadı", why(r));
        const k = sql(`BEGIN;
          INSERT INTO public.order_cases (order_id, kind, status, reason) VALUES (${lit(id)}, 'exchange', 'requested', 'big');
          SELECT 'acik:' || count(*) FROM public.order_cases WHERE order_id = ${lit(id)} AND kind = 'exchange' AND closed_at IS NULL;
          UPDATE public.order_cases SET closed_at = now() WHERE order_id = ${lit(id)};
          SELECT 'kapali:' || count(*) FROM public.order_cases WHERE order_id = ${lit(id)} AND kind = 'exchange' AND closed_at IS NULL;
          ROLLBACK;`).flat().map(String).filter((x) => /^(acik|kapali):/.test(x));
        ok(k.includes("acik:1") && k.includes("kapali:0"), "Süren değişim: açık talep sayılıyor, kapanan sayılmıyor", k.join(" / "));
      });

      await part("Pano: 'İade faturası kesilecek' ayrı satır, 'Bekleyen sipariş işi'nde sayılmaz", async () => {
        let m;
        try { m = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url)); }
        catch (e) { return add("warn", "İade faturası kuralı denenemedi", `order-next-step.ts yüklenemedi (Node TS desteği?): ${String(e?.message || e).slice(0, 120)}`); }
        const due = (o) => m.isReturnInvoiceDue(m.orderNextStep(o));
        const ty = { channel: "trendyol", status: "delivered", payment_status: "paid", shipment_status: "delivered", mp_claim_state: "done", total_amount: 849 };
        ok(due({ ...ty, invoice_status: "invoiced" }), "Trendyol iadesi işlenmiş, faturalı sipariş → 'İade faturası kesilecek'te sayılır");
        ok(m.orderNextStep({ ...ty, invoice_status: "invoiced" }).actions.map((a) => a.key).join(",") === "return_invoice_parasut,return_invoice", "İade faturası adımında önce 'İade faturasını kes (Paraşüt)', sonra elle işaret");
        ok(!due({ ...ty, invoice_status: "return_invoiced" }), "'İade faturası kesildi' denince satırdan düşer");
        const site = { channel: "site", payment_status: "refunded", shipment_status: "returned", total_amount: 1000, refunded_amount: 1000 };
        ok(due({ ...site, invoice_status: "invoiced" }), "Site: iade geldi + ücret iade edildi + faturalı → sayılır");
        ok(!due({ ...site, payment_status: "paid", refunded_amount: 0, invoice_status: "invoiced" }), "Site: ücret iadesi henüz yapılmamışsa 'Bekleyen sipariş işi'nde kalır");
      });

      await part("Talep & Geri Bildirim: Planla (panodan düşer) + not silme yalnız yönetici", async () => {
        const fid = one(`INSERT INTO public.feedback (message, source) VALUES ('REGRESYON-TEST talep', 'admin') RETURNING id`);
        try {
          const cnt = async () => Number((await rest("feedback?select=id&is_handled=eq.false&id=eq." + fid, { token: F.admin.token })).json?.length ?? -1);
          const before = await cnt();
          await rest(`feedback?id=eq.${fid}`, { token: F.member.token, method: "PATCH", body: { is_handled: true } });
          ok(one(`SELECT is_handled FROM public.feedback WHERE id = ${lit(fid)}`) === "f", "Üye talebi planlayamıyor");
          const pl = await rest(`feedback?id=eq.${fid}`, { token: F.admin.token, method: "PATCH", body: { is_handled: true } });
          ok(pl.status < 300 && before === 1 && (await cnt()) === 0, "Yönetici 'Planla' deyince talep Planlandı'ya geçer, panonun bekleyen sayısından düşer", `HTTP ${pl.status} · önce ${before}`);
          await rest(`feedback?id=eq.${fid}`, { token: F.member.token, method: "DELETE" });
          ok(one(`SELECT count(*) FROM public.feedback WHERE id = ${lit(fid)}`) === "1", "Üye talep notunu silemiyor");
          const d = await rest(`feedback?id=eq.${fid}`, { token: F.admin.token, method: "DELETE" });
          ok(d.status < 300 && one(`SELECT count(*) FROM public.feedback WHERE id = ${lit(fid)}`) === "0", "Yönetici talep notunu silebiliyor", `HTTP ${d.status}`);
        } finally {
          sql(`DELETE FROM public.feedback WHERE id = ${lit(fid)}`);
        }
      });

      await part("Basit Kargo: yetki, gizli token, webhook anahtarı, sağlayıcı alanı", async () => {
        const anon = await api("/api/admin/basitkargo", { body: { op: "status" } });
        const mem = await api("/api/admin/basitkargo", { token: F.member.token, body: { op: "status" } });
        ok(anon.status === 401 && mem.status === 403, "Girişsiz / üye Basit Kargo ayarına erişemiyor", `girişsiz ${anon.status} · üye ${mem.status}`);
        const ad = await api("/api/admin/basitkargo", { token: F.admin.token, body: { op: "status" } });
        const tok = one(`SELECT coalesce(basitkargo_api_token, '') FROM public.settings ORDER BY id LIMIT 1`);
        ok(ad.status === 200 && !/"(token|basitkargo_api_token)"\s*:/.test(ad.text) && !(tok && ad.text.includes(tok)), "Yönetici durumu görüyor, API token yanıtta yok", why(ad));
        const gs = await api("/api/admin/settings", { method: "GET", token: F.admin.token });
        ok(gs.status === 200 && !/basitkargo_/.test(gs.text), "Genel ayar yanıtında Basit Kargo alanları yok (token tarayıcıya gitmez)", `HTTP ${gs.status}`);
        const sAnon = await rest("settings?select=basitkargo_api_token&limit=1");
        const sMem = await rest("settings?select=basitkargo_webhook_key&limit=1", { token: F.member.token });
        ok(sAnon.status >= 400 && sMem.status >= 400, "Token / webhook anahtarı dışarıdan / üyeden okunamıyor", `girişsiz ${sAnon.status} · üye ${sMem.status}`);
        const w0 = await api("/api/basitkargo/webhook", { body: { id: "1", status: "DELIVERED" } });
        const w1 = await api("/api/basitkargo/webhook?key=yanlis-anahtar", { body: { id: "1", status: "DELIVERED" } });
        ok(w0.status === 401 && w1.status === 401, "Webhook anahtarsız / yanlış anahtarla reddediliyor", `anahtarsız ${w0.status} · yanlış ${w1.status}`);
        const inf = await api("/api/kargonomi/ship", { token: F.admin.token, body: { op: "info" } });
        const infM = await api("/api/kargonomi/ship", { token: F.member.token, body: { op: "info" } });
        ok(inf.status === 200 && ["kargonomi", "basitkargo"].includes(inf.json?.provider) && infM.status === 403, "Kargoya ver: etkin sağlayıcı yöneticiye görünüyor, üye çağıramıyor", `yönetici ${inf.status} ${inf.json?.provider} · üye ${infM.status}`);
        ok(Array.isArray(inf.json?.available) && inf.json.available.every((x) => ["kargonomi", "basitkargo"].includes(x.provider)), "Kargoya ver: hazır sağlayıcı listesi geliyor (ikisi de hazırsa pencerede seçilir)", JSON.stringify(inf.json?.available));
        const kt = await api("/api/kargonomi/ship", { token: F.admin.token, body: { op: "test" } });
        const ktM = await api("/api/kargonomi/ship", { token: F.member.token, body: { op: "test" } });
        const ktok = one(`SELECT coalesce(kargonomi_api_token, '') FROM public.settings ORDER BY id LIMIT 1`);
        ok(kt.status !== 500 && kt.status !== 404 && ktM.status === 403 && !(ktok && kt.text.includes(ktok)), "Kargonomi bağlantı denemesi: yönetici çalıştırır (token yanıtta yok), üye çağıramaz", `yönetici ${kt.status} · üye ${ktM.status}`);
        const ck0 = await api("/api/kargonomi/ship", { token: F.admin.token, body: { op: "check", order_id: "00000000-0000-0000-0000-000000000000" } });
        ok(ck0.status === 404, "Kargo durum sorgusu: olmayan siparişte 404 (çökmez)", why(ck0));
        const lb = await api("/api/admin/basitkargo", { token: F.admin.token, body: { op: "label", orderId: "00000000-0000-0000-0000-000000000000" } });
        ok(lb.status === 409 || lb.status === 400, "Basit Kargo gönderisi olmayan siparişte resmî etiket istenmiyor", why(lb));
        const ck = sql(`BEGIN;
          CREATE TEMP TABLE _bk (k text, v boolean);
          DO $bk$ BEGIN
            BEGIN
              UPDATE public.orders SET kargo_api = 'baska' WHERE id = (SELECT id FROM public.orders LIMIT 1);
              INSERT INTO _bk VALUES ('yanlis', false);
            EXCEPTION WHEN check_violation THEN INSERT INTO _bk VALUES ('yanlis', true); END;
          END $bk$;
          SELECT k, v FROM _bk;
          ROLLBACK;`);
        ok(ck.some((x) => x[0] === "yanlis" && x[1] === "t"), "Siparişin kargo sağlayıcısı yalnız kargonomi / basitkargo olabilir", JSON.stringify(ck));
      });

      await part("Model (kategorinin alt kırılımı): yalnız panel, kategori değişince boşalır", async () => {
        const mu = await rest("product_models", { token: F.member.token, method: "POST", body: { category_id: F.cat, code: "99" } });
        ok(mu.status >= 400 && one(`SELECT count(*) FROM public.product_models WHERE category_id = ${lit(F.cat)}`) === "0", "Üye model ekleyemiyor", `HTTP ${mu.status}`);
        const ad = await rest("product_models", { token: F.admin.token, method: "POST", body: { category_id: F.cat, code: "01", name: "REGRESYON-TEST" }, headers: { Prefer: "return=representation" } });
        const mid = ad.json?.[0]?.id;
        ok(ad.status < 300 && !!mid, "Yönetici kategoriye model ekleyebiliyor (01)", `HTTP ${ad.status} ${ad.text.slice(0, 120)}`);
        if (!mid) return;
        try {
          const dup = await rest("product_models", { token: F.admin.token, method: "POST", body: { category_id: F.cat, code: " 01 " } });
          ok(dup.status >= 400, "Aynı kategoride aynı model kodu ikinci kez eklenemiyor", `HTTP ${dup.status}`);
          const an = await rest(`product_models?id=eq.${mid}&select=id`);
          const mr = await rest(`product_models?id=eq.${mid}&select=id`, { token: F.member.token });
          ok(!(an.json || []).length && !(mr.json || []).length, "Modeller müşteriye görünmüyor (girişsiz / üye okuyamıyor)", `anon ${an.status} ${(an.json || []).length} · üye ${mr.status} ${(mr.json || []).length}`);
          // Geri alınan işlem: ürüne model → kategori değişince model boşalır; başka kategorinin modeli bağlanamaz; model silinince ürün modelsiz
          const r = sql(`BEGIN;
            UPDATE public.products SET model_id = ${lit(mid)} WHERE id = ${lit(F.prod)};
            SELECT coalesce(model_id::text, '-') FROM public.products WHERE id = ${lit(F.prod)};
            UPDATE public.products SET category_id = NULL WHERE id = ${lit(F.prod)};
            SELECT coalesce(model_id::text, '-') FROM public.products WHERE id = ${lit(F.prod)};
            UPDATE public.products SET model_id = ${lit(mid)} WHERE id = ${lit(F.prod)};
            SELECT coalesce(model_id::text, '-') FROM public.products WHERE id = ${lit(F.prod)};
            UPDATE public.products SET category_id = ${lit(F.cat)}, model_id = ${lit(mid)} WHERE id = ${lit(F.prod)};
            DELETE FROM public.product_models WHERE id = ${lit(mid)};
            SELECT coalesce(model_id::text, '-') FROM public.products WHERE id = ${lit(F.prod)};
            ROLLBACK;`).flat().map(String).filter((x) => x === mid || x === "-");
          ok(r[0] === mid, "Ürüne kendi kategorisinin modeli bağlanıyor", r.join(" / "));
          ok(r[1] === "-", "Ürünün kategorisi değişince model kendiliğinden boşalıyor", r.join(" / "));
          ok(r[2] === "-", "Başka kategorinin modeli ürüne bağlanamıyor", r.join(" / "));
          ok(r[3] === "-", "Model silinince ürün modelsiz kalıyor (ürün silinmiyor)", r.join(" / "));
        } finally {
          sql(`UPDATE public.products SET model_id = NULL WHERE id = ${lit(F.prod)}; DELETE FROM public.product_models WHERE category_id = ${lit(F.cat)};`);
        }
      });

      await part("Aynı barkod / SKU iki kez kaydedilemez (harf / boşluk farkı dahil)", async () => {
        // Geri alınan işlem içinde: hiçbir şey kalıcı olmaz, pazaryeri kuyruğuna da bir şey kalmaz
        const r = sql(`BEGIN;
          CREATE TEMP TABLE _bc (k text, v boolean);
          DO $bc$ DECLARE a uuid; BEGIN
            INSERT INTO public.product_variants (product_id, price, stock, is_active, barcode) VALUES (${lit(F.prod)}, 1, 0, false, 'RGT-BARKOD-1') RETURNING id INTO a;
            BEGIN
              INSERT INTO public.product_variants (product_id, price, stock, is_active, barcode) VALUES (${lit(F.prod)}, 1, 0, false, ' rgt-barkod-1 ');
              INSERT INTO _bc VALUES ('ikinci', false);
            EXCEPTION WHEN unique_violation THEN INSERT INTO _bc VALUES ('ikinci', true); END;
            UPDATE public.product_variants SET barcode = 'RGT-BARKOD-1' WHERE id = a;
            INSERT INTO _bc VALUES ('ayni_kayit', true);
            INSERT INTO public.product_variants (product_id, price, stock, is_active, barcode) VALUES (${lit(F.prod)}, 1, 0, false, 'RGT-BARKOD-2'), (${lit(F.prod)}, 1, 0, false, '  ');
            INSERT INTO _bc VALUES ('farkli_ve_bos', true);
            -- SKU: aynı kural
            UPDATE public.product_variants SET sku = 'RGT-SKU-1' WHERE id = a;
            BEGIN
              INSERT INTO public.product_variants (product_id, price, stock, is_active, sku) VALUES (${lit(F.prod)}, 1, 0, false, 'rgt-sku-1 ');
              INSERT INTO _bc VALUES ('sku_ikinci', false);
            EXCEPTION WHEN unique_violation THEN INSERT INTO _bc VALUES ('sku_ikinci', true); END;
            INSERT INTO public.product_variants (product_id, price, stock, is_active, sku) VALUES (${lit(F.prod)}, 1, 0, false, ''), (${lit(F.prod)}, 1, 0, false, NULL);
            INSERT INTO _bc VALUES ('sku_bos', true);
            -- Kural gelmeden önce oluşmuş tekrar: değiştirmeden yeniden kaydetmek de reddedilir (pasif ürün de olsa)
            ALTER TABLE public.product_variants DISABLE TRIGGER trg_variant_barcode_unique;
            INSERT INTO public.product_variants (product_id, price, stock, is_active, barcode) VALUES (${lit(F.prod)}, 1, 0, false, 'RGT-BARKOD-3') RETURNING id INTO a;
            INSERT INTO public.product_variants (product_id, price, stock, is_active, barcode) VALUES (${lit(F.prod)}, 1, 0, false, 'RGT-BARKOD-3');
            ALTER TABLE public.product_variants ENABLE TRIGGER trg_variant_barcode_unique;
            BEGIN
              UPDATE public.product_variants SET barcode = 'RGT-BARKOD-3' WHERE id = a;
              INSERT INTO _bc VALUES ('eski_tekrar', false);
            EXCEPTION WHEN unique_violation THEN INSERT INTO _bc VALUES ('eski_tekrar', true); END;
          END $bc$;
          SELECT k, v FROM _bc;
          ROLLBACK;`);
        const got = Object.fromEntries(r.map((x) => [x[0], x[1] === "t"]));
        ok(got.ikinci === true, "Aynı barkodla ikinci varyant reddediliyor (büyük / küçük harf, boşluk farkı da)", JSON.stringify(got));
        ok(got.ayni_kayit === true, "Barkodu değişmeyen varyant kaydedilebiliyor", JSON.stringify(got));
        ok(got.farkli_ve_bos === true, "Farklı barkod ve boş barkod serbest", JSON.stringify(got));
        ok(got.sku_ikinci === true, "Aynı SKU ile ikinci varyant reddediliyor (harf / boşluk farkı da)", JSON.stringify(got));
        ok(got.sku_bos === true, "Boş SKU serbest", JSON.stringify(got));
        ok(got.eski_tekrar === true, "Önceden kalmış tekrar barkod değiştirilmeden de kaydedilemiyor (pasif üründe de)", JSON.stringify(got));
        // Ürün formunun ön kontrolü: yalnız yönetici sorabilir
        const body = { p_product: null, p_barcodes: ["RGT-YOK-BARKOD"], p_skus: [] };
        const m = await rest("rpc/variant_code_conflicts", { token: F.member.token, method: "POST", body });
        ok(m.status >= 400, "Üye barkod ön kontrolünü çağıramıyor", `HTTP ${m.status}`);
        const ad = await rest("rpc/variant_code_conflicts", { token: F.admin.token, method: "POST", body });
        ok(ad.status === 200 && Array.isArray(ad.json) && ad.json.length === 0, "Yönetici barkod ön kontrolü çalışıyor", `HTTP ${ad.status}`);
      });

      await part("Üretilmeyen numara silinir (fiyat / stok listelerinden çıkar)", async () => {
        const vid = insert("product_variants", { product_id: F.prod, price: 1000, stock: 0, is_active: false });
        sql(`INSERT INTO public.item_prices (product_id, variant_id, price_list_id, amount) SELECT ${lit(F.prod)}, ${lit(vid)}, id, 900 FROM public.price_lists WHERE code = 'trendyol_sale'`);
        const mu = await rest(`product_variants?id=eq.${vid}`, { token: F.member.token, method: "DELETE" });
        ok(num(`SELECT count(*) FROM public.product_variants WHERE id = ${lit(vid)}`) === 1, "Üye numara silemiyor", `HTTP ${mu.status}`);
        const ad = await rest(`product_variants?id=eq.${vid}`, { token: F.admin.token, method: "DELETE" });
        ok(ad.status < 300 && num(`SELECT count(*) FROM public.product_variants WHERE id = ${lit(vid)}`) === 0
          && num(`SELECT count(*) FROM public.item_prices WHERE variant_id = ${lit(vid)}`) === 0,
          "Yönetici numarayı siliyor; fiyat listelerinden de çıkıyor", `HTTP ${ad.status}`);
      });

      await part("Kart ödemesi dönüşü: sipariş ödeme anahtarıyla bulunur, ret nedeni müşteriye gider", async () => {
        // Havale siparişi kart denemesi gibi işaretlenir; sahte anahtarla dönüş → iyzico "başarısız" der →
        // sipariş ANAHTARLA bulunmalı (eskiden boş conversationId ile aranıp bulunamıyordu) ve iptal + not düşmeli
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "Kart dönüşü testi için sipariş oluşturulamadı", why(r));
        const tok = `RGT-TOKEN-${RUN}`;
        sql(`UPDATE public.orders SET payment_method = 'iyzico', iyzico_token = ${lit(tok)} WHERE id = ${lit(id)}`);
        const cb = await fetch(`${t.APP}/api/checkout/iyzico/callback`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `token=${encodeURIComponent(tok)}` })
          .then(async (x) => ({ status: x.status, text: await x.text() })).catch((e) => ({ status: 0, text: String(e) }));
        const o = ord(id);
        const note = one(`SELECT note FROM public.order_events WHERE order_id = ${lit(id)} AND note LIKE 'Kart ödemesi başarısız%' LIMIT 1`);
        if (/neden=teknik/.test(cb.text)) {
          add("warn", "Kart dönüşü denenemedi", "iyzico'ya ulaşılamadı ya da anahtar yok (teknik) — sipariş eşleşmesi doğrulanmadı");
        } else {
          ok(o.status === "cancelled" && !!note, "Kart dönüşünde sipariş ödeme anahtarıyla bulunuyor (başarısız → iptal + gerekçe notu)", `HTTP ${cb.status}, durum ${o.status}, not: ${note || "yok"}`);
          ok(/neden=(banka|iptal)/.test(cb.text), "Başarısız ödemede müşteriye neden bilgisi gidiyor", cb.text.slice(0, 160));
          // Güvenlik 2026-11-16: adrese serbest metin (mesaj) konmuyor; aynı dönüş ikinci kez gelince yan etki yok
          ok(!/[?&](amp;)?mesaj=/.test(cb.text), "Başarısız ödeme dönüş adresinde serbest metin (mesaj) yok", cb.text.slice(0, 160));
          const notes1 = num(`SELECT count(*) FROM public.order_events WHERE order_id = ${lit(id)} AND note LIKE 'Kart ödemesi başarısız%'`);
          const cb2 = await fetch(`${t.APP}/api/checkout/iyzico/callback`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `token=${encodeURIComponent(tok)}` })
            .then(async (x) => ({ status: x.status, text: await x.text() })).catch((e) => ({ status: 0, text: String(e) }));
          const notes2 = num(`SELECT count(*) FROM public.order_events WHERE order_id = ${lit(id)} AND note LIKE 'Kart ödemesi başarısız%'`);
          ok(cb2.status === 200 && notes1 === 1 && notes2 === 1, "Aynı kart dönüşü ikinci kez gelince yeniden işlenmiyor (not / stok / kredi tek sefer)",
            `ikinci dönüş HTTP ${cb2.status}, not sayısı ${notes1} → ${notes2}`);
        }
      });

      await part("Sipariş satırı ürün koduyla bağlanır (kayıt gerçekten yazılır)", async () => {
        // Eskiden tarayıcıdan yazılıyordu, order_items'ta yönetici yazma kuralı olmadığından SESSİZCE kaydolmuyordu
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "Satır bağlama testi için sipariş oluşturulamadı", why(r));
        const item = row(`SELECT id, variant_id FROM public.order_items WHERE order_id = ${lit(id)} AND unit_price > 0 LIMIT 1`);
        const code = `RGT-LINK-${RUN}`;
        sql(`UPDATE public.product_variants SET sku = ${lit(code)} WHERE id = ${lit(item.variant_id)}`);
        sql(`UPDATE public.order_items SET variant_id = NULL, product_id = NULL, sku = NULL WHERE id = ${lit(item.id)}`);
        try {
          const m = await api("/api/admin/orders/item-sku", { token: F.member.token, body: { itemId: item.id, code } });
          ok(m.status === 403, "Üye sipariş satırını değiştiremiyor", why(m));
          const a = await api("/api/admin/orders/item-sku", { token: F.admin.token, body: { itemId: item.id, code: code.toLowerCase() } });
          const after = row(`SELECT variant_id, sku FROM public.order_items WHERE id = ${lit(item.id)}`);
          ok(a.status === 200 && after.variant_id === item.variant_id && after.sku === code, "Yönetici satırı ürün koduyla bağlıyor (harf farkı yok sayılıyor, veritabanına yazılıyor)", `${why(a)} → ${JSON.stringify(after)}`);
          const nf = await api("/api/admin/orders/item-sku", { token: F.admin.token, body: { itemId: item.id, code: "RGT-YOK-KOD" } });
          ok(nf.status === 404, "Sitede olmayan kod reddediliyor", why(nf));
        } finally {
          sql(`UPDATE public.product_variants SET sku = NULL WHERE id = ${lit(item.variant_id)} AND sku = ${lit(code)}`);
        }
      });

      await part("Kargo etiketi: kodsuz basılmaz, yazdırılan kod saklanır, kod değişince fark görünür", async () => {
        // Kargoya ver penceresinden de basılır (kod gelince; Basit Kargo'da resmî etiket) — 2026-11-05
        const kd = (await import("node:fs")).readFileSync(new URL("../../src/components/admin/KargonomiDialog.tsx", import.meta.url), "utf8");
        ok(/printShippingLabels\(\[o\.id\]\)/.test(kd) && /Etiketi yazdır/.test(kd), "Kargoya ver penceresinde kod gelince “Etiketi yazdır” var", "KargonomiDialog'da etiket düğmesi yok");
        // Entegrasyon kodu (KSUR…) etikette kalır: firma şubede okutup kendi takip kodunu üretince "yeniden yazdır" denmez (2026-11-06)
        try {
          const lc = await import(new URL("../../src/lib/label-code.ts", import.meta.url));
          const ksur = { kargonomi_tracking_code: "KSURTEST1", cargo_tracking_number: "13078239122931", label_printed_code: "KSURTEST1" };
          ok(lc.labelCode(ksur) === "KSURTEST1" && !lc.labelOutdated(ksur), "Firma kendi takip kodunu üretince etiket “eski” sayılmıyor, etikete entegrasyon kodu basılıyor", JSON.stringify({ code: lc.labelCode(ksur), outdated: lc.labelOutdated(ksur) }));
          ok(lc.labelOutdated({ ...ksur, kargonomi_tracking_code: "KSURTEST2", cargo_tracking_number: "KSURTEST2" }), "Entegrasyon kodu değişince (iptal + yeniden gönderim) “yeniden yazdır” deniyor");
        } catch (e) { add("warn", "Etiket kodu kuralı denenemedi", String(e?.message || e).slice(0, 120)); }
        const r1 = await order([MAIN(1)]);
        const r2 = await order([MAIN(1)]);
        const a = r1.json?.orderId, b = r2.json?.orderId;
        if (!a || !b) return add("fail", "Etiket testi için sipariş oluşturulamadı", why(r1.json?.orderId ? r2 : r1));
        const code = `RGT${RUN.toUpperCase()}KARGO1`;
        sql(`UPDATE public.orders SET cargo_provider = 'Yurtiçi Kargo', cargo_tracking_number = ${lit(code)} WHERE id = ${lit(a)}`);
        const m = await api("/api/admin/orders/labels", { token: F.member.token, body: { ids: [a] } });
        ok(m.status === 403, "Üye kargo etiketi verisi alamıyor (adres / telefon)", why(m));
        const p = await api("/api/admin/orders/labels", { token: F.admin.token, body: { ids: [a, b], mark: true } });
        const l = p.json?.labels?.[0];
        ok(p.status === 200 && p.json?.labels?.length === 1 && l?.code === code && l?.items?.length >= 1 && !!l?.to?.city,
          "Kargo kodu olan siparişin etiketi geliyor (adres + paket içeriği)", `${why(p)} → ${JSON.stringify(l || {}).slice(0, 160)}`);
        ok((p.json?.skipped || []).some((s) => s.reason === "kargo kodu yok"), "Kargo kodu olmayan siparişe etiket basılmıyor", JSON.stringify(p.json?.skipped || []));
        ok(one(`SELECT label_printed_code FROM public.orders WHERE id = ${lit(a)}`) === code && one(`SELECT label_printed_code IS NULL FROM public.orders WHERE id = ${lit(b)}`) === "t",
          "Yazdırılan kargo kodu siparişe kaydedildi (basılmayana kaydedilmedi)", "label_printed_code yazılmadı");
        sql(`UPDATE public.orders SET cargo_tracking_number = ${lit(code + "X")} WHERE id = ${lit(a)}`);
        ok(one(`SELECT label_printed_code IS DISTINCT FROM cargo_tracking_number FROM public.orders WHERE id = ${lit(a)}`) === "t",
          "Kargo kodu değişince eski etiket fark ediliyor ('etiketi yeniden yazdır')", "kod karşılaştırması tutmadı");
        const s0 = await api("/api/admin/orders/labels", { token: F.admin.token, body: { getSize: true } });
        const bad = await api("/api/admin/orders/labels", { token: F.admin.token, body: { size: "a4" } });
        ok(["a5", "100x150"].includes(s0.json?.size) && bad.status === 400, "Etiket boyutu ayarı okunuyor, geçersiz boyut reddediliyor", `${why(s0)} / ${why(bad)}`);
      });

      await part("Entegrasyon etiketi basılınca 'Kargo hazırlandı' (Paket hazır kendiliğinden)", async () => {
        const r1 = await order([MAIN(1)]);
        const r2 = await order([MAIN(1)]);
        const a = r1.json?.orderId, b = r2.json?.orderId;
        if (!a || !b) return add("fail", "Etiket → kargo hazırlandı testi için sipariş oluşturulamadı", why(r1));
        sql(`UPDATE public.orders SET payment_status = 'paid', status = 'processing', shipment_status = 'preparing', kargonomi_tracking_code = 'RGKH' || substr(id::text, 1, 6) WHERE id = ${lit(a)};
             UPDATE public.orders SET kargonomi_tracking_code = 'RGKH' || substr(id::text, 1, 6) WHERE id = ${lit(b)};
             UPDATE public.orders SET label_printed_code = kargonomi_tracking_code, label_printed_at = now() WHERE id IN (${lit(a)}, ${lit(b)});`);
        ok(one(`SELECT packed_at IS NOT NULL FROM public.orders WHERE id = ${lit(a)}`) === "t" && ord(a).shipment_status === "preparing",
          "Ödenmiş siparişte entegrasyon etiketi basılınca 'Kargo hazırlandı' (henüz Kargoda değil, e-posta yok)", `packed_at ${ord(a).packed_at} · ${ord(a).shipment_status}`);
        ok(one(`SELECT packed_at IS NULL FROM public.orders WHERE id = ${lit(b)}`) === "t", "Ödemesi alınmamış siparişte etiket 'Kargo hazırlandı' yapmıyor", "packed_at doldu");
        // Eski siteden aktarılan, kargosu buradan yapılan sipariş de aynı (etiket kutusu ona da açık — 2026-11-04)
        const r3 = await order([MAIN(1)]);
        const c3 = r3.json?.orderId;
        if (c3) {
          sql(`UPDATE public.orders SET import_source = 'regresyon', payment_status = 'paid', status = 'processing', shipment_status = 'preparing', kargonomi_tracking_code = 'RGKI' || substr(id::text, 1, 6) WHERE id = ${lit(c3)};
               UPDATE public.orders SET label_printed_code = kargonomi_tracking_code, label_printed_at = now() WHERE id = ${lit(c3)};`);
          ok(one(`SELECT packed_at IS NOT NULL FROM public.orders WHERE id = ${lit(c3)}`) === "t", "Aktarılmış siparişte de entegrasyon etiketi basılınca 'Kargo hazırlandı'", `packed_at ${ord(c3).packed_at}`);
        }
      });

      await part("Paket hazır → kurye aldı (gece paketlenir, e-posta kurye alınca)", async () => {
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "Paket hazır testi için sipariş oluşturulamadı", why(r));
        const flow = (token, body) => api("/api/admin/orders/ship-flow", { token, body });
        const m = await flow(F.member.token, { op: "packed", orderId: id });
        ok(m.status === 403, "Üye 'Paket hazır' diyemiyor", why(m));
        const unpaid = await flow(F.admin.token, { op: "packed", orderId: id });
        ok(unpaid.status === 400 && one(`SELECT packed_at IS NULL FROM public.orders WHERE id = ${lit(id)}`) === "t", "Ödemesi alınmamış site siparişi paketlenemiyor", why(unpaid));
        await rest(`orders?id=eq.${id}`, { token: F.admin.token, method: "PATCH", body: { payment_status: "paid", status: "processing", shipment_status: "preparing" } });
        const p = await flow(F.admin.token, { op: "packed", orderId: id });
        const o1 = ord(id);
        ok(p.status === 200 && !!o1.packed_at && o1.shipment_status === "preparing", "Paket hazır: kargo bekliyor, sipariş henüz 'Kargoda' değil (e-posta gitmez)", `${why(p)} → ${o1.shipment_status}, packed_at ${o1.packed_at}`);
        // FATURA SEVKİYATTA (C2, 2026-11-14): site siparişinin faturası "Paket hazır" anında kesilir (test siparişinde Paraşüt'e
        // gidilmez → "test"); kesilmediyse sıradaki adım "Paket hazır — fatura kesilecek"; PDF "Kargoya verildi" e-postasının ekinde
        ok(p.json?.invoice?.status === "test", "Site siparişinde fatura “Paket hazır” anında kesiliyor (test siparişi Paraşüt'e gitmez)", JSON.stringify(p.json?.invoice || null));
        {
          let nx = null;
          try { nx = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url)); } catch { /* eski Node */ }
          if (nx) {
            const st = nx.orderNextStep({ channel: "site", payment_status: "paid", status: "processing", shipment_status: "preparing", invoice_status: "pending", total_amount: 100, cargo_tracking_number: "ELLE1", packed_at: new Date().toISOString() });
            ok(st.needsAction && st.actions.some((a) => a.key === "invoice") && st.actions.some((a) => a.key === "picked_up"), "Paket hazır ama fatura kesilmemiş: “fatura kesilecek” işi + Kurye aldı", st.stage);
          }
          const fs = await import("node:fs");
          const nt = fs.readFileSync(new URL("../../src/lib/notifications.ts", import.meta.url), "utf8");
          const pi = fs.readFileSync(new URL("../../src/lib/parasut-invoice.ts", import.meta.url), "utf8");
          ok(/trigger === "order_shipped"[^\n]*parasut_pdf_path && !order\.invoice_emailed_at/.test(nt) && /\.\.\.\(attachments\.length \? \{ attachments \} : \{\}\)/.test(nt)
            && /=== "site" && \["shipped", "delivered", "undelivered", "returned"\]\.includes\(o\.shipment_status/.test(pi),
            "Fatura PDF'i “Kargoya verildi” e-postasının ekinde; kargodan önce ayrı fatura e-postası gitmiyor", "kargo e-postası eki / fatura e-postası kuralı");
        }
        const k = await flow(F.admin.token, { op: "picked_up", ids: [id] });
        ok(k.status === 200 && (k.json?.shipped || []).includes(id) && ord(id).shipment_status === "shipped", "Kurye aldı: sipariş kargoda", `${why(k)} → ${ord(id).shipment_status}`);
        ok(one(`SELECT shipped_at IS NOT NULL FROM public.orders WHERE id = ${lit(id)}`) === "t", "Kargoya verilme anı kaydedildi (fatura 7 gün takibi)", "shipped_at boş");
        const hbx = await flow(F.admin.token, { op: "hb_package", orderId: id });
        ok(hbx.status === 502 && /Hepsiburada/.test(hbx.json?.error || ""), "Hepsiburada paketleme yalnız Hepsiburada siparişinde", why(hbx));
        const ds = await api("/api/admin/orders/labels", { token: F.admin.token, body: { getSize: true } });
        const dbad = await api("/api/admin/orders/labels", { token: F.admin.token, body: { hbDesi: 0 } });
        ok(Number(ds.json?.hbDesi) >= 1 && dbad.status === 400, "Hepsiburada paket desisi ayarı okunuyor, geçersiz değer reddediliyor", `${why(ds)} / ${why(dbad)}`);
        const k2 = await flow(F.admin.token, { op: "picked_up", ids: [id] });
        ok(k2.status === 200 && !(k2.json?.shipped || []).includes(id), "Kurye aldı ikinci kez: tekrar işlenmiyor (e-posta bir kez)", why(k2));
        // Eski siteden aktarılan sipariş (attipas kanalı) de paketlenip kuryeye verilebiliyor. Fatura (kullanıcı 2026-11-15):
        // Paraşüt'e geçişten (UNINVOICED_SINCE) sonraki aktarılmış siparişte paket hazır anında kesilir, öncekinde denenmez
        const r2 = await order([MAIN(1)]);
        const im = r2.json?.orderId;
        if (!im) return add("fail", "Aktarılmış sipariş testi için sipariş oluşturulamadı", why(r2));
        sql(`UPDATE public.orders SET import_source = 'woocommerce', channel = 'attipas', payment_status = 'paid', status = 'processing', shipment_status = 'preparing' WHERE id = ${lit(im)}`);
        const ip = await flow(F.admin.token, { op: "packed", orderId: im });
        ok(ip.status === 200 && !!ord(im).packed_at && ip.json?.invoice?.status === "test", "Aktarılmış yeni sipariş 'Paket hazır' olabiliyor ve faturası o an kesiliyor (test siparişi Paraşüt'e gitmez)", why(ip));
        {
          let nx = null;
          try { nx = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url)); } catch { /* eski Node */ }
          if (nx) {
            const neu = nx.autoInvoiceHere({ channel: "attipas", import_source: "woocommerce", created_at: "2026-11-15T10:00:00Z" });
            const old = nx.autoInvoiceHere({ channel: "site", import_source: "woocommerce", created_at: "2026-09-01T10:00:00Z" });
            const mp = nx.autoInvoiceHere({ channel: "trendyol", created_at: "2026-11-15T10:00:00Z" });
            ok(neu && !old && !mp && nx.autoInvoiceHere({ channel: "site" }), "Paket hazır faturası: site + Paraşüt sonrası aktarılan sipariş evet; eski aktarılan ve pazaryeri hayır", `${neu}/${old}/${mp}`);
          }
          // Basit Kargo / toplu etiket basılınca ("Kargo hazırlandı" tetikleyicisi) fatura da kesiliyor — kod sunucuda kaydedilir
          const fs = await import("node:fs");
          const bl = fs.readFileSync(new URL("../../src/lib/basit-label-print.ts", import.meta.url), "utf8");
          const lr = fs.readFileSync(new URL("../../src/app/api/admin/orders/labels/route.ts", import.meta.url), "utf8");
          ok(/op: "label_printed"/.test(bl) && !/\.update\(\{ label_printed_code/.test(bl) && /invoiceIfPacked\(sb, id, "etiket basıldı"\)/.test(lr),
            "Etiket basılınca kargo hazırlanan site siparişinin faturası da kesiliyor", "basit-label-print / labels route");
        }
        const lp0 = await flow(F.member.token, { op: "label_printed", orderId: im, code: "RGT1" });
        ok(lp0.status === 403, "Üye etiket basıldı işaretleyemiyor", why(lp0));
        const lp = await flow(F.admin.token, { op: "label_printed", orderId: im, code: "RGT1" });
        ok(lp.status === 200 && one(`SELECT label_printed_code FROM public.orders WHERE id = ${lit(im)}`) === "RGT1" && lp.json?.invoice?.status === "test",
          "Etiket basıldı (Basit Kargo): kod kaydediliyor, kargo hazırsa fatura deneniyor", why(lp));
        const ik = await flow(F.admin.token, { op: "picked_up", ids: [im] });
        ok(ik.status === 200 && (ik.json?.shipped || []).includes(im) && ord(im).shipment_status === "shipped", "Aktarılmış sipariş: kurye aldı → kargoda", why(ik));
      });

      await part("Trendyol iadesi (kısmi): onaylanmış talep sitede işlenir — iade gelen adet + cirodan düşüm", async () => {
        const r = await order([MAIN(2)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "Trendyol iade testi için sipariş oluşturulamadı", why(r));
        const flow = (token, body) => api("/api/admin/orders/ship-flow", { token, body });
        // Trendyol'da onaylanmış (Accepted) talep → Trendyol'a istek gitmez; 2 adetten 1'i iade
        sql(`UPDATE public.orders SET channel = 'trendyol', payment_status = 'paid', status = 'delivered', shipment_status = 'delivered', mp_claim_state = 'accepted' WHERE id = ${lit(id)}`);
        const it = one(`SELECT id FROM public.order_items WHERE order_id = ${lit(id)} LIMIT 1`);
        sql(`INSERT INTO public.mp_claim_items (id, claim_id, order_id, order_item_id, status, reason) VALUES (${lit("REGRESYON-" + RUN)}, 'REGRESYON', ${lit(id)}, ${lit(it)}, 'Accepted', 'Bedeni küçük geldi')`);
        const before = ord(id);
        const m = await flow(F.member.token, { op: "mp_claim", orderId: id, restock: false });
        ok(m.status === 403, "Üye Trendyol iadesini işleyemiyor", why(m));
        const c = await flow(F.admin.token, { op: "mp_claim", orderId: id, restock: false });
        const o = ord(id);
        const ri = row(`SELECT quantity, returned_qty FROM public.order_items WHERE id = ${lit(it)}`);
        const unit = Number(one(`SELECT unit_price FROM public.order_items WHERE id = ${lit(it)}`));
        ok(c.status === 200 && ri?.returned_qty === 1 && ri?.quantity === 2, "Kısmi iade: 2 adetten yalnız 1'i iade geldi sayıldı", `${why(c)} → ${JSON.stringify(ri)}`);
        ok(Math.abs(Number(o.refunded_amount || 0) - Number(before.refunded_amount || 0) - unit) < 0.01 && o.payment_status === "partial_refund",
          "Kısmi iade: yalnız iade gelen ürünün tutarı cirodan düştü (ödeme 'kısmi iade')", `iade ${o.refunded_amount}, birim ${unit}, ödeme ${o.payment_status}`);
        ok(o.mp_claim_state === "done" && one(`SELECT received_at IS NOT NULL FROM public.mp_claim_items WHERE id = ${lit("REGRESYON-" + RUN)}`) === "t",
          "İade talebi 'işlendi' oldu (sıradaki adım: iade faturası / bekleyen iş kalmaz)", `durum ${o.mp_claim_state}`);
        const c2 = await flow(F.admin.token, { op: "mp_claim", orderId: id, restock: false });
        ok(c2.status === 400 && Number(ord(id).refunded_amount) === Number(o.refunded_amount), "Aynı iade ikinci kez işlenmiyor (ciro iki kez düşmez)", why(c2));
        const ds = await api("/api/admin/dashboard-summary", { method: "GET", token: F.admin.token });
        ok(ds.status === 200 && Number(ds.json?.sales?.month?.returnsByChannel?.trendyol || 0) >= unit && Number(ds.json?.sales?.month?.returns || 0) >= unit,
          "Satış özeti: 'İade olan satış' Trendyol iadesini kanal kırılımıyla gösteriyor", `${why(ds)} → ${JSON.stringify(ds.json?.sales?.month?.returnsByChannel || {})}`);

        // "Trendyol'da reddettim" (kullanıcı 2026-12-02: hatalı paket — Trendyol'da reddedildi, sitede "İadeyi onayla" kaldı)
        const r2 = await order([MAIN(1)]);
        const id2 = r2.json?.orderId;
        if (!id2) return add("fail", "Trendyol iade reddi testi için sipariş oluşturulamadı", why(r2));
        sql(`UPDATE public.orders SET channel = 'trendyol', payment_status = 'paid', status = 'delivered', shipment_status = 'delivered', mp_claim_state = 'arrived' WHERE id = ${lit(id2)}`);
        const it2 = one(`SELECT id FROM public.order_items WHERE order_id = ${lit(id2)} LIMIT 1`);
        const cid = lit("REGRESYON-RET-" + RUN);
        sql(`INSERT INTO public.mp_claim_items (id, claim_id, order_id, order_item_id, status, reason) VALUES (${cid}, 'REGRESYON', ${lit(id2)}, ${lit(it2)}, 'WaitingInAction', 'Bedeni büyük geldi')`);
        const rm = await flow(F.member.token, { op: "mp_claim_reject", orderId: id2 });
        ok(rm.status === 403, "Üye Trendyol iadesini reddedildi işaretleyemiyor", why(rm));
        const rj = await flow(F.admin.token, { op: "mp_claim_reject", orderId: id2 });
        ok(rj.status === 200 && rj.json?.rejected === 1 && !ord(id2).mp_claim_state && one(`SELECT rejected_at IS NOT NULL FROM public.mp_claim_items WHERE id = ${cid}`) === "t"
          && Number(ord(id2).refunded_amount || 0) === 0,
          "“Trendyol'da reddettim”: iade sitede kapandı (sıradaki adımdan / panodan düştü), ciro düşmedi", `${why(rj)} → durum ${ord(id2).mp_claim_state}`);
        const ap = await flow(F.admin.token, { op: "mp_claim", orderId: id2, restock: false });
        ok(ap.status === 400, "Reddedilmiş iade sitede onaylanamıyor", why(ap));
        sql(`UPDATE public.mp_claim_items SET status = 'Accepted' WHERE id = ${cid}`);
        const rj2 = await flow(F.admin.token, { op: "mp_claim_reject", orderId: id2 });
        ok(rj2.status === 400 && ord(id2).mp_claim_state === "accepted", "Trendyol sonradan onaylarsa iade yeniden “İade onaylandı — işle” olur", `${why(rj2)} → ${ord(id2).mp_claim_state}`);
        const nxs = (await import("node:fs")).readFileSync(new URL("../../src/lib/order-next-step.ts", import.meta.url), "utf8");
        ok(/key: "mp_claim_reject", label: "Trendyol'da reddettim"/.test(nxs), "İade depoya ulaştı adımında “Trendyol'da reddettim” düğmesi", "order-next-step eksik");
      });

      await part("CRM kampanyası: kitle, kişiye özel süreli kupon, hatırlatma listesi, rapor", async () => {
        const crm = (token, body) => api("/api/admin/crm/campaigns", { token, body });
        const m = await crm(F.member.token, { op: "audience", filters: {} });
        ok(m.status === 403, "Üye kampanya kitlesini göremiyor", why(m));
        const a = await crm(F.admin.token, { op: "audience", filters: { categories: [F.cat], purchase: "buyers" } });
        const me = (a.json?.rows || []).find((r) => r.user_id === F.member.id);
        ok(a.status === 200 && !!me && me.order_count >= 1 && !!me.last_order_at, "Kitle: kategoriden alışveriş yapan üye bulunuyor (son alışveriş + sipariş sayısı)", `${why(a)} → ${JSON.stringify(me || {}).slice(0, 160)}`);
        const none = await crm(F.admin.token, { op: "audience", filters: { categories: [F.cat], purchase: "non_buyers" } });
        ok(none.status === 200 && !(none.json?.rows || []).some((r) => r.user_id === F.member.id), "Kitle: 'hiç alışveriş yapmamış' süzgeci alışveriş yapanı getirmiyor", why(none));
        const c = await crm(F.admin.token, { op: "create", name: `REGRESYON-TEST ${RUN}`, userIds: [F.member.id], assignUnconsented: true,
          coupon: { type: "fixed", amount: 50, valid_days: 7, category_ids: [F.cat] }, email: null });
        const uc = row(`SELECT id, expires_at, campaign_id FROM public.user_coupons WHERE user_id = ${lit(F.member.id)} AND coupon_id = ${lit(c.json?.couponId || "00000000-0000-0000-0000-000000000000")}`);
        const daysLeft = uc?.expires_at ? (new Date(uc.expires_at).getTime() - Date.now()) / 86400000 : 0;
        ok(c.status === 200 && !!uc && daysLeft > 6.9 && daysLeft < 7.1 && uc.campaign_id === c.json?.campaignId, "Kupon kişiye tanımlandı; süre atandığı andan (7 gün)", `${why(c)} → ${JSON.stringify(uc || {})}`);
        const code = one(`SELECT code FROM public.coupons WHERE id = ${lit(c.json?.couponId || "00000000-0000-0000-0000-000000000000")}`);
        ok(/^YH-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code || ""), "Kampanya kupon kodu tahmin edilemez biçimde (YH-XXXX-XXXX)", `kod: ${code}`);
        const items = [{ product_id: F.prod, quantity: 1, price: 1000 }];
        const v = await api("/api/coupons/validate", { token: F.member.token, body: { codes: [code], cartTotal: 1000, items } });
        ok(v.status === 200 && eq(v.json?.discount_amount, 50), "Kampanya kuponu sepette geçerli", why(v));
        sql(`UPDATE public.user_coupons SET expires_at = now() + interval '2 days' WHERE id = ${lit(uc?.id)};
             UPDATE public.profiles SET marketing_consent = true WHERE id = ${lit(F.member.id)};`);
        ok(num(`SELECT count(*) FROM public.coupons_to_remind(3) WHERE uc_id = ${lit(uc?.id)}`) === 1, "Bitmesine 3 gün kalan kupon hatırlatma listesinde (izinli, kullanılmamış)", "listede yok");
        sql(`UPDATE public.user_coupons SET reminded_at = now(), expires_at = now() - interval '1 minute' WHERE id = ${lit(uc?.id)};
             UPDATE public.profiles SET marketing_consent = false WHERE id = ${lit(F.member.id)};`);
        const v2 = await api("/api/coupons/validate", { token: F.member.token, body: { codes: [code], cartTotal: 1000, items } });
        ok(v2.status === 400, "Kişiye özel süresi dolan kupon reddediliyor", why(v2));
        const rp = await crm(F.admin.token, { op: "report" });
        const mine = (rp.json?.campaigns || []).find((x) => x.id === c.json?.campaignId);
        ok(rp.status === 200 && mine?.assigned_count === 1, "Kampanya raporunda görünüyor (tanımlanan 1)", `${why(rp)} → ${JSON.stringify(mine || {}).slice(0, 160)}`);
      });

      await part("Kampanya bağlantısı: kuponu hesabına ekle (üye + misafir, süre eklendiği andan)", async () => {
        const slug = `rgt-${RUN}-claim`;
        const cid = insert("coupons", { code: `RGT${RUN.toUpperCase()}CLAIM`, name: "REGRESYON-TEST claim", type: "fixed", amount: 30, min_order_amount: 0,
          per_user_limit: 1, is_active: true, is_personal: false, auto_assign_on_signup: false, campaign_slug: slug, claim_valid_days: 10 });
        const claim = (body, token) => api("/api/coupons/campaign-claim", { token, body, headers: { "x-forwarded-for": F.ip } });
        const m1 = await claim({ slug }, F.member.token);
        const uc = row(`SELECT expires_at FROM public.user_coupons WHERE user_id = ${lit(F.member.id)} AND coupon_id = ${lit(cid)}`);
        const left = uc?.expires_at ? (new Date(uc.expires_at).getTime() - Date.now()) / 86400000 : 0;
        ok(m1.status === 200 && m1.json?.status === "added" && left > 9.9 && left < 10.1, "Üye kuponu tek tıkla hesabına ekliyor (10 gün, eklendiği andan)", `${why(m1)} → ${uc?.expires_at}`);
        const m2 = await claim({ slug }, F.member.token);
        ok(m2.status === 200 && m2.json?.status === "already", "İkinci eklemede süre uzamıyor ('zaten hesabında')", why(m2));
        const email = `rgt-claim-${RUN}@${DOMAIN}`;
        const bot = await claim({ slug, email });
        ok(bot.status === 429 && num(`SELECT count(*) FROM public.profiles WHERE email = ${lit(email)}`) === 0, "Formsuz (bot) istekle hesap açılmıyor", why(bot));
        const g = await claim({ slug, email, _t: 4000 });
        const gid = one(`SELECT id FROM public.profiles WHERE email = ${lit(email)}`);
        ok(g.status === 200 && g.json?.status === "email" && !!gid && num(`SELECT count(*) FROM public.user_coupons WHERE user_id = ${lit(gid || "00000000-0000-0000-0000-000000000000")} AND coupon_id = ${lit(cid)}`) === 1,
          "Misafir e-postasıyla: şifresiz hesap açıldı, kupon eklendi", `${why(g)} → profil ${gid}`);
        const none = await claim({ slug: `rgt-${RUN}-yok` }, F.member.token);
        ok(none.status === 404, "Olmayan / bitmiş kampanya reddediliyor", why(none));
      });

      await part("Yeni IP'den SSH girişi uyarısı: 'Evet, bendim' ile kapanır", async () => {
        const key = `ssh_new_ip:10.254.0.${Math.floor(Math.random() * 250)}:${Math.floor(Date.now() / 1000)}`;
        const m = await api("/api/admin/system-status", { token: F.member.token, body: { action: "ack", keys: [key] } });
        ok(m.status === 403, "Üye uyarıyı kapatamıyor", why(m));
        const bad = await api("/api/admin/system-status", { token: F.admin.token, body: { action: "ack", keys: ["db_disk"] } });
        ok(bad.status === 400, "Yalnız SSH giriş uyarısı kapatılabiliyor", why(bad));
        const a = await api("/api/admin/system-status", { token: F.admin.token, body: { action: "ack", keys: [key] } });
        ok(a.status === 200 && num(`SELECT count(*) FROM public.server_health_acks WHERE key = ${lit(key)} AND acked_by = ${lit(F.admin.id)}`) === 1,
          "'Evet, bendim' kaydedildi (kim onayladı)", why(a));
        sql(`DELETE FROM public.server_health_acks WHERE key = ${lit(key)}`);
      });

      await part("E-posta denemesi: yalnız yöneticiye, müşteri kaydına iz bırakmadan", async () => {
        const m = await api("/api/admin/email-test", { token: F.member.token, body: { list: true } });
        ok(m.status === 403, "Üye e-posta denemesi yapamıyor", why(m));
        const l = await api("/api/admin/email-test", { token: F.admin.token, body: { list: true } });
        ok(l.status === 200 && (l.json?.kinds || []).length >= 20 && l.json?.to === F.admin.email, "Deneme listesi geliyor, alıcı yöneticinin kendisi", `${why(l)} → ${(l.json?.kinds || []).length} tür, ${l.json?.to}`);
        // 2026-11-06: tüm e-postalar listede — mesaj yanıtı, satış ortaklığı hakedişi ve yöneticiye gidenler dahil
        const want = ["message_reply", "affiliate_credit", "admin_new_order", "admin_message", "admin_case", "admin_out_of_stock", "admin_system"];
        const miss = want.filter((k) => !(l.json?.kinds || []).some((x) => x.kind === k));
        ok(!miss.length, "E-posta denemesinde mesaj yanıtı, satış ortaklığı ve yönetici e-postaları da var", `eksik: ${miss.join(", ")}`);
        // Metin düzeltmeleri (2026-11-06): kupon e-postalarında "kod yazmana gerek yok" yok, çift ₺ engelli, iade kodu nazik,
        // denemede aktarılmış sipariş seçilse de teslim e-postasında "oldu mu?" kutusu
        {
          const rd = async (f) => (await import("node:fs")).readFileSync(new URL(`../../src/lib/${f}`, import.meta.url), "utf8");
          const cc = await rd("crm-campaign.ts"), nt = await rd("notifications.ts"), am = await rd("after-sale-mail.ts");
          ok(!/Kod yazmana gerek yok/.test(cc) && /tarihine kadar yapacağın alışverişlerde geçerli/.test(cc) && /noDup/.test(nt) && /kargoya uygun şekilde paketleyip/.test(am) && !/Talebimi görüntüle/.test(am) && /\$\{how\}<\/p>\s*<div[^>]*dashed/.test(am) && /order_delivered" && \(afterSaleHere\(order\) \|\| [^\n]*mailRedirectActive\(\)/.test(nt),
            "E-posta metinleri: kod satırı yok, çift ₺ yok, iade kodu metni nazik, denemede teslim kutusu görünür", "metin düzeltmelerinden biri geri gelmiş");
        }
        // Ödeme bekleyen havale (2026-11-12): sipariş e-postası "başarıyla oluşturuldu" demiyor; başlık + konu "ödemeni
        // bekliyoruz", selamlamadan sonra adımlar + ödeme kutusu (son ödeme zamanı + banka), banka bilgisi tek kez
        {
          let hv = null;
          try { hv = await import(new URL("../../src/lib/havale-email.ts", import.meta.url)); } catch { /* eski Node */ }
          if (hv) {
            const tpl = `<h2 style="x">Siparişiniz başarıyla oluşturuldu!</h2><p>Merhaba <strong>Ad</strong>,</p><p>Siparişinizi aldık ve en kısa sürede hazırlanmaya başlanacaktır.</p><div>Özet</div>`;
            const top = `<div id="ODEME">${hv.orderStepsHtml(["Sipariş oluşturuldu", "Ödeme bekleniyor", "Hazırlanıyor", "Kargoda"], 1)}Havale / EFT Banka Bilgileri</div>`;
            const r = hv.applyHavalePending("Siparişiniz Alındı! 🎉", tpl, top, "YH1");
            const b = r.bodyHtml, at = (s) => b.indexOf(s);
            const noHead = hv.applyHavalePending("", "<p>Merhaba</p>", top, "YH1").bodyHtml;
            ok(/ödemeni bekliyoruz/.test(r.subject) && !/🎉/.test(r.subject) && !/başarıyla|hazırlanmaya başlan/.test(b) && /<h2 style="x">Siparişin oluşturuldu — ödemeni bekliyoruz<\/h2>/.test(b)
              && at("Merhaba") < at('id="ODEME"') && at('id="ODEME"') < at("Özet") && b.split("ODEME").length === 2 && /●[\s\S]*Ödeme bekleniyor/.test(b)
              && noHead.startsWith("<h2") && noHead.includes('id="ODEME"'),
              "Havale sipariş e-postası: “ödemeni bekliyoruz” başlık + konu, “başarıyla / hazırlanacak” yok, ödeme kutusu selamlamadan sonra bir kez", b.slice(0, 300));
          }
          const nt = (await import("node:fs")).readFileSync(new URL("../../src/lib/notifications.ts", import.meta.url), "utf8");
          ok(/havalePending\s*=\s*trigger === "order_placed" && isBankTransfer && [^\n]*payment_status !== "paid"/.test(nt) && /bank_info_html: havalePending \? "" : bankInfoHtml/.test(nt)
            && /Son ödeme zamanı/.test(nt) && /BANK_TRANSFER_HOURS = 24/.test(nt),
            "Havale e-postası yalnız ödenmemiş havalede değişiyor; son ödeme zamanı (24 saat) yazıyor; banka bilgisi şablonda tekrarlanmıyor", "notifications.ts havale bloğu eksik");
          // Sözleşme satırı sade (2026-11-12): e-postada tek küçük satır bağlantı (yasal iletim), Siparişlerim › Detaylar'da da
          const acc = (await import("node:fs")).readFileSync(new URL("../../src/app/account/page.tsx", import.meta.url), "utf8");
          ok(/mesafeli-satis#on-bilgilendirme[^\n]*Ön Bilgilendirme Formu<\/a> ·/.test(nt) && !/Siparişinle birlikte kabul ettiğin/.test(nt)
            && /Sözleşmeler<\/p>/.test(acc) && /Onayladığınız an/.test(acc),
            "Sipariş e-postasında sözleşmeler tek satır bağlantı; Siparişlerim › Detaylar'da sözleşme bağlantıları + onay anı", "sözleşme satırı / Detaylar bağlantıları eksik");
        }
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "E-posta denemesi için sipariş oluşturulamadı", why(r));
        const label = `YH${one(`SELECT order_number FROM public.orders WHERE id = ${lit(id)}`)}`;
        const n0 = num(`SELECT count(*) FROM public.notification_log WHERE order_id = ${lit(id)}`);
        const t = await api("/api/admin/email-test", { token: F.admin.token, body: { kind: "order_paid", order: label } });
        ok(t.status === 200 && t.json?.order === label && num(`SELECT count(*) FROM public.notification_log WHERE order_id = ${lit(id)}`) === n0,
          "Deneme siparişin verisiyle hazırlanıyor ve müşterinin bildirim kaydına yazılmıyor", `${why(t)} → ${JSON.stringify(t.json || {}).slice(0, 160)}`);
        const bad = await api("/api/admin/email-test", { token: F.admin.token, body: { kind: "order_paid", order: "YH999999999" } });
        ok(bad.status === 404, "Olmayan sipariş numarası reddediliyor", why(bad));
      });

      await part("Hepsiburada iadesi elle: ciro düşer, stok isteğe bağlı", async () => {
        const id = insert("orders", { channel: "hepsiburada", external_order_number: `RGT${RUN}HB`, external_package_id: `RGT${RUN}HB`, user_id: F.member.id,
          status: "processing", payment_status: "paid", shipment_status: "delivered", invoice_status: "invoiced", total_amount: 250, shipping_address: "{}" });
        const s0 = stock();
        const r = await api("/api/admin/orders/marketplace-restock", { token: F.admin.token, body: { orderId: id, restock: false } });
        const o = ord(id);
        ok(r.status === 200 && o.payment_status === "refunded" && eq(o.refunded_amount, 250) && o.shipment_status === "returned" && stock() === s0,
          "İade geldi (stoğa eklemeden): ödeme 'iade edildi', tutar cirodan düştü, stok değişmedi", `${why(r)} → ${o.payment_status}/${o.refunded_amount}/${o.shipment_status}, stok ${s0}→${stock()}`);
        const m = await api("/api/admin/orders/marketplace-restock", { token: F.member.token, body: { orderId: id } });
        ok(m.status === 403, "Üye pazaryeri iadesi işaretleyemiyor", why(m));
      });

      await part("Ödeme alınmadan sevkiyat başlamıyor", async () => {
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "Sevkiyat testi için sipariş oluşturulamadı", why(r));
        const p = (body) => rest(`orders?id=eq.${id}`, { token: F.admin.token, method: "PATCH", body });
        for (const st of ["preparing", "shipped"]) {
          const x = await p({ shipment_status: st });
          ok(x.status >= 400 && ord(id).shipment_status === "waiting", `Ödemesi bekleyen sipariş “${st}” yapılamıyor`, `HTTP ${x.status} → ${ord(id).shipment_status}`);
        }
        const y = await p({ payment_status: "paid", status: "processing", shipment_status: "preparing" });
        ok(y.status < 300 && ord(id).shipment_status === "preparing", "Ödeme alındı + Hazırlanıyor birlikte yapılabiliyor", `HTTP ${y.status} → ${ord(id).shipment_status}`);
      });

      // MÜŞTERİ SİPARİŞ İPTALİ (2026-11-12): kargoya hazırlanmamış siparişi müşteri kendisi iptal eder (Hesabım / e-postadaki
      // imzalı bağlantı). Ödenmemiş → anında; kartla ödenmiş → anında + iyzico iadesi; havaleyle ödenmiş / etiketli → olmaz
      await part("Müşteri sipariş iptali (kargoya hazırlanmadan)", async () => {
        let rule = null;
        try { rule = await import(new URL("../../src/lib/customer-cancel-rule.ts", import.meta.url)); } catch { /* eski Node */ }
        if (rule) {
          const c = rule.customerCancelCheck, b = { channel: "site", status: "pending", payment_status: "pending", payment_method: "bank_transfer", shipment_status: "waiting", total_amount: 100 };
          const card = { ...b, payment_method: "iyzico" };
          ok(c(b).mode === "bank_ask" && c(card).mode === "instant" && c({ ...b, payment_status: "paid" }).mode === "bank_refund"
            && c({ ...card, payment_status: "paid", iyzico_payment_id: "1" }).mode === "card_refund"
            && !c({ ...b, kargonomi_tracking_code: "X" }).ok && !c({ ...b, shipment_status: "shipped" }).ok
            && !c({ ...b, channel: "trendyol" }).ok && !c({ ...b, import_source: "woo" }).ok && !c({ ...b, status: "cancelled" }).ok,
            "İptal kuralı: havale ödenmemiş → “ödedim / ödemedim” sorulur, havale ödenmiş → IBAN, kart → otomatik iade; etiketli / kargolanmış / pazaryeri / aktarılan / iptal olmaz");
        }
        const IBAN = "TR190006200000000006295000";
        const tokOf = (id) => `${id}.${createHmac("sha256", `order-cancel:${process.env.SUPABASE_SERVICE_ROLE_KEY || ""}`).update(id).digest("base64url").slice(0, 32)}`;
        const caseOf = (id) => row(`SELECT kind, status, iban, iban_name, iban_name_mismatch AS mm, closed_at IS NOT NULL AS closed FROM public.order_cases WHERE order_id = ${lit(id)} AND kind = 'cancel' ORDER BY created_at DESC LIMIT 1`);
        const s0 = stock();
        // 1) Havale, ödeme yapmadım → anında iptal (e-postadaki bağlantıyla)
        const r = await order([MAIN(1)]);
        const id = r.json?.orderId;
        if (!id) return add("fail", "İptal senaryosu için sipariş oluşturulamadı", why(r));
        const tok = tokOf(id);
        const gMine = await api(`/api/order-cancel?id=${id}`, { method: "GET", token: F.member.token });
        const gOther = await api(`/api/order-cancel?id=${id}`, { method: "GET", token: F.partner.token });
        const gBad = await api(`/api/order-cancel?r=${id}.xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`, { method: "GET" });
        ok(gMine.json?.canCancel === true && gMine.json?.mode === "bank_ask" && gOther.status === 404 && gBad.status === 400,
          "İptal sayfası: kendi siparişi açılıyor (havale → ödedin mi sorusu), başkasının siparişi ve bozuk bağlantı açılmıyor", `${why(gMine)} ${gMine.json?.mode} / başkası ${gOther.status} / bozuk ${gBad.status}`);
        const noConfirm = await api("/api/order-cancel", { body: { r: tok } });
        const p = await api("/api/order-cancel", { body: { r: tok, confirm: true, reason: "Fikrimi değiştirdim", paidClaim: false } });
        const o = ord(id);
        const ev = num(`SELECT count(*) FROM public.order_events WHERE order_id = ${lit(id)} AND note LIKE '%Müşteri siparişi kendisi iptal etti (e-postadaki bağlantı) — neden: Fikrimi değiştirdim%'`);
        ok(noConfirm.status === 400 && p.status === 200 && p.json?.outcome === "cancelled" && o.status === "cancelled" && o.cancel_reason === "customer" && stock() === s0 && ev === 1 && !caseOf(id),
          "“Ödeme yapmadım” → anında iptal: stok geri, neden “Müşteri istedi”, seçilen neden notlarda, iade işi yok",
          `${why(p)} · ${p.json?.outcome} · durum ${o?.status}, stok ${s0}→${stock()}, not ${ev}`);
        const again = await api("/api/order-cancel", { body: { r: tok, confirm: true } });
        ok(again.status === 400, "İptal edilmiş sipariş ikinci kez iptal edilemiyor", why(again));

        // 2) Havale, "ödeme yaptım" (onaylanmamış) + IBAN → iptal + "havale geldiyse iade et" işi; yönetici kapatır
        const r3 = await order([MAIN(1)]);
        const id3 = r3.json?.orderId;
        if (id3) {
          const noIban = await api("/api/order-cancel", { token: F.member.token, body: { id: id3, confirm: true, paidClaim: true } });
          const p3 = await api("/api/order-cancel", { token: F.member.token, body: { id: id3, confirm: true, paidClaim: true, iban: IBAN, ibanName: "Deneme Kişi" } });
          const c3 = caseOf(id3);
          const mem = await api("/api/admin/orders/case", { token: F.member.token, body: { orderId: id3, op: "cancel_transfer", result: "none" } });
          const adm = await api("/api/admin/orders/case", { token: F.admin.token, body: { orderId: id3, op: "cancel_transfer", result: "none" } });
          ok(noIban.status === 400 && ord(id3).status === "cancelled" && p3.json?.outcome === "transfer_check" && c3?.status === "check_transfer" && c3?.iban === IBAN && c3?.iban_name === "Deneme Kişi"
            && /IBAN/.test(ord(id3).cancel_customer_note || "") && mem.status === 403 && adm.status === 200 && caseOf(id3)?.closed === true && stock() === s0
            && c3?.mm === true && p3.json?.ibanMismatch === true,
            "“Ödeme yaptım” (havale onaylanmamış) → IBAN zorunlu; iptal + stok geri + “havale geldiyse iade et” işi (IBAN + ad), yönetici “havale gelmemiş” deyince kapanıyor; IBAN sahibi siparişteki adla uyuşmayınca işaretli",
            `IBAN'sız ${noIban.status} · ${p3.json?.outcome} · iş ${JSON.stringify(c3)} · üye ${mem.status} / yönetici ${adm.status}`);
        }

        // 3) Havale ödenmiş → IBAN → iptal (ödeme "Ödendi" kalır) + "Ücret iadesi yap" işi; tam iade girilince iş kapanıyor
        const r2 = await order([MAIN(1)]);
        const id2 = r2.json?.orderId;
        if (id2) {
          sql(`UPDATE public.orders SET payment_status = 'paid', status = 'processing' WHERE id = ${lit(id2)}`);
          const g2 = await api(`/api/order-cancel?id=${id2}`, { method: "GET", token: F.member.token });
          const p2 = await api("/api/order-cancel", { token: F.member.token, body: { id: id2, confirm: true, iban: IBAN, ibanName: "REGRESYON üye" } });
          const o2 = ord(id2), c2 = caseOf(id2);
          ok(g2.json?.mode === "bank_refund" && p2.json?.outcome === "bank_refund_pending" && o2.status === "cancelled" && o2.payment_status === "paid" && o2.shipment_status === "cancelled"
            && c2?.status === "refund_pending" && c2?.iban === IBAN && c2?.mm === false && stock() === s0,
            "Havaleyle ödenmiş sipariş → IBAN ile iptal: stok geri, kargo İptal (etiket alınamaz), ödeme “Ödendi” kalır + “Ücret iadesi yap” işi",
            `${g2.json?.mode} · ${why(p2)} ${p2.json?.outcome} · ${o2?.status}/${o2?.payment_status}/${o2?.shipment_status} · iş ${JSON.stringify(c2)}`);
          const rf = await api("/api/admin/orders/action", { token: F.admin.token, body: { action: "refund", orderId: id2, amount: Number(o2.total_amount), method: "bank_transfer", confirmed: true } });
          ok(rf.status === 200 && ord(id2).payment_status === "refunded" && caseOf(id2)?.closed === true,
            "Yönetici ücret iadesini girince müşteri iptalinin iade işi kapanıyor", `${why(rf)} · ödeme ${ord(id2).payment_status}, iş ${JSON.stringify(caseOf(id2))}`);
        }

        // 4) Kargo etiketi alınmış sipariş iptal edilemez
        const r4 = await order([MAIN(1)]);
        const id4 = r4.json?.orderId;
        if (id4) {
          sql(`UPDATE public.orders SET kargonomi_tracking_code = 'RGT-ETIKET' WHERE id = ${lit(id4)}`);
          const g4 = await api(`/api/order-cancel?id=${id4}`, { method: "GET", token: F.member.token });
          const p4 = await api("/api/order-cancel", { token: F.member.token, body: { id: id4, confirm: true } });
          ok(g4.json?.canCancel === false && p4.status === 400 && ord(id4).status !== "cancelled",
            "Kargo etiketi alınmış sipariş müşteri tarafından iptal edilemiyor (neden yazıyor)", `${g4.json?.why} / ${why(p4)}`);
          sql(`UPDATE public.orders SET kargonomi_tracking_code = NULL WHERE id = ${lit(id4)}`);
        }
        // Sıradaki adım: iptal + iade işi panelde görünüyor
        let nx = null;
        try { nx = await import(new URL("../../src/lib/order-next-step.ts", import.meta.url)); } catch { /* eski Node */ }
        if (nx) {
          const base = { channel: "site", status: "cancelled", total_amount: 100, refunded_amount: 0, shipment_status: "cancelled" };
          const a = nx.orderNextStep({ ...base, payment_status: "failed", open_case: { kind: "cancel", status: "check_transfer", iban: IBAN, iban_name: "X" } });
          const b2 = nx.orderNextStep({ ...base, payment_status: "paid", open_case: { kind: "cancel", status: "refund_pending", iban: IBAN, iban_name: "X" } });
          ok(a.needsAction && a.actions.some((x) => x.key === "cancel_transfer_refunded") && a.hint.includes(IBAN)
            && b2.needsAction && b2.actions.some((x) => x.key === "refund") && b2.hint.includes(IBAN),
            "Panel: müşteri iptalinin iade işi bekleyen işlerde (IBAN ipucunda): havale kontrolü / ücret iadesi yap");
        }
        // Hesabım düğmesi + e-postadaki bağlantı (yalnız iptal edilebilir siparişte)
        const fs = await import("node:fs");
        const acc = fs.readFileSync(new URL("../../src/app/account/page.tsx", import.meta.url), "utf8");
        const nt = fs.readFileSync(new URL("../../src/lib/notifications.ts", import.meta.url), "utf8");
        const cc = fs.readFileSync(new URL("../../src/lib/customer-cancel.ts", import.meta.url), "utf8");
        ok(/customerCancelCheck\(order\)\.ok[\s\S]{0,200}\/siparis-iptal\?siparis=/.test(acc) && /order_placed", "order_paid"\]\.includes\(trigger\) && customerCancelCheck\(order\)\.ok/.test(nt) && /cancelUrl\(order\.id\)/.test(nt)
          && /cardRefund\(order, remaining/.test(cc) && /card_refund_pending/.test(cc),
          "Siparişlerim'de “Siparişi iptal et” + e-postada iptal bağlantısı; kartta iyzico / Garanti iadesi otomatik, olmazsa iptal + iade işi", "düğme / bağlantı / kart iadesi eksik");
      });

      await part("Sipariş silme ve süresi dolan sipariş", async () => {
        if (O.del) {
          const s0 = stock();
          const d = await api("/api/admin/orders/delete", { token: F.admin.token, body: { orderId: O.del } });
          ok(d.status === 200 && !ord(O.del), "Yönetici test siparişini silebiliyor", why(d));
          ok(stock() === s0 + 1, "Silmede stok geri eklendi", `stok ${s0} → ${stock()}`);
          const used = num(`SELECT used_count FROM public.coupons WHERE code = ${lit(F.cF100)}`);
          ok(used === 0, "Silmede kupon kullanım sayısı düzeldi", `used_count ${used} (0 olmalı)`);
        } else add("fail", "Silinecek sipariş yok", "kupon bölümünde oluşturulamadı");

        if (O.expire) {
          const s0 = stock();
          sql(`UPDATE public.orders SET created_at = now() - interval '25 hours' WHERE id = ${lit(O.expire)}`);
          sql("SELECT public.expire_unpaid_orders()");
          const o = ord(O.expire);
          ok(o.status === "cancelled" && o.payment_status === "failed", "24 saatte ödenmeyen havale siparişi iptal oluyor", `${o.status}/${o.payment_status}`);
          ok(stock() === s0 + 1, "Süresi dolan siparişin stoğu geri eklendi", `stok ${s0} → ${stock()}`);
          ok(o.invoice_status === "not_required", "İptal olan siparişte fatura 'Gerekmiyor' (süre dolumuyla iptalde de)", `fatura: ${o.invoice_status}`);
          // "Yarıda mı kaldı?" hatırlatması iptal anında gitmez, sonraki sabaha zamanlanır
          const due = one(`SELECT extract(epoch FROM recovery_due_at - now()) / 3600 FROM public.orders WHERE id = ${lit(O.expire)}`);
          ok(due != null && Number(due) >= 8 && Number(due) <= 32, "Yarım kalan sipariş hatırlatması sonraki sabah 10:00'a zamanlandı", `kalan saat: ${due ?? "zamanlanmadı"}`);
        } else add("fail", "Süre dolumu denenemedi", "kupon bölümünde sipariş oluşturulamadı");
      });
    } finally {
      await part("Test verisi temizliği", async () => {
        await sleep(3000); // sipariş sonrası arka plan bildirimleri bitsin
        cleanup();
        const left = num(`SELECT (SELECT count(*) FROM auth.users WHERE email ILIKE '%@${DOMAIN}')
          + (SELECT count(*) FROM public.products WHERE title LIKE 'REGRESYON-TEST%')
          + (SELECT count(*) FROM public.coupons WHERE code LIKE 'RGT%')
          + (SELECT count(*) FROM public.affiliate_profiles WHERE code LIKE 'RGT%')
          + (SELECT count(*) FROM public.partner_opportunities WHERE title LIKE 'REGRESYON-TEST%')
          + (SELECT count(*) FROM public.shipping_methods WHERE name LIKE 'REGRESYON-TEST%')
          + (SELECT count(*) FROM public.categories WHERE slug = 'regresyon-test')`);
        ok(left === 0, "Test verisi silindi", `${left} kayıt kaldı — bir sonraki çalıştırma yeniden dener`);
      });
    }
  },
};
