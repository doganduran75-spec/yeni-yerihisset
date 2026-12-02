// KAYNAK İSRAFI TARAMASI (kullanıcı 2026-12-02, başka projede büyük kazanç sağlayan ayarlar: Kong işçi sayısı, sağlık
// kontrolü aralığı, log sınırı, zombi süreç). scripts/resource-audit.sh SALT OKUNUR olmalı: yeniden başlatma / silme /
// yazma komutu içermez; cron satırlarındaki şifre başlığı maskelenir (çıktı Claude'a yapıştırılır).
import { readFileSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Kaynak taraması betiği salt okunur",
  async run(t) {
    await t.part("Betik", async () => {
      const s = rd("scripts/resource-audit.sh").split("\n").filter((l) => !/^\s*#/.test(l) && !/^\s*echo /.test(l)).join("\n");
      const bad = /\b(docker (compose )?(up|restart|stop|rm|kill)|pm2 (reload|restart|stop|delete)|systemctl (restart|stop|reload)|truncate|rm -|sed -i|crontab [^-]|> \/)/.exec(s);
      t.add(!bad ? "ok" : "fail", "Kaynak taraması hiçbir şeyi değiştirmiyor (yeniden başlatma / silme / yazma yok)", bad ? bad[0] : "");
      t.add(/x-cron-secret:\)\[\^"\]\*\/\\1\*\*\*/.test(s) ? "ok" : "fail", "Cron satırlarında şifre başlığı maskeli", "scripts/resource-audit.sh");
    });
  },
};
