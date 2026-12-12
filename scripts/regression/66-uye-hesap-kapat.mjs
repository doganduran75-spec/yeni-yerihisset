// SİPARİŞİ OLAN ÜYEYİ KAPAT (kullanıcı 2026-12-12: hoş geldin gönderimi başladı, "bazı mail adreslerini silmek istiyorum
// ama üye sayfasından silemiyorum"). Üyeler › Seçilenleri sil, siparişi olan hesabı atlıyordu (sipariş / fatura saklanır) ve
// başka yol yoktu. Artık atlananlar için "Hesabı kapat" önerilir: müşterinin "hesabımı sil"iyle AYNI yumuşak kapatma
// (src/lib/account-close.ts) — ad / telefon / e-posta / adres silinir, giriş kapanır, bekleyen e-postalar iptal, siparişler kalır.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Üyeler: siparişi olan hesabı kapat",
  async run(t) {
    await t.part("Kod", async () => {
      const lib = rd("src/lib/account-close.ts"), api = rd("src/app/api/admin/members/close/route.ts");
      const mine = rd("src/app/api/account/delete/route.ts"), page = rd("src/app/admin/members/page.tsx");
      t.add(/deleted_at: new Date\(\)\.toISOString\(\)/.test(lib) && /from\("user_addresses"\)\.delete\(\)/.test(lib) && /ban_duration: "876000h"/.test(lib)
        && /from\("email_queue"\)\.delete\(\)\.ilike\("recipient_email", oldEmail\)\.eq\("status", "pending"\)/.test(lib) && !/from\("orders"\)/.test(lib) ? "ok" : "fail",
        "Kapatma: kişisel veri anonim, adres silinir, giriş kapanır, bekleyen e-posta iptal; siparişlere dokunulmaz");
      t.add(/closeAccount\(createAdminClient\(\) as any, user\.id\)/.test(mine) ? "ok" : "fail", "Müşterinin \"hesabımı sil\"i ile yöneticinin kapatması aynı kod");
      t.add(/me\?\.role !== "admin"/.test(api) && /p\.role === "admin"/.test(api) && /p\.deleted_at/.test(api) ? "ok" : "fail",
        "Kapatma ucu yalnız yönetici; yönetici hesabı ve zaten kapalı hesap atlanır");
      t.add(/x\.reason === "siparişi var"/.test(page) && /\/api\/admin\/members\/close/.test(page) && /confirmText: "Hesabı kapat"/.test(page) ? "ok" : "fail",
        "Üyeler › Seçilenleri sil: siparişi olan hesap için onaylı \"Hesabı kapat\" önerilir");
      t.add(/pr\.deleted_at IS NULL/.test(rd("supabase/migrations/20261217000001_welcome_legacy.sql")) ? "ok" : "fail",
        "Kapatılan hesap hoş geldin kitlesine girmez");
    });
  },
};
