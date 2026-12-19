// ATTIPAS VİTRİN SİTESİ (kullanıcı 2026-12-14: "attipas.com.tr WordPress'iyle uğraşmak istemiyorum; portfolyo sayfası yeterli,
// almak isteyen yerihisset.com İlkadım'a gitsin; mobil düzgün, barefoot tanıtım sayfaları olsun; barkodlar görünmesin").
// attipas.com.tr aynı uygulamadan açılır (src/proxy.ts → src/app/attipas-site). Uygulamaya Host: attipas.com.tr başlığıyla gidilir.
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// fetch Host başlığını değiştirmeye izin vermez → düz http isteği. Caddy'nin eklediği başlıklarla (X-Forwarded-Proto: https):
// 2026-12-19 canlıya geçişte yalnız Caddy'den gelen istekte 500 vardı (iç yönlendirme https'e gidiyordu), test bunu görmüyordu.
function hget(app, path, host) {
  return new Promise((resolve) => {
    const u = new URL(path, app);
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(u, { method: "GET", headers: { Host: host, "X-Forwarded-Host": host, "X-Forwarded-Proto": "https", "X-Forwarded-For": "127.0.0.1", "User-Agent": "regresyon" }, timeout: 30000 }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { text += c; });
      res.on("end", () => resolve({ status: res.statusCode || 0, location: String(res.headers.location || ""), type: String(res.headers["content-type"] || ""), text }));
    });
    req.on("timeout", () => req.destroy(new Error("zaman aşımı")));
    req.on("error", (e) => resolve({ status: 0, location: "", type: "", text: String(e?.message || e) }));
    req.end();
  });
}

