// GARANTİ BBVA SANAL POS (kullanıcı 2026-12-16: "garanti için entegrasyon yazmanı isteyeceğim … hemen başla").
// Ortak ödeme sayfası (3D_OOS_PAY): kart bilgisi bankanın sayfasında; dönüş /api/checkout/garanti/callback; iade / iptal /
// sipariş sorgusu sunucudan (VPServlet). src/lib/garanti.ts
// İmza örnekleri Garanti'nin HERKESE AÇIK test ortamından (2026-12-16; dev.garantibbva.com.tr'de yayınlanan test üye
// işyeri bilgileri — gerçek hesap / kişi verisi yok): bankanın kabul ettiği form imzası + bankadan dönen gerçek cevap.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const TEST_ENV = { GARANTI_MODE: "TEST", GARANTI_MERCHANT_ID: "7000679", GARANTI_TERMINAL_ID: "30691297", GARANTI_STORE_KEY: "12345678", GARANTI_PROVOOS_PASSWORD: "123qweASD/", GARANTI_PROVAUT_PASSWORD: "123qweASD/", GARANTI_PROVRFN_PASSWORD: "123qweASD/" };
// Bankanın kabul ettiği istek (gt3dengine ortak ödeme sayfasını açtı)
const ACCEPTED = { orderId: "YHT1797431101316", ok: "http://localhost:3099/ok", fail: "http://localhost:3099/fail",
  secure3dhash: "FE4A2212355C1E96D14821A972B7906CBF0CC6CF04054B92AB8D82A1C6EA822E490DA3076F54A3CB0458F9042B35D0C1CF0A632D6F6FAEEAE1349536341681DB" };
// Bankadan dönen gerçek cevap (reddedilen test ödemesi)
const RETURNED = { clientid: "30691297", oid: "YHT1797431315329", authcode: "", procreturncode: "96", response: "Declined", rnd: "bHnj3ojxNcntuQG5oy17",
  hash: "G3ZcetHkWi2w8DCAUQ7ZxKv39Ug=", hashparams: "clientid:oid:authcode:procreturncode:response:rnd:", hashparamsval: "30691297YHT179743131532996DeclinedbHnj3ojxNcntuQG5oy17" };

