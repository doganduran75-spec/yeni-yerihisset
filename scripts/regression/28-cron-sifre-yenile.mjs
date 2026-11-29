// CRON_SECRET YENİLEME (canlı öncesi; iş c-cron-secret-log, 2026-11-29) — scripts/cron-secret-rotate.sh:
// eski şifre sohbette + sistem günlüğünde (cron komut satırı) görünmüştü. Yeni şifre ekrana yazılmaz, cron satırları
// şifreyi komut satırı yerine yalnız root'un okuyabildiği başlık dosyasından okur.
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "CRON_SECRET yenileme betiği",
  async run(t) {
    await t.part("Betik kuralları", async () => {
      const s = rd("scripts/cron-secret-rotate.sh");
      const body = s.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
      t.add(/openssl rand -hex 32/.test(s) && /chmod 600 "\$HDR"/.test(s) && /umask 077/.test(s) ? "ok" : "fail",
        "Yeni şifre rastgele (32 bayt), başlık dosyası yalnız root okuyabilir");
      const leaks = body.split("\n").filter((l) => /(echo|printf)[^\n]*\$\{?NEW/.test(l) && !/>>?\s*"\$(F|HDR)"/.test(l));
      t.add(leaks.length === 0 && /unset NEW/.test(s) ? "ok" : "fail",
        "Yeni şifre ekrana yazılmaz");
      t.add(/-H \\@\$ENV\{HDR\}/.test(s) && /grep -qi 'x-cron-secret' "\$CT\.new"/.test(s) && /hiçbir şey değiştirilmedi/.test(s) ? "ok" : "fail",
        "crontab şifre başlıkları dosyaya çevrilir; dönüşmeyen satır kalırsa hiçbir şey değişmeden durur");
      const iBak = s.indexOf('cp "$F" "$F.bak-$TS"'), iWrite = s.indexOf("NEW=$(openssl");
      t.add(iBak > 0 && iWrite > iBak && /crontab\.bak-\$TS/.test(s) ? "ok" : "fail", "Yazmadan önce .env.local + crontab yedeklenir");
      t.add(/pm2 reload ecosystem\.config\.js --update-env/.test(s) && /"\$W" = "401"/.test(s) ? "ok" : "fail",
        "Site yeniden yüklenir; yeni şifre kabul, yanlış şifre 401 denenir");
    });
  },
};
