// E-POSTA BAĞLANTI İŞARETİ (kullanıcı 2026-11-30: "gönderdiğimiz e-postalardan sonra gelen oluyor mu … detaylar kritik olacak"):
// siteden giden her e-postadaki site bağlantısına utm_source=eposta&utm_medium=email&utm_campaign=<tür> eklenir; istatistikte
// kaynak "E-posta". Site dışı / /api/ / zaten işaretli bağlantıya dokunulmaz; e-posta tıklaması önceki reklam kimliğini silmez.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "E-posta bağlantı işareti",
  async run(t) {
    await t.part("Kural: hangi bağlantı, nasıl", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/email-utm.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!m) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const H = ["yerihisset.com", "www.yerihisset.com"];
      const a = m.tagUrl("https://yerihisset.com/deneme-sonucu?r=abc&amp;secim=oldu#ust", "teslim-edildi", H);
      const b = m.tagUrl("https://yerihisset.com/magaza", "teslim-edildi", H);
      const c = m.tagUrl("https://yerihisset.com/sepet?utm_source=crm&utm_medium=email", "x", H);
      const d = m.tagUrl("https://yerihisset.com/api/opportunity/1", "x", H);
      const e = m.tagUrl("https://supabase.yerihisset.com/auth/v1/verify?token=1", "x", H);
      const f = m.tagUrl("https://www.instagram.com/yerihisset", "x", H);
      const ok = a === "https://yerihisset.com/deneme-sonucu?r=abc&amp;secim=oldu&amp;utm_source=eposta&amp;utm_medium=email&amp;utm_campaign=teslim-edildi#ust"
        && b === "https://yerihisset.com/magaza?utm_source=eposta&amp;utm_medium=email&amp;utm_campaign=teslim-edildi"
        && c === "https://yerihisset.com/sepet?utm_source=crm&utm_medium=email" && d.endsWith("/api/opportunity/1") && !e.includes("utm_") && !f.includes("utm_");
      t.add(ok ? "ok" : "fail", "Site bağlantısına işaret eklenir; # korunur; CRM'in kendi işareti, /api/, Supabase ve site dışı bağlantı değişmez", JSON.stringify({ a, b }));
      const camp = m.emailCampaign("order_delivered") === "teslim-edildi" && m.emailCampaign("cart_abandonment") === "sepet-hatirlatma"
        && m.emailCampaign("konu:siparişiniz için değişim talebi alındı - #yh#") === "siparisiniz-icin-degisim-talebi-alindi";
      t.add(camp ? "ok" : "fail", "Kampanya adı okunur (teslim-edildi, sepet-hatirlatma; şablonsuz e-postada konunun kısa hâli)",
        `${m.emailCampaign("order_delivered")} · ${m.emailCampaign("konu:siparişiniz için değişim talebi alındı - #yh#")}`);
      const html = m.tagEmailLinks(`<a href="https://yerihisset.com/hesabim">x</a> <a href='https://www.yerihisset.com/'>y</a> <a href="mailto:a@b.c">z</a>`, "trial_reminder");
      t.add((html.match(/utm_campaign=oldu-mu-hatirlatma/g) || []).length === 2 && html.includes('href="mailto:a@b.c"') ? "ok" : "fail",
        "E-posta HTML'indeki tüm site bağlantıları işaretlenir (çift / tek tırnak), mailto değişmez", html.slice(0, 200));
    });

    await t.part("Bağlantılar", async () => {
      const mg = rd("src/lib/mail-guard.ts");
      t.add(/html: tagEmailLinks\(opts\.html, mailKind\(opts\)\)/.test(mg) && mg.indexOf("tagEmailLinks(opts.html") < mg.indexOf("TEMPLATE_HEADER in h)") ? "ok" : "fail",
        "Her e-posta gönderilirken işaretlenir (tür başlığı silinmeden önce)");
      const ts = rd("src/lib/traffic-source.ts");
      t.add(/eposta: "E-posta"/.test(ts) ? "ok" : "fail", "İstatistikte kaynak “E-posta” görünür");
      const ad = rd("src/lib/ad-context.ts");
      t.add(/src\.utm_medium === "email"[^\n]*src\.fbclid \?\?= prev\.fbclid; src\.gclid \?\?= prev\.gclid/.test(ad) ? "ok" : "fail",
        "E-posta tıklaması önceki reklam tıklamasının kimliğini (Meta / Google dönüşümü) silmez");
      // 2026-12-04: Google reklamından gelip şifresini sıfırlayan müşterinin siparişi "Google reklamı · sifre-sifirlama" göründü
      t.add(/if \(src\.utm_source === "eposta"\) \{[\s\S]{0,200}prev\.gclid \|\| prev\.fbclid[\s\S]{0,160}via_email: src\.utm_campaign[\s\S]{0,40}return;/.test(ad) ? "ok" : "fail",
        "Reklamla başlayan alışverişte hizmet e-postası (şifre sıfırlama vb.) reklam kaynağını ve kampanya adını ezmez");
    });
  },
};
