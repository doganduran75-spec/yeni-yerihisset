// HOŞ GELDİN — ESKİ SİTE MÜŞTERİLERİ (kullanıcı 2026-12-01): "sitemiz yenilendi, hesabın hazır" e-postası; %10 Dodura kuponu
// (30 gün) herkesin hesabına; kampanya izni olmayana e-postada indirim YAZMAZ; kalıcı "şifremi belirle" bağlantısı (45 gün,
// tıklanınca yeni bağlantı üretilir — "Şifremi unuttum" yine 1 saat); şifresi olana "Giriş yap"; Attipas'a ayrı içerik;
// 10'ar gönderim, aynı kişiye ikinci kez gitmez, son N günde e-posta alan seçilmez. MIG 20261217, src/lib/welcome-legacy.ts,
// /hesap-ac, CRM › Kampanyalar › Hoş geldin kartı.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Hoş geldin e-postası (eski site müşterileri)",
  async run(t) {
    await t.part("Bağlantı + metin kuralı", async () => {
      let m = null;
      try { m = await import(new URL("../../src/lib/welcome-legacy.ts", import.meta.url)); } catch { /* eski Node */ }
      if (!m) { t.add("warn", "Kural denenemedi", "Node TS yükleyemedi"); return; }
      const uid = "11111111-2222-3333-4444-555555555555";
      const tok = m.welcomeToken(uid);
      const bad = tok.slice(0, -2) + (tok.endsWith("A") ? "BB" : "AA");
      const old = m.welcomeToken(uid, Date.now() - 46 * 86400000);
      t.add(m.verifyWelcomeToken(tok) === uid && m.verifyWelcomeToken(bad) === null && m.verifyWelcomeToken(old) === null
        && m.verifyWelcomeToken(m.welcomeToken(uid, Date.now() - 44 * 86400000)) === uid ? "ok" : "fail",
        "Kalıcı bağlantı: imzalı, 45 gün geçerli; bozulan ya da süresi geçen bağlantı reddediliyor");
      const L = "https://yerihisset.com/hesap-ac?t=x";
      const noC = m.welcomeBodyHtml({ source: "woo_yerihisset", firstName: "Ayşe", consent: false, hasPassword: false, link: L, couponExpires: new Date() });
      const yesC = m.welcomeBodyHtml({ source: "woo_yerihisset", firstName: "Ayşe", consent: true, hasPassword: true, link: L, couponExpires: new Date() });
      const att = m.welcomeBodyHtml({ source: "woo_attipas", firstName: "<b>x</b>", consent: true, hasPassword: false, link: L, couponExpires: new Date() });
      const ok = !/%10|indirim|kupon/i.test(noC.replace(/kuponların/gi, "")) && /Şifremi belirle/.test(noC)
        && /%10 indirim/.test(yesC) && /Dodura/.test(yesC) && /Giriş yap/.test(yesC)
        && /Attipas artık YeriHisset/.test(att) && !/%10/.test(att) && !/<b>x<\/b>/.test(att)
        && !/%10/.test(m.welcomeSubject({ source: "woo_yerihisset", consent: false })) && /%10/.test(m.welcomeSubject({ source: "woo_yerihisset", consent: true }));
      t.add(ok ? "ok" : "fail", "İzinsize e-postada indirim yok; izinliye %10 Dodura kutusu; şifresi olana “Giriş yap”; Attipas'a ayrı içerik (kuponsuz)");
    });

    await t.part("Akış", async () => {
      const r = rd("src/app/hesap-ac/route.ts");
      t.add(/verifyWelcomeToken/.test(r) && /account_password_state/.test(r) && /generateLink\(\{ type: "recovery"/.test(r) && /hosgeldin=gecersiz/.test(r) && /startsWith\("utm_"\)/.test(r) ? "ok" : "fail",
        "/hesap-ac: tıklanınca yeni şifre bağlantısı (şifresi varsa giriş), utm taşınır, geçersiz bağlantı giriş sayfasına");
      const api = rd("src/app/api/admin/crm/campaigns/route.ts");
      t.add(/uuids\(body\.userIds\)\.slice\(0, 50\)/.test(api) && /!p\.welcomed_at/.test(api) && /ignoreDuplicates: true/.test(api) && /body\.test === true/.test(api)
        && /campaign_slug", slug\)/.test(api) ? "ok" : "fail", "Gönderim: en çok 50, aynı kişiye ikinci kez gitmez, kupon tekrar atanmaz, kampanya / kupon kaynak başına bir kez, kendime deneme");
      const q = rd("src/app/api/cron/process-email-queue/route.ts");
      t.add(/\[TEMPLATE_HEADER\]: item\.kind/.test(q) && /welcome_legacy: "Hoş geldin/.test(rd("src/lib/email-approval.ts")) ? "ok" : "fail",
        "Kuyruktaki hoş geldin e-postası kendi türüyle (ilk gönderim onaya düşer, istatistikte “hosgeldin”)");
      const sp = rd("src/app/sifre-belirle/page.tsx");
      t.add(/\{!hasConsent && \(/.test(sp) && /consent && !hasConsent/.test(sp) && /Yeni sitemize hoş geldin/.test(sp) ? "ok" : "fail", "Şifre ekranı: izni olana izin kutusu gösterilmiyor; hoş geldin karşılaması");
      const card = rd("src/components/admin/crm/WelcomeCampaignCard.tsx");
      t.add(/pickNext\(10\)/.test(card) && /useState\("3"\)/.test(card) && /data-welcome-test/.test(card) && /WelcomeCampaignCard/.test(rd("src/app/admin/crm/campaigns/page.tsx")) ? "ok" : "fail",
        "CRM › Kampanyalar: Hoş geldin kartı (sıradaki 10, son 3 gün e-posta alan seçilmez, kendime deneme)");
    });
  },
};
