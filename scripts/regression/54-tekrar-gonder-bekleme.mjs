// E-POSTA "TEKRAR GÖNDER" BEKLEMESİ (kullanıcı 2026-12-07): müşteri "Şifremi unuttum"a 2 dk içinde 3 kez bastı — her yeni
// istek önceki e-postadaki bağlantıyı geçersiz kılıyor (yalnız sonuncusu çalışır). Aynı adrese aynı türden e-posta 60 sn
// içinde ikinci kez gitmez (şifre sıfırlama, e-posta onayı, misafir "şifreni belirle"); düğmelerde 60 sn geri sayım.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Tekrar gönder beklemesi (60 sn — şifre sıfırlama, e-posta onayı, misafir şifre)",
  async run(t) {
    await t.part("Kod", async () => {
      t.add(/if \(!\(await mailCooldownOk\(supabase, "forgot", email\)\)\) return;/.test(rd("src/app/api/auth/forgot-password/route.ts"))
        && /mailCooldownOk\(supabase, "guest", profile\.email\)/.test(rd("src/app/api/orders/guest-activation/route.ts"))
        && /mailCooldownOk\(supabase, "verify", email\)/.test(rd("src/app/api/auth/resend-verification/route.ts"))
        && /if \(params\.stamp !== false\) await mailCooldownOk\(supabase, "guest", params\.email\)/.test(rd("src/lib/notifications.ts"))
        && /await mailCooldownOk\(supabase, "verify", email\)/.test(rd("src/app/api/auth/register/route.ts")) ? "ok" : "fail",
        "Sunucu: aynı adrese aynı türden e-posta 60 sn içinde ikinci kez gitmez (ilk gönderim de sayacı başlatır)");
      const login = rd("src/app/login/page.tsx");
      t.add(/resetCd\.start\(\)/.test(login) && /disabled=\{loading \|\| \(forgot && resetCd\.left > 0\)\}/.test(login) && /verifyCd\.left > 0/.test(login)
        && /cd\.left > 0/.test(rd("src/components/VerifyEmailNotice.tsx")) && /resendCd\.left > 0/.test(rd("src/app/siparis-tamam/page.tsx")) ? "ok" : "fail",
        "Düğmeler: gönderince 60 sn kapanır, kalan süre yazar (Şifremi unuttum, onay e-postası, sipariş tamam ekranı)");
    });
    await t.part("Veritabanı", async () => {
      const k = `rgt-bekleme-${Date.now()}`;
      const r = t.one(`SELECT public.mail_cooldown_ok('${k}', 60)::text || '/' || public.mail_cooldown_ok('${k}', 60)::text; DELETE FROM public.mail_cooldown WHERE key = '${k}'`);
      const priv = t.one(`SELECT NOT has_function_privilege('anon', 'public.mail_cooldown_ok(text, int)', 'EXECUTE') AND NOT has_table_privilege('anon', 'public.mail_cooldown', 'SELECT')`);
      t.add(String(r || "").startsWith("true/false") && priv === "t" ? "ok" : "fail",
        "İlk istek geçer, 60 sn içindeki ikincisi geçmez; ziyaretçi sayaca erişemez", `sonuç: ${r || "-"} · yetki: ${priv}`);
    });
  },
};
