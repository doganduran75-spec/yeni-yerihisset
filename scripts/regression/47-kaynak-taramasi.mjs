// KAYNAK İSRAFI TARAMASI (kullanıcı 2026-12-02, başka projede büyük kazanç sağlayan ayarlar: Kong işçi sayısı, sağlık
// kontrolü aralığı, log sınırı, zombi süreç). scripts/resource-audit.sh SALT OKUNUR olmalı: yeniden başlatma / silme /
// yazma komutu içermez; cron satırlarındaki şifre başlığı maskelenir (çıktı Claude'a yapıştırılır).
import { readFileSync, readdirSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

export default {
  name: "Kaynak taraması + tasarruf ayarı",
  async run(t) {
    await t.part("Betik", async () => {
      const s = rd("scripts/resource-audit.sh").split("\n").filter((l) => !/^\s*#/.test(l) && !/^\s*echo /.test(l)).join("\n");
      const bad = /\b(docker (compose )?(up|restart|stop|rm|kill)|pm2 (reload|restart|stop|delete)|systemctl (restart|stop|reload)|truncate|rm -|sed -i|crontab [^-]|> \/)/.exec(s);
      t.add(!bad ? "ok" : "fail", "Kaynak taraması hiçbir şeyi değiştirmiyor (yeniden başlatma / silme / yazma yok)", bad ? bad[0] : "");
      t.add(/x-cron-secret:\)\[\^"\]\*\/\\1\*\*\*/.test(s) ? "ok" : "fail", "Cron satırlarında şifre başlığı maskeli", "scripts/resource-audit.sh");
    });
    await t.part("Tasarruf (kullanılmayan servisler + 2 site kopyası)", async () => {
      // 2026-12-02 onay: studio / meta / realtime / supavisor / functions kapalı profilde; site 2 kopya. Mevcut override'a
      // dokunulmaz (ayrı slim dosyası); .env yedeği, compose doğrulaması, sağlık kontrolü geçmezse otomatik geri alma.
      const s = rd("scripts/supabase-slim.sh");
      t.add(/OFF="studio meta realtime supavisor functions"/.test(s) && /profiles: \["kapali"\]/.test(s) && /depends_on: !reset/.test(s)
        && /cp \.env "\.env\.bak-slim-\$TS"/.test(s) && /docker compose config -q/.test(s) && /--geri-al/.test(s) && /otomatik geri alınıyor/.test(s)
        && !/> docker-compose\.override\.yml/.test(s) ? "ok" : "fail", "Kullanılmayan servisler ayrı dosyayla kapanır; yedek + doğrulama + otomatik geri alma", "scripts/supabase-slim.sh");
      t.add(/instances: 2,/.test(rd("ecosystem.config.js")) && /pm2 scale yerihisset 2/.test(s) ? "ok" : "fail", "Site 2 kopya (ecosystem + betik)", "ecosystem.config.js");
      // Kapatılan servisler kodda kullanılmaya başlarsa (canlı güncelleme, sunucu fonksiyonu, bağlantı havuzu) uyar
      const files = readdirSync(new URL("../../src", import.meta.url), { recursive: true }).filter((f) => /\.(ts|tsx)$/.test(f));
      const hit = files.find((f) => /\.channel\(|functions\.invoke|functions\/v1|:6543|realtime\/v1/.test(rd(`src/${String(f).split("\\").join("/")}`)));
      t.add(!hit ? "ok" : "fail", "Kod realtime / functions / pooler kullanmıyor (kapatılan servisler)", hit ? `${hit} — servisi yeniden aç: docker compose --profile kapali up -d` : "");
    });
    await t.part("Sistem günlüğü sınırı", async () => {
      // 2026-12-02: 3 ay sakla, 100 MB parça, en çok 2 GB; bir kerelik 30 günden eskisi silinir. SSH kontrolleri 30 güne bakar.
      const j = rd("scripts/journal-limit.sh");
      t.add(/MaxRetentionSec=3month/.test(j) && /SystemMaxFileSize=100M/.test(j) && /SystemMaxUse=2G/.test(j) && /--vacuum-time=30d/.test(j)
        && /journald\.conf\.d/.test(rd("scripts/db-backup.sh")) ? "ok" : "fail", "Günlük: 3 ay, 100 MB parça, 2 GB sınır; ayar gece yedeğinde", "scripts/journal-limit.sh / db-backup.sh");
      const a = rd("scripts/server-audit.sh");
      t.add(!/--since "-(\d{3,}|[4-9]\d)d"/.test(a) ? "ok" : "fail", "Güvenlik taraması günlükte 40 günden eskiye bakmıyor (günlük 3 ay tutar)", "server-audit.sh");
    });
  },
};