export default {
  name: "Garanti sanal POS: ortak ödeme sayfası, dönüş doğrulama, iade",
  async run(t) {
    await t.part("İmza ve karar kuralları (gerçek test ortamı örnekleri)", async () => {
      let g;
      try { g = await import(new URL("../../src/lib/garanti.ts", import.meta.url).href); }
      catch (e) { t.add("warn", "garanti.ts denenemedi — Node TS yükleyemedi", String(e?.message || e).slice(0, 160)); return; }
      const c = g.garantiConfig(TEST_ENV);
      t.add(c && c.formUrl.includes("sanalposprovtest") && c.apiUrl.endsWith("/VPServlet") ? "ok" : "fail", "Yapılandırma: TEST ortamı adresleri");
      t.add(g.garantiConfig({ ...TEST_ENV, GARANTI_STORE_KEY: "" }) === null ? "ok" : "fail", "Mağaza anahtarı yoksa kart başlatılmaz (yapılandırma yok sayılır)");
      t.add(g.garantiConfig({ ...TEST_ENV, GARANTI_MODE: "PROD" }).formUrl === "https://sanalposprov.garanti.com.tr/servlet/gt3dengine" ? "ok" : "fail", "CANLI ortam adresi");

      const f = g.buildOosForm(c, { orderId: ACCEPTED.orderId, amount: 1, email: "x@example.com", ip: "127.0.0.1", successUrl: ACCEPTED.ok, errorUrl: ACCEPTED.fail });
      t.add(f.fields.secure3dhash === ACCEPTED.secure3dhash ? "ok" : "fail", "Form imzası bankanın kabul ettiğiyle birebir aynı (SHA512, PROVOOS)", f.fields.secure3dhash.slice(0, 16));
      t.add(f.fields.txnamount === "100" && f.fields.secure3dsecuritylevel === "3D_OOS_PAY" && !("cardnumber" in f.fields) ? "ok" : "fail", "Tutar kuruş; 3D ortak ödeme sayfası; formda kart alanı yok");

      t.add(g.verifyReturnHash(RETURNED, c.storeKey) ? "ok" : "fail", "Bankadan dönen gerçek cevabın imzası doğrulanıyor");
      t.add(!g.verifyReturnHash({ ...RETURNED, procreturncode: "00", response: "Approved" }, c.storeKey) ? "ok" : "fail", "Değiştirilmiş dönüş (red → onay) reddediliyor");
      t.add(!g.verifyReturnHash(RETURNED, "baska-anahtar") ? "ok" : "fail", "Yanlış mağaza anahtarıyla imza tutmuyor");
      t.add(!g.verifyReturnHash({ ...RETURNED, hashparams: "clientid:authcode:procreturncode:response:rnd:", hashparamsval: undefined }, c.storeKey) ? "ok" : "fail", "Sipariş no imzada değilse dönüş kabul edilmez");

      const ap = (o) => g.returnApproved({ mdstatus: "1", procreturncode: "00", response: "Approved", ...o });
      t.add(ap({}) && !ap({ mdstatus: "0" }) && !ap({ mdstatus: "" }) && !ap({ procreturncode: "05" }) && !ap({ response: "Declined" }) ? "ok" : "fail",
        "Onay = 3D doğrulama (1–4) + banka kodu 00 + Approved");
      const id = g.garantiOrderId(27273, "1b2c3d4e-0000");
      t.add(/^YH27273T[A-Z0-9]+$/.test(id) && id.length <= 36 ? "ok" : "fail", "Garanti sipariş no: YH + sipariş no + tekil ek (harf / rakam, ≤ 36)", id);
      t.add(g.toKurus(1234.5) === "123450" && g.toKurus(0.1 + 0.2) === "30" ? "ok" : "fail", "Kuruş çevirisi yuvarlama hatasız");
    });

    await t.part("Akış (dönüş, başlatma, iade, ayar)", async () => {
      const cb = rd("src/app/api/checkout/garanti/callback/route.ts");
      t.add(/verifyReturnHash\(p, c\.storeKey\)/.test(cb) && /garantiInquiry\(c, oid/.test(cb) && /if \(hashOk && fieldsOk\)/.test(cb) && /\} else if \(captured\) \{/.test(cb) ? "ok" : "fail",
        "Dönüş: imza + alanlar onaylıysa ödendi; değilse banka sorgusu “çekildi” diyorsa yine ödendi");
      t.add(/!hashOk && !inq\.reachable/.test(cb) && /payment_unmatched/.test(cb) ? "ok" : "fail", "Doğrulanamayan dönüş siparişi iptal etmez, yöneticiye uyarı düşer");
      // Kullanıcı 2026-12-16 (YH39926): Garanti isteği ödeme sayfasından önce reddetti → sorgu "92 İşlem bulunamadı" — bu kesin
      // "ödeme yok" cevabı; "sorgu yapılamadı" sayılıp müşteriye "teknik sorun" + yöneticiye "ödeme alındı ama…" gidiyordu
      t.add(/r\.code === "92" && \/bulunamad\/i\.test\(r\.message\)/.test(rd("src/lib/garanti.ts")) && /status: "NOT_FOUND"/.test(rd("src/lib/garanti.ts")) && /inq\.status === "NOT_FOUND"/.test(cb) ? "ok" : "fail",
        "Bankada işlem yoksa (92 İşlem bulunamadı) dönüş “başarısız” işlenir, “teknik sorun” değil");
      t.add(/eq\("garanti_order_id", oid\)/.test(cb) && /order\.payment_status === "paid"\) return go\(successUrl/.test(cb) ? "ok" : "fail", "Sipariş Garanti no ile bulunur; ikinci dönüş yan etkisiz");
      t.add(!/cardnumber|MaskedPan/.test(cb.replace(/\/\/.*$/gm, "")) ? "ok" : "fail", "Dönüş kaydına kart numarası (maskeli dahil) yazılmıyor");

      const ini = rd("src/app/api/checkout/iyzico/initialize/route.ts");
      t.add(/card_provider/.test(ini) && /payment_method: fullyCredited \? "store_credit" : provider/.test(ini) && /garantiForm: form/.test(ini) && /in\("payment_method", \["iyzico", "garanti"\]\)/.test(ini) ? "ok" : "fail",
        "Başlatma: sağlayıcı ayardan; Garanti'de banka formu döner; yarım denemeler iki sağlayıcıda da kapanır");
      const co = rd("src/app/checkout/page.tsx");
      t.add(/data\.garantiForm\?\.action/.test(co) && /f\.submit\(\)/.test(co) && /G51:/.test(co) ? "ok" : "fail", "Ödeme sayfası bankaya yönlendirir; Garanti red kodları sabit metne çevrilir");

      const mig = rd("supabase/migrations/20261229000001_garanti_pos.sql");
      t.add(/payment_method IN \('iyzico', 'garanti'\) AND created_at < now\(\) - interval '30 minutes'/.test(mig) ? "ok" : "fail", "Ödenmeyen Garanti denemesi 30 dk sonra otomatik iptal (stok geri)");
      t.add(/GRANT SELECT \(card_provider\) ON public\.settings TO anon, authenticated/.test(mig) && /orders_garanti_order_id_key/.test(mig) ? "ok" : "fail", "Sağlayıcı kolonu ödeme sayfasına açık; Garanti sipariş no tekil");

      const cr = rd("src/lib/card-refund.ts"), act = rd("src/app/api/admin/orders/action/route.ts"), cc = rd("src/lib/customer-cancel.ts");
      t.add(/payment_method === "garanti" && o\.garanti_order_id\) return "garanti"/.test(cr) && /garantiRefund\(/.test(cr) && /cardRefund\(order, amount/.test(act) && /cardRefund\(order, remaining/.test(cc) ? "ok" : "fail",
        "İade: yönetici ve müşteri iptali kartın ödendiği sağlayıcıdan otomatik (Garanti dahil)");
      const gl = rd("src/lib/garanti.ts");
      t.add(/if \(o\.fullAndFirst\)[\s\S]{0,200}type: "void"/.test(gl) && /type: "refund", user: "PROVRFN"/.test(gl) ? "ok" : "fail", "Garanti: tam + ilk iadede önce iptal (aynı gün), olmazsa iade (PROVRFN)");
      const ad = rd("src/app/admin/orders/page.tsx");
      t.add(/garantiOk && <option value="garanti">/.test(ad) && /garanti_manual/.test(ad) ? "ok" : "fail", "Panel: “Garanti'den şimdi otomatik iade et” / “Garanti panelinden yaptım”");
      const st = rd("src/app/admin/settings/page.tsx");
      t.add(/set\(\{ card_provider: e\.target\.value \}\)/.test(st) && /garantiConfig\(\)/.test(rd("src/app/api/admin/settings/route.ts")) ? "ok" : "fail", "Ayarlar: kart sağlayıcısı seçimi (iyzico / Garanti) + Garanti tanımlı mı");
    });
  },
};
