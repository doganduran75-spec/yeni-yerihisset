// DODURA VİTRİN SİTESİ (kullanıcı 2026-12-20: "dodura.com için Türkçe / İngilizce portfolyo; ayakkabı, bot, babet; tıklayınca
// renkler, renklerin altında numaralar; Satın al yerihisset'te ilgili ürün sayfasına; ürünlerimizi satmak ister misiniz menüsü" +
// "formlar otomatik dolduruluyor, önlem almayı unutma"). dodura.com aynı uygulamadan açılır (src/proxy.ts → src/app/dodura-site).
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// fetch Host başlığını değiştirmeye izin vermez → düz http isteği; Caddy'nin eklediği başlıklarla (bkz. 70-attipas-vitrin)
function hreq(app, path, host, method = "GET", body = null) {
  return new Promise((resolve) => {
    const u = new URL(path, app);
    const lib = u.protocol === "https:" ? https : http;
    const headers = { Host: host, "X-Forwarded-Host": host, "X-Forwarded-Proto": "https", "X-Forwarded-For": "127.0.0.1", "User-Agent": "Mozilla/5.0 (regresyon) Chrome/130.0 Safari/537.36" };
    if (body) headers["Content-Type"] = "application/json";
    const req = lib.request(u, { method, headers, timeout: 30000 }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { text += c; });
      res.on("end", () => resolve({ status: res.statusCode || 0, location: String(res.headers.location || ""), text }));
    });
    req.on("timeout", () => req.destroy(new Error("zaman aşımı")));
    req.on("error", (e) => resolve({ status: 0, location: "", text: String(e?.message || e) }));
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

export default {
  name: "Dodura vitrin sitesi (dodura.com, TR / EN)",
  async run(t) {
    const D = (p, m, b) => hreq(t.APP, p, "dodura.com", m, b);

    await t.part("Kurulum", async () => {
      const px = rd("src/proxy.ts");
      t.add(/DODURA_HOSTS/.test(px) && /\/dodura-site/.test(px) && /attipas\(request\) \|\| dodura\(request\)/.test(px) ? "ok" : "fail", "Alan adı yönlendirmesi (proxy)");
      const fn = px.slice(px.indexOf("function dodura("));
      t.add(/url\.protocol = "http:"/.test(fn) && /headers\.set\(ATTIPAS_MARK, ATTIPAS_TOKEN\)/.test(fn) && /isSitePath && request\.headers\.get\(ATTIPAS_MARK\) === ATTIPAS_TOKEN\) return NextResponse\.next\(\)/.test(fn) ? "ok" : "fail",
        "İç yönlendirme http + ikinci geçiş işareti (Attipas'ta yaşanan 404 / 500 dersleri)");
      const r = rd("src/lib/dodura-site/render.ts");
      t.add(/utm_source", "dodura\.com"/.test(r) ? "ok" : "fail", "Satın al bağlantıları kaynak etiketli (utm_source=dodura.com)");
      t.add(!/barcode|barkod|sku/i.test(rd("src/lib/dodura-site/data.ts").replace(/\/\/.*$/gm, "")) ? "ok" : "fail", "Vitrin verisi barkod / SKU okumaz");
      const rt = rd("src/app/dodura-site/[[...path]]/route.ts");
      t.add(/botVerdict\(/.test(rt) && /verifyPow\(/.test(rt) && /body\._s !== 1/.test(rt) && /looksFakeBrowser/.test(rt) && /rateLimited\("dodura-partner"/.test(rt) ? "ok" : "fail",
        "Başvuru formu bot korumaları: bal küpü + süre + anlamsız metin + PoW + gerçek tıklama + tarayıcı + IP sınırı");
    });

    await t.part("Sayfalar (TR)", async () => {
      const home = await D("/");
      t.add(home.status === 200 && /class="logo"[^>]*>DODURA/.test(home.text) && /hreflang="en"/.test(home.text) ? "ok" : "fail", "Ana sayfa açılır, İngilizce karşılığı bağlı", `HTTP ${home.status}`);
      t.add(home.status === 200 && !/googletagmanager|connect\.facebook|_next\/static\/chunks|CookieBanner/.test(home.text) ? "ok" : "fail", "Vitrinde yerihisset kodu / analitik / çerez yok");
      t.add(/href="\/satis-ortakligi"/.test(home.text) ? "ok" : "fail", "“Ürünlerimizi satmak ister misiniz?” menüde");
      for (const k of ["ayakkabi", "bot", "babet"]) {
        const m = await D(`/model/${k}`);
        const sw = (m.text.match(/class="sw"/) || []).length;
        const buy = /yerihisset\.com\/products\/dodura-[a-z0-9-]+\?utm_source=dodura\.com/.test(m.text);
        const sizes = /class="pd-sizes"[\s\S]*?data-v="[0-9a-f-]{36}"/.test(m.text);
        t.add(m.status === 200 && sw && buy && sizes ? "ok" : (m.status === 404 ? "warn" : "fail"), `Model /model/${k}: renkler + numaralar + Satın al (yerihisset ürün sayfası)`, m.status === 200 ? "" : `HTTP ${m.status}`);
      }
      // Fiyat kuralı (kullanıcı 2026-12-20): marka sayfası yerihisset'in indirimli fiyatını değil tavsiye edilen satış fiyatını
      // gösterir; "Nereden alınır?" → yerihisset (numara seçili) + Trendyol + rozet
      const bot = await D("/model/bot");
      t.add(/Tavsiye edilen satış fiyatı/.test(bot.text) && !/<s>[^<]*₺<\/s>/.test(bot.text) && !/yerihisset\.com fiyatı/.test(bot.text) ? "ok" : "fail", "Model sayfası tavsiye edilen satış fiyatını gösterir (indirimli yerihisset fiyatı yok)");
      t.add(/Nereden alınır\?/.test(bot.text) && /class="btn btn-ghost btn-full ty" href="https:\/\/www\.trendyol\.com\//.test(bot.text) && /Trendyol(&#39;|')da da satıyoruz/.test(bot.text) ? "ok" : "fail", "Nereden alınır: yerihisset + Trendyol düğmesi + rozet");
      // Yorumlar (kullanıcı 2026-12-20: "ürün yorumları benim için çok kritik"): onaylı yorumu olan modelde yorum bölümü + kaynak etiketi
      let withReviews = null;
      try {
        withReviews = String(t.one(`select string_agg(distinct case when p.title ~* '\\mbot\\M' then 'bot' when p.title ~* 'babet' then 'babet' else 'ayakkabi' end, ' ')
          from order_reviews r join products p on p.id = r.product_id join brands b on b.id = p.brand_id
          where b.slug = 'dodura' and p.is_active and r.is_approved`) || "").split(" ").filter(Boolean);
      } catch { /* yerelde veritabanı yok */ }
      if (withReviews === null) t.add(/reviewsSection\(m, lang\)/.test(rd("src/lib/dodura-site/render.ts")) ? "ok" : "fail", "Model sayfasında yorum bölümü (kod)");
      else if (!withReviews.length) t.add("ok", "Dodura'da henüz onaylı yorum yok — yorum bölümü gizli");
      else {
        const k = withReviews[0];
        const r = await D(`/model/${k}`);
        t.add(r.status === 200 && /id="yorumlar"/.test(r.text) && /class="rsum"/.test(r.text) && /"aggregateRating"/.test(r.text) ? "ok" : "fail", `Onaylı yorumlar /model/${k} sayfasında (bölüm + yıldız özeti + Google puanı)`, `HTTP ${r.status}`);
      }
      // Mağaza yanıtı (kullanıcı 2026-12-20: "mağaza yorumu ekle"): yerihisset ürün sayfası + dodura.com gösterir; üye yazamaz
      const rv = rd("src/components/products/ProductReviews.tsx"), rdr = rd("src/lib/dodura-site/render.ts");
      t.add(/store_reply/.test(rv) && /review\.reply/.test(rv) && /class="rreply"/.test(rdr) ? "ok" : "fail", "Mağaza yanıtı yorumun altında (yerihisset + dodura.com)");
      try {
        const n = Number(t.one(`select count(*) from pg_policies where tablename = 'order_reviews' and policyname = 'user_insert_own_review' and with_check ilike '%store_reply IS NULL%'`));
        t.add(n === 1 ? "ok" : "fail", "Üye kendi yorumuna mağaza yanıtı yazamaz (ekleme kuralı)", `kural ${n}`);
      } catch { /* yerelde veritabanı yok */ }
      // "Teşekkürler" kutusu form gönderilmeden görünüyordu (kullanıcı 2026-12-20 ekran görüntüsü): .pform{display} [hidden]'ı eziyordu
      t.add(/\[hidden\]\{display:none!important\}/.test(rdr) && /id="pdone" hidden/.test(rdr) ? "ok" : "fail", "Başvuru formunda \"Teşekkürler\" yalnız gönderince görünür");
      const p = await D("/satis-ortakligi");
      t.add(p.status === 200 && /id="pform"/.test(p.text) && /name="website_url"/.test(p.text) && /fetch\('\/pow'/.test(p.text) ? "ok" : "fail", "Satış ortaklığı formu (bal küpü + görünmez doğrulama)");
      const robots = await D("/robots.txt");
      t.add(robots.status === 200 && /dodura\.com\/sitemap\.xml|Disallow: \//.test(robots.text) ? "ok" : "fail", "Kendi robots.txt'i");
      const sm = await D("/sitemap.xml");
      t.add(sm.status === 200 && /<loc>https:\/\/dodura\.com\/en\/model\/boot<\/loc>/.test(sm.text) ? "ok" : "fail", "Kendi site haritası (TR + EN)");
      const nf = await D("/boyle-bir-sayfa-yok");
      t.add(nf.status === 404 ? "ok" : "fail", "Olmayan sayfa 404", `HTTP ${nf.status}`);
    });

    await t.part("Sayfalar (EN)", async () => {
      const home = await D("/en");
      t.add(home.status === 200 && /<html lang="en">/.test(home.text) && /utm_campaign=vitrin-en/.test(home.text) ? "ok" : "fail", "English home", `HTTP ${home.status}`);
      const m = await D("/en/model/ballet-flat");
      t.add(m.status === 200 && /Ballet Flat/.test(m.text) && /Sizes \(EU\)/.test(m.text) ? "ok" : (m.status === 404 ? "warn" : "fail"), "English model page", `HTTP ${m.status}`);
      const boot = await D("/en/model/boot");
      t.add(boot.status === 200 && !/₺/.test(boot.text) && !/Recommended retail price/.test(boot.text) ? "ok" : "fail", "İngilizcede fiyat yok (kullanıcı 2026-12-20: yurt dışı fiyatı henüz belli değil)");
      const p = await D("/en/become-a-retailer");
      t.add(p.status === 200 && /Would you like to sell our products\?/.test(p.text) ? "ok" : "fail", "English retailer form", `HTTP ${p.status}`);
    });

    // HEPSİBURADA HATIRLATICISI (kullanıcı 2026-12-20: "hepsiburada'da ürünleri satışa açmadım henüz; açılınca bunu yapmak için
    // bir tür kontrol ekle kendine"). Dodura varyantı Hepsiburada ilanlarında görünürse deploy çıktısında uyarı çıkar →
    // dodura.com "Nereden alınır?"a Hepsiburada düğmesi eklenmeli (render.ts trendyolBtn / whereSection yanına).
    await t.part("Hepsiburada hatırlatıcısı", async () => {
      let n = null;
      try {
        n = Number(t.one(`select count(*) from product_variants v join products p on p.id = v.product_id join brands b on b.id = p.brand_id
          where b.slug = 'dodura' and p.is_active and exists (select 1 from marketplace_listings l where l.channel = 'hepsiburada'
            and l.listing_key = upper(btrim(public.marketplace_listing_key('hepsiburada', v.barcode, v.sku))))
          and not exists (select 1 from marketplace_closed_listings c where c.channel = 'hepsiburada' and c.variant_id = v.id)`)); // Fiyatlar'da "Kapalı" = satışta değil
      } catch { t.add("warn", "Hepsiburada ilanları okunamadı (yerelde veritabanı yok)"); return; }
      const hasBtn = /hepsiburada/i.test(rd("src/lib/dodura-site/render.ts").replace(/\/\/.*$/gm, ""));
      if (!n) t.add("ok", "Dodura henüz Hepsiburada'da satışta değil — dodura.com'da Hepsiburada düğmesi gerekmez");
      else t.add(hasBtn ? "ok" : "warn", hasBtn ? `Dodura Hepsiburada'da (${n} varyant) ve dodura.com'da düğmesi var` : `Dodura Hepsiburada'da satışa açıldı (${n} varyant) → Claude: dodura.com "Nereden alınır?"a Hepsiburada düğmesi ekle`);
    });

    await t.part("Form bot korumaları + ana site", async () => {
      const base = { name: "Regresyon Deneme", company: "Regresyon Mağaza", email: "regresyon@dodura.test", city: "İstanbul", channel: "Fiziki mağaza" };
      const before = (() => { try { return Number(t.one("select count(*) from feedback where email = 'regresyon@dodura.test'")); } catch { return null; } })();
      const noTimer = await D("/satis-ortakligi", "POST", base);
      t.add(noTimer.status === 429 ? "ok" : "fail", "Süresiz (betikle) gönderim reddedilir", `HTTP ${noTimer.status}`);
      const hp = await D("/satis-ortakligi", "POST", { ...base, _hp: "http://spam.example", _t: 9000, _s: 1 });
      t.add(hp.status === 200 || hp.status === 429 ? "ok" : "fail", "Bal küpü dolu → sahte başarı (bot öğrenmez)", `HTTP ${hp.status}`);
      if (before !== null) {
        const after = Number(t.one("select count(*) from feedback where email = 'regresyon@dodura.test'"));
        t.add(after === before ? "ok" : "fail", "Bot denemeleri Taleplere yazılmaz", `${before} → ${after}`);
      }
      const w = await hreq(t.APP, "/model/bot", "www.dodura.com");
      t.add(w.status === 301 && w.location === "https://dodura.com/model/bot" ? "ok" : "fail", "www.dodura.com → dodura.com", `${w.status} → ${w.location}`);
      const main = await hreq(t.APP, "/dodura-site/satis-ortakligi", "yerihisset.com");
      t.add(main.status === 404 ? "ok" : "fail", "yerihisset.com'da vitrin sayfaları kapalı", `HTTP ${main.status}`);
    });
  },
};
