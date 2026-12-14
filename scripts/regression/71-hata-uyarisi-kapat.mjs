// "HATA ALAN MÜŞTERİLER" UYARISINI KAPAT (kullanıcı 2026-12-14: "hatadan sonra geliştirme yaptık fakat bu uyarı hâlâ duruyor,
// ne zaman kalkacak?") — uyarı son 24 saatteki hataları sayar; düzeltilip deploy edilen hata için 24 saat beklemek gereksiz.
// Panoda "Düzeltildi, kapat": o ana kadarki hatalar sayımdan çıkar (ayrıntı listesinde durur), yeni hata gelince uyarı yeniden açılır.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Hata alan müşteriler: Düzeltildi, kapat",
  async run(t) {
    await t.part("Sunucu + pano", async () => {
      const r = rd("src/app/api/admin/system-status/route.ts");
      t.add(/body\.keys\[0\] === "customer_errors"/.test(r) && /key: "customer_errors", acked_by/.test(r) && /requireAdmin\(req\)/.test(r) ? "ok" : "fail", "Onay yalnız yöneticiden, zaman damgasıyla kaydedilir");
      t.add(/const E = \(\(errs\.data as any\[\]\) \|\| \[\]\)\.filter\(afterAck\)/.test(r) && /const custMail = custMailAll\.filter\(afterAck\)/.test(r) ? "ok" : "fail", "Onaydan önceki hatalar uyarı sayımına girmez; sonrakiler girer");
      t.add(/errors: \(\(errs\.data as any\[\]\) \|\| \[\]\)\.slice/.test(r) && /mailFails: custMailAll\.slice/.test(r) ? "ok" : "fail", "Ayrıntı listesi onaydan etkilenmez (hatalar görünmeye devam eder)");
      t.add(/ack: total \? \["customer_errors"\]/.test(r) && /"Düzeltildi, kapat"/.test(rd("src/components/admin/SystemStatusStrip.tsx")) ? "ok" : "fail", "Panoda “Düzeltildi, kapat” düğmesi (yalnız uyarı varken)");
    });
  },
};
