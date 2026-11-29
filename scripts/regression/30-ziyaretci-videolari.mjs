// ZİYARETÇİ VİDEOLARI (kullanıcı 2026-11-29 — canlıya geçişin ilk saatinde gerçek bir müşterinin telefon kaydı):
// şifre kutusu dolu sanılıyordu · eski site üyesinin şifresi yok · klavye açıkken alt menü formu kapatıyordu ·
// ürün sayfası stokta olmayan numarayla açılıyordu · başarısız kart denemesi sipariş gibi görünüyordu · "Detaylar"
// ekran dışında açılıyordu · sepette yetişkine bebek ürünü önerisi · taşan düğme yazıları.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Ziyaretçi videoları: giriş, alt menü, ürün, siparişlerim, sepet önerisi",
  async run(t) {
    await t.part("Kural: başarısız kart denemesi + sepet önerisi", async () => {
      let v = null, c = null;
      try { v = await import(new URL("../../src/lib/order-visibility.ts", import.meta.url)); c = await import(new URL("../../src/lib/cart-suggest.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!v || !c) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const ok1 = v.isFailedCardAttempt({ payment_method: "iyzico", payment_status: "failed" })
        && !v.isFailedCardAttempt({ payment_method: "iyzico", payment_status: "refunded" })
        && !v.isFailedCardAttempt({ payment_method: "iyzico", payment_status: "paid" })
        && !v.isFailedCardAttempt({ payment_method: "iyzico", payment_status: "pending" })
        && !v.isFailedCardAttempt({ payment_method: "havale", payment_status: "failed" });
      t.add(ok1 ? "ok" : "fail", "Siparişlerim: yalnız ödemesi alınamamış kart denemesi gizlenir (iade edilen / havale görünür)");
      const cand = [
        { id: "a", categories: { segment: "yetiskin" } }, { id: "b", categories: { segment: "ilkadim" } },
        { id: "c", categories: [{ segment: "yetiskin" }] }, { id: "d", categories: null }, { id: "e", categories: { segment: "yetiskin" } },
      ];
      const r1 = c.pickSuggestions(cand, [{ id: "a", categories: { segment: "yetiskin" } }], ["a"], 4).map((x) => x.id).join("");
      const r2 = c.pickSuggestions(cand, [{ id: "z", categories: null }], ["z"], 2).map((x) => x.id).join("");
      t.add(r1 === "ce" && r2 === "ab" ? "ok" : "fail", "Sepet önerisi: sepetteki mağazadan (yetişkin sepetine bebek ürünü yok), sepetteki ürün hariç", JSON.stringify({ r1, r2 }));
    });

    await t.part("Ekranlar", async () => {
      const lg = rd("src/app/login/page.tsx");
      t.add(!/placeholder="•+"/.test(lg) && /placeholder="Şifren"/.test(lg) && /data-login-old-member/.test(lg) && /setWrongPass\(true\)/.test(lg)
        && /onClick=\{resetFromHint\}/.test(lg) && /"BAĞLANTIYI GÖNDER"/.test(lg) && !/SIFIRLAMA BAĞLANTISI GÖNDER/.test(lg) && /whitespace-normal/.test(lg) ? "ok" : "fail",
        "Giriş: şifre kutusu “Şifren” (nokta değil); şifre hatalıysa eski üyeye tek tıkla şifre bağlantısı; düğme yazısı sığar");
      const sb = rd("src/app/sifre-belirle/page.tsx"), ac = rd("src/app/account/page.tsx");
      t.add(!/placeholder="•+"/.test(sb) && !/placeholder="•+"/.test(ac) ? "ok" : "fail", "Şifre belirle / Hesabım: şifre kutularında dolu görünen nokta yok");
      const tb = rd("src/components/MobileTabBar.tsx"), css = rd("src/app/globals.css");
      t.add(/document\.body\.dataset\.typing = "1"/.test(tb) && /body\[data-typing\] \.yh-tabbar \{ display: none; \}/.test(css) ? "ok" : "fail",
        "Telefon: yazı kutusu odaktayken alt menü gizli (klavyenin üstüne binip formu kapatmaz)");
      const pp = rd("src/app/products/[slug]/ProductPageClient.tsx");
      t.add(/\|\| activeVariants\.find\(\(v\) => \(v\.stock \?\? 0\) > 0\)\s*\n\s*\|\| \(activeVariants\.length > 0 \? activeVariants\[0\] : null\)/.test(pp) ? "ok" : "fail",
        "Ürün sayfası stokta olan ilk numarayla açılır (yoksa ilk numara; ?variant / ?beden önce)");
      const dIdx = ac.indexOf("{expandedOrder === order.id && (() => {"), iIdx = ac.indexOf("{order.order_items?.map((item: any, idx: number) => (");
      t.add(/isFailedCardAttempt\(o\)/.test(ac) && dIdx > 0 && iIdx > dIdx && /data-aff-apply/.test(ac) ? "ok" : "fail",
        "Hesabım: başarısız kart denemesi listede yok; Detaylar ürünlerin üstünde açılır; satış ortaklığı düğmesi sığar");
      const sp = rd("src/app/sepet/page.tsx");
      t.add(/pickSuggestions\(/.test(sp) && /categories\(segment\)/.test(sp) ? "ok" : "fail", "Sepet önerisi aynı mağazadan");
    });
    // "Hediyeli" rozeti (kullanıcı 2026-11-29: kartta "Hediyeli" var, ürün sayfasında hediye yok — "olta gibi"):
    // rozet ve ürün sayfası hediye kutusu aynı kural — hediye görünür (aktif) + stokta + kural süresi geçmemiş
    await t.part("Hediyeli rozeti = ürün sayfası hediye kutusu", async () => {
      let g = null;
      try { g = await import(new URL("../../src/lib/gift-stock.ts", import.meta.url)); } catch { /* eski Node */ }
      if (g) {
        const cats = g.giftBadgeCategories([
          { trigger_category_id: "ayk", gift_product: null },                                   // hediye pasif → görünmez
          { trigger_category_id: "bot", gift_product: { has_variants: false, stock: 0 } },      // stok yok
          { trigger_category_id: "bab", gift_product: { has_variants: true, product_variants: [{ stock: 0 }, { stock: 2 }] } },
        ]);
        const ok = !cats.has("ayk") && !cats.has("bot") && cats.has("bab") && g.giftInStockCount({ has_variants: false, stock: 3 }) === 1;
        t.add(ok ? "ok" : "fail", "Hediye pasif / stoksuzsa kartta “Hediyeli” rozeti yok", JSON.stringify([...cats]));
      } else t.add("warn", "Kural denenemedi", "Node TS yükleyemedi");
      const sf = rd("src/components/SizeFilterGrid.tsx"), gp = rd("src/components/products/GiftPromo.tsx");
      const exp = /valid_until\.is\.null,valid_until\.gte\./;
      t.add(/giftBadgeCategories\(/.test(sf) && /gift_product:products!gift_product_id/.test(sf) && exp.test(sf) && /giftInStockCount\(g\)/.test(gp) && exp.test(gp) ? "ok" : "fail",
        "Kart rozeti ve ürün sayfası hediye kutusu aynı kural (görünür + stokta + süresi geçmemiş)");
    });
    // Footer sosyal medya (kullanıcı 2026-11-29): "f / ig / x" yazılı, bağlantısız kutular yerine simge + gerçek hesap; X yok
    await t.part("Footer sosyal medya", async () => {
      const ft = rd("src/components/Footer.tsx"), so = rd("src/config/social.ts"), sd = rd("src/components/GlobalStructuredData.tsx");
      t.add(/instagram\.com\/yerihisset"/.test(so) && /facebook\.com\/YeriHisset\.com"/.test(so) && !/twitter|x\.com/.test(so)
        && /SOCIAL_LINKS\.map/.test(ft) && /data-footer-social/.test(ft) && !/italic">(f|ig|x)<\/div>/.test(ft)
        && /sameAs: SOCIAL_LINKS\.map/.test(sd) ? "ok" : "fail", "Footer: Instagram + Facebook simgeleri hesaplara gider (yazı / X yok); Google kurum bilgisinde aynı hesaplar");
    });
    // E-posta onayı (kullanıcı 2026-11-29): "türü onayla" aynı kişiye bekleyen 3 doğrulama e-postasının üçünü de gönderdi
    await t.part("E-posta onayı: kişi başına en yeni", async () => {
      let e = null;
      try { e = await import(new URL("../../src/lib/email-approval-pick.ts", import.meta.url)); } catch { /* eski Node */ }
      if (e) {
        const rows = [
          { id: "1", created_at: "2026-11-29T18:24:00Z", payload: { to: "A@x.com" } },
          { id: "2", created_at: "2026-11-29T18:25:00Z", payload: { to: "a@x.com" } },
          { id: "3", created_at: "2026-11-29T18:26:00Z", payload: { to: "a@x.com" } },
          { id: "4", created_at: "2026-11-29T18:20:00Z", payload: { to: "b@x.com" } },
        ];
        const r = e.pickLatestPerRecipient(rows);
        const ok = r.send.map((x) => x.id).join("") === "34" && r.skip.map((x) => x.id).join("") === "12";
        t.add(ok ? "ok" : "fail", "Aynı kişiye aynı türden birden çok bekleyen e-posta: yalnız en yenisi gider", JSON.stringify(r.send.map((x) => x.id)));
      } else t.add("warn", "Kural denenemedi", "Node TS yükleyemedi");
      t.add(/pickLatestPerRecipient\(all\)/.test(rd("src/lib/email-approval.ts")) && /for \(const r of skip\) await discard\(/.test(rd("src/lib/email-approval.ts")) ? "ok" : "fail",
        "“Gönder ve türü onayla” bu kuralı kullanır (eskiler “gönderilmedi”)");
    });
    // Bülten formu sahte kayıt (kullanıcı 2026-11-29: gmx.de adresi — 2007 Firefox kimliğiyle /iletisim'i açıp 4 sn'de kayıt):
    // görünmez doğrulama (bulmaca, e-postaya bağlı) + düğmeye gerçekten basılmış + eski / sahte tarayıcı değil
    await t.part("Bülten: görünmez doğrulama", async () => {
      let c = null, u = null;
      try { c = await import(new URL("../../src/lib/pow-core.ts", import.meta.url)); u = await import(new URL("../../src/lib/bot-ua.ts", import.meta.url)); } catch { /* eski Node */ }
      if (c && u) {
        const { createHash } = await import("node:crypto");
        const salt = "a".repeat(24);
        let nonce = 0;
        while (c.leadingZeroBits(new Uint8Array(createHash("sha256").update(c.powInput(salt, "X@y.com", String(nonce))).digest())) < c.POW_BITS) nonce++;
        const same = c.leadingZeroBits(new Uint8Array(createHash("sha256").update(c.powInput(salt, "x@y.com", String(nonce))).digest())) >= c.POW_BITS;
        const z = c.leadingZeroBits(new Uint8Array([0, 0x0f, 0xff])) === 12 && c.leadingZeroBits(new Uint8Array([0x80])) === 0;
        t.add(same && z && c.POW_BITS >= 12 ? "ok" : "fail", "Bulmaca: e-postaya bağlı (büyük/küçük harf aynı), zorluk ≥ 12 bit", `nonce ${nonce}`);
        const fake = u.looksFakeBrowser("Mozilla/5.0 (X11; U; Linux i686; en-US; rv:1.8.1.1) Gecko/20070115 BonEcho/2.0.0.1")
          && u.looksFakeBrowser("Mozilla/4.0 (compatible; MSIE 6.0; Windows NT 5.1)") && u.looksFakeBrowser("")
          && !u.looksFakeBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")
          && !u.looksFakeBrowser("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36")
          && !u.looksFakeBrowser("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0");
        t.add(fake ? "ok" : "fail", "Eski / sahte tarayıcı (2007 Firefox, IE6, boş) yakalanır; güncel iPhone / Chrome / Firefox geçer");
      } else t.add("warn", "Kural denenemedi", "Node TS yükleyemedi");
      const nl = rd("src/app/api/newsletter/route.ts"), ft = rd("src/components/Footer.tsx"), dh = rd("src/components/DesktopHome.tsx");
      const form = (x) => /_s: e\.nativeEvent\.isTrusted \? 1 : 0, pow: await solvePow\(email\)/.test(x);
      t.add(/if \(!verifyPow\(body\.pow, email\)\)/.test(nl) && /body\._s !== 1 \|\| looksFakeBrowser\(/.test(nl) && form(ft) && form(dh) ? "ok" : "fail",
        "Bülten ucu bulmaca + gerçek düğme + tarayıcı kontrolü yapar; iki bülten formu da gönderir");
      t.add(/if \(existing\?\.newsletter_confirm_sent_at\) return reply\("confirm_sent"\)/.test(nl) && /newsletter_confirm_sent_at: new Date\(\)\.toISOString\(\)/.test(nl) ? "ok" : "fail",
        "Bülten onay e-postası bir adrese yalnız bir kez gider (MIG 20261208)");
      const am = rd("src/app/api/cron/analytics-maintenance/route.ts"), mg = rd("supabase/migrations/20261209000001_newsletter_unconfirmed_cleanup.sql");
      t.add(/rpc\("prune_unconfirmed_newsletter", \{ p_days: 90 \}\)/.test(am) && /source_channel = 'newsletter'/.test(mg) && /marketing_consent = false/.test(mg)
        && /NOT EXISTS \(SELECT 1 FROM public\.profiles p/.test(mg) && /c\.created_by IS NULL/.test(mg) && /NOT EXISTS \(SELECT 1 FROM public\.stock_notifications/.test(mg) ? "ok" : "fail",
        "Onaylanmamış bülten kaydı 90 günde silinir; üye / sipariş / elle eklenen / stok talebi olan kayda dokunmaz (MIG 20261209)");
    });
    await t.part("Canlı alan adı izleniyor", async () => {
      const sh = rd("scripts/server-health.sh");
      t.add(/DOMAINS="\$\{HEALTH_DOMAINS:-yerihisset\.com dev\.yerihisset\.com\}"/.test(sh) ? "ok" : "fail", "Sunucu sağlık kontrolü canlı alan adını (yerihisset.com) da izler");
    });
  },
};
