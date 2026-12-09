// GECE OTOMATİK SUNUCU GÜNCELLEMESİ (kullanıcı 2026-12-09: "güncellemeler üstte sarı çıkıyor … restart gerektirmeyenleri gece
// otomatik yapalım, bana hiç gösterme; restart gerektirenler için iş yarat; yalnız acil / güvenlik ise turuncu + Telegram").
// server-update.sh --auto her gece 04:30 (cron) güncellemeleri yükler, yeniden başlatmaz; sonucu durum dosyasına yazar.
// server-health.sh: kuruluysa sarı yok → "task:reboot" / "task:update_failed" panoda Bugünün işleri'ne düşer;
// güvenlik güncellemesi 26 saattir yüklenemedi ya da yeniden başlatma 7 gündür bekliyor → turuncu + Telegram (alert).
import { readFileSync, existsSync } from "node:fs";

const rd = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

export default {
  name: "Gece otomatik sunucu güncellemesi (sarı yok, iş + acilde turuncu)",
  async run(t) {
    await t.part("Kod", async () => {
      const upd = rd("scripts/server-update.sh"), hl = rd("scripts/server-health.sh");
      t.add(/--install-auto/.test(upd) && /30 4 \* \* \* root \/bin\/bash \$APP_DIR\/scripts\/server-update\.sh --auto/.test(upd)
        && /AUTO=true\n  exec >>"\$LOG" 2>&1/.test(upd) && /auto_state 0 "\$1"/.test(upd) && /auto_state 1 /.test(upd)
        && !/--auto[\s\S]{0,400}systemctl reboot/.test(upd.split("# ── --reboot")[0]) ? "ok" : "fail",
        "server-update.sh --auto: gece sessiz yükler, sonucu yazar, yeniden BAŞLATMAZ (--install-auto cron kurar)");
      t.add(/if \[ -f "\$AUTO_CRON" \]; then/.test(hl) && /add task:reboot ok "Sunucuyu yeniden başlat"/.test(hl)
        && /add task:update_failed ok "Sunucu güncellemesi hata verdi"/.test(hl)
        && /SEC_AGE_H" -ge 26 \]; then\n    add updates warn [^\n]*ACİL[^\n]* true\n/.test(hl)
        && /REBOOT_AGE_D" -ge 7 \]; then\n    add updates warn [^\n]*ACİL[^\n]* true\n/.test(hl) ? "ok" : "fail",
        "Sağlık kontrolü: kuruluysa güncelleme sarısı yok; yeniden başlat / hata → iş; 26 sa güvenlik / 7 gün → acil (Telegram)");
      const api = rd("src/app/api/admin/system-status/route.ts"), strip = rd("src/components/admin/SystemStatusStrip.tsx"), dash = rd("src/app/admin/page.tsx");
      t.add(/tasks: checks\.filter\(\(c\) => String\(c\.key\)\.startsWith\("task:"\)\)/.test(api) && /urgent: !stale && bad\.some\(\(c\) => c\.status === "warn" && c\.alert\)/.test(api)
        && /border-orange-400 bg-orange-50/.test(strip) && /Acil — bugün bakılmalı/.test(strip)
        && /\.\.\.serverTasks\.map\(/.test(dash) && /onData=\{\(d\) => setServerTasks\(d\.tasks \|\| \[\]\)\}/.test(dash) ? "ok" : "fail",
        "Panoda: sunucu işleri Bugünün işleri'nde; acil uyarı üstte turuncu");
      const card = rd("src/components/admin/ServerHealthCard.tsx"), tg = rd("src/lib/telegram.ts");
      t.add(/k === "task:reboot"/.test(card) && /k === "task:update_failed"/.test(card) && /Sunucu işi: /.test(tg) ? "ok" : "fail",
        "Sunucu Sağlığı kartında işlerin yol tarifi; günlük Telegram özetinde sunucu işi satırı");
    });
    await t.part("Sunucu", async () => {
      const cron = "/etc/cron.d/yerihisset-auto-update";
      if (!existsSync("/etc/cron.d")) { t.add("ok", "Gece güncellemesi cron", "sunucu dışında çalışıyor — atlandı"); return; }
      if (!existsSync(cron)) { t.add("warn", "Gece güncellemesi kurulmadı", "bash /opt/yerihisset-app/scripts/server-update.sh --install-auto"); return; }
      t.add("ok", "Gece güncellemesi kurulu (her gece 04:30)");
      const v = t.one(`SELECT c->>'value' FROM (SELECT checks FROM public.server_health_runs ORDER BY created_at DESC LIMIT 1) r, jsonb_array_elements(r.checks) c WHERE c->>'key' = 'updates'`);
      t.add(/otomatik|ACİL/.test(String(v || "")) ? "ok" : "warn", "Sağlık kontrolü yeni güncelleme kuralıyla çalışıyor",
        /otomatik|ACİL/.test(String(v || "")) ? "" : "15 dk içindeki kontrolde düzelir");
    });
  },
};