export default {
  name: "Attipas vitrin sitesi (attipas.com.tr)",
  async run(t) {
    const A = (p) => hget(t.APP, p, "attipas.com.tr");

    await t.part("Kurulum", async () => {
      const px = rd("src/proxy.ts");
      t.add(/url\.protocol = "http:"/.test(px) ? "ok" : "fail", "İç yönlendirme her zaman http (Caddy X-Forwarded-Proto: https → 2026-12-19 bütün sayfalar 500)");
      t.add(/ATTIPAS_HOSTS/.test(px) && /\/attipas-site/.test(px) && !/sitemap\.xml\|robots\.txt/.test(px) ? "ok" : "fail",
        "Alan adı yönlendirmesi (proxy) + robots / site haritası proxy'den geçer");
      // 2026-12-14 deploy: sunucuda "next start -H 127.0.0.1" rewrite'ı kendine yeni istek olarak gönderiyor (Host: localhost) →
      // proxy ikinci kez çalışıp /attipas-site'ı kapatıyordu, bütün sayfalar 404. İlk geçişte işaret, ikinci geçişte işaretli istek geçer.
      t.add(/headers\.set\(ATTIPAS_MARK, ATTIPAS_TOKEN\)/.test(px) && /NextResponse\.rewrite\(url, \{ request: \{ headers \} \}\)/.test(px)
        && /isSitePath && request\.headers\.get\(ATTIPAS_MARK\) === ATTIPAS_TOKEN\) return NextResponse\.next\(\)/.test(px) ? "ok" : "fail",
        "İç yönlendirme ikinci geçişte kapanmaz (sunucu -H 127.0.0.1 ile çalışıyor)");
      const r = rd("src/lib/attipas-site/render.ts");
      t.add(/utm_source", "attipas\.com\.tr"/.test(r) ? "ok" : "fail", "Satın al bağlantıları kaynak etiketli (utm_source=attipas.com.tr)");
      t.add(!/barcode|barkod/i.test(rd("src/lib/attipas-site/data.ts").replace(/\/\/.*$/gm, "")) ? "ok" : "fail", "Vitrin verisi barkod okumaz (sayfada görünmesin)");
    });

    await t.part("Sayfalar", async () => {
      const home = await A("/");
      const okHome = home.status === 200 && /class="logo-word">attipas/.test(home.text) && /yerihisset\.com\/magaza\/attipas\?utm_source=attipas\.com\.tr/.test(home.text);
      t.add(okHome ? "ok" : "fail", "Ana sayfa açılır, Satın al yerihisset İlkadım / Attipas mağazasına gider", okHome ? "" : `HTTP ${home.status}`);
      t.add(home.status === 200 && !/googletagmanager|connect\.facebook|_next\/static\/chunks|CookieBanner/.test(home.text) ? "ok" : "fail",
        "Vitrinde yerihisset kodu / analitik / çerez yok");

      const list = await A("/modeller");
      const first = (list.text.match(/href="\/model\/([a-z0-9-]+)"/) || [])[1];
      t.add(list.status === 200 && first ? "ok" : "fail", "Modeller sayfası ürünleri listeler", first ? "" : `HTTP ${list.status}, ürün bağlantısı yok`);
      if (first) {
        const m = await A(`/model/${first}`);
        const canon = (m.text.match(/<link rel="canonical" href="([^"]+)"/) || [])[1] || "";
        t.add(m.status === 200 && /\/products\//.test(canon) && new RegExp(`/products/${first}\\?utm_source=attipas`).test(m.text) ? "ok" : "fail",
          "Model sayfası açılır; satın al + asıl adres yerihisset ürün sayfası", m.status === 200 ? canon : `HTTP ${m.status}`);
        let codes = [];
        try { codes = String(t.one(`select string_agg(v.barcode, ' ') from product_variants v join products p on p.id = v.product_id where p.slug = ${t.lit(first)} and coalesce(v.barcode, '') <> ''`) || "").split(" ").filter((x) => x.length >= 8); } catch { /* yerelde veritabanı yok */ }
        if (codes.length) t.add(codes.some((c) => m.text.includes(c)) ? "fail" : "ok", "Barkod model sayfasında görünmez");
      }
      for (const [p, label] of [["/barefoot", "Barefoot rehberi"], ["/ortopedik-mi", "Ortopedik mi yazısı"], ["/olcu-rehberi", "Ölçü rehberi"], ["/attipas-hakkinda", "Attipas hakkında"], ["/sss", "SSS"], ["/bakim", "Bakım"], ["/iletisim", "İletişim"]]) {
        const r = await A(p);
        t.add(r.status === 200 && /<h1>/.test(r.text) ? "ok" : "fail", `${label} (${p})`, r.status === 200 ? "" : `HTTP ${r.status}`);
      }
      const robots = await A("/robots.txt");
      t.add(robots.status === 200 && /attipas\.com\.tr\/sitemap\.xml|Disallow: \//.test(robots.text) ? "ok" : "fail", "Kendi robots.txt'i");
      const sm = await A("/sitemap.xml");
      t.add(sm.status === 200 && /<loc>https:\/\/attipas\.com\.tr\/barefoot<\/loc>/.test(sm.text) ? "ok" : "fail", "Kendi site haritası");
      const nf = await A("/boyle-bir-sayfa-yok");
      t.add(nf.status === 404 ? "ok" : "fail", "Olmayan sayfa 404", `HTTP ${nf.status}`);
    });

    await t.part("Eski WordPress adresleri + ana site", async () => {
      const u = await A("/urun/attipas-arglye-barefoot-cocuk-ayakkabisi-kirmizi-pa01");
      t.add(u.status === 301 && /\/model\/attipas-arglye/.test(u.location) ? "ok" : (u.status === 301 && /\/modeller$/.test(u.location) ? "warn" : "fail"),
        "Eski ürün adresi → aynı modelin sayfası", `${u.status} → ${u.location}`);
      const b = await A("/barefoot-ilkadim-ayakkabisi-nedir");
      t.add(b.status === 301 && /\/barefoot$/.test(b.location) ? "ok" : "fail", "Eski blog yazısı → Barefoot rehberi", `${b.status} → ${b.location}`);
      const h = await A("/hesabim");
      t.add(h.status === 301 && /\/account\?utm_source=attipas/.test(h.location) ? "ok" : "fail", "Eski hesabım → yerihisset hesabım", `${h.status} → ${h.location}`);
      const w = await hget(t.APP, "/modeller", "www.attipas.com.tr");
      t.add(w.status === 301 && w.location === "https://attipas.com.tr/modeller" ? "ok" : "fail", "www.attipas.com.tr → attipas.com.tr", `${w.status} → ${w.location}`);
      const main = await hget(t.APP, "/attipas-site/modeller", "yerihisset.com");
      t.add(main.status === 404 ? "ok" : "fail", "yerihisset.com'da vitrin sayfaları kapalı (kopya içerik yok)", `HTTP ${main.status}`);
    });
  },
};
