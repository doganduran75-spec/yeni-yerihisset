#!/usr/bin/env bash
# YeriHisset — SUNUCU GÜNCELLEME (panel › Ayrıntı › Sunucu Sağlığı › Güncellemeler › "Ne yapmalıyım?")
#
#   bash /opt/yerihisset-app/scripts/server-update.sh           → bekleyen güncellemeleri yükler, sonucu söyler
#   bash /opt/yerihisset-app/scripts/server-update.sh --reboot  → yeniden başlatma hazırlığını denetler, sunucuyu yeniden başlatır
#   bash /opt/yerihisset-app/scripts/server-update.sh --install-auto → GECE OTOMATİK GÜNCELLEME kurar (her gece 04:30, cron)
#   (cron) server-update.sh --auto → sessiz güncelleme, YENİDEN BAŞLATMAZ; sonucu durum dosyasına yazar
#
# GECE OTOMATİK GÜNCELLEME (kullanıcı 2026-12-09: "restart gerektirmeyenleri gece otomatik yapalım, bana hiç gösterme"):
# yedekten (03:30) sonra 04:30'da bekleyen güncellemeler yüklenir. Sonuç $AUTO_STATE'e yazılır; sağlık kontrolü
# (scripts/server-health.sh) okur: başarılıysa panelde hiçbir şey görünmez, hata verirse panoda "Bugünün işleri"ne iş düşer.
# Yeniden başlatma gerekirse iş düşer ("Sunucuyu yeniden başlat"); 7 gün yapılmazsa ya da güvenlik güncellemesi 1 günden
# uzun yüklenemezse panoda turuncu uyarı + Telegram / e-posta.
#
# Çıktının sonunda tek bir "SONUÇ" satırı vardır: TAMAM / YENİDEN BAŞLATMA GEREKİYOR / HATA (→ Claude'a danış).
# Yeniden başlatmada Docker (Supabase) ve pm2 (site) kendiliğinden kalkmalı: --reboot bunu önce denetler,
# pm2'nin açılışta başlaması kurulu değilse kurar; bir konteynerin yeniden başlama kuralı yoksa durur.
set -uo pipefail
export PATH="$PATH:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
for d in /root/.nvm/versions/node/*/bin; do [ -d "$d" ] && PATH="$PATH:$d"; done
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
APP_DIR="${APP_DIR:-/opt/yerihisset-app}"
LOG=/var/log/yerihisset-update.log
AUTO_STATE=/var/lib/yerihisset-health/auto-update.state
AUTO=false
# Gece güncellemesinin sonucu (sağlık kontrolü okur): last_run / ok (1|0) / msg
auto_state() {
  $AUTO || return 0
  mkdir -p "$(dirname "$AUTO_STATE")"
  printf 'last_run=%s\nok=%s\nmsg=%s\n' "$(date +%s)" "$1" "$(printf '%s' "$2" | tr '\n' ' ' | cut -c1-200)" >"$AUTO_STATE"
}

line() { printf '%s\n' "────────────────────────────────────────────────────────────"; }
fail() {
  line; echo "SONUÇ: ✗ HATA — $1"; echo "→ Bu çıktının tamamını kopyalayıp Claude'a danış. (Ayrıntılı kayıt: $LOG)"
  if $AUTO; then auto_state 0 "$1"; bash "$APP_DIR/scripts/server-health.sh" --quiet >/dev/null 2>&1 || true; fi
  exit 1
}
[ "$(id -u)" = 0 ] || { echo "root olarak çalıştırılmalı (sudo -i)."; exit 1; }

# ── --install-auto: gece otomatik güncelleme (cron) ──────────────────────────
if [ "${1:-}" = "--install-auto" ]; then
  printf '%s\n' "# YeriHisset gece otomatik güncellemesi (scripts/server-update.sh --auto) — yeniden BAŞLATMAZ; yedekten (03:30) sonra" \
    "30 4 * * * root /bin/bash $APP_DIR/scripts/server-update.sh --auto >/dev/null 2>&1" >/etc/cron.d/yerihisset-auto-update
  chmod 644 /etc/cron.d/yerihisset-auto-update
  printf '%s\n' "/var/log/yerihisset-update.log {" "  monthly" "  rotate 6" "  compress" "  missingok" "  notifempty" "}" >/etc/logrotate.d/yerihisset-update
  bash "$APP_DIR/scripts/server-health.sh" --quiet >/dev/null 2>&1 || true
  line
  echo "SONUÇ: ✓ TAMAM — gece otomatik güncelleme kuruldu (her gece 04:30, yeniden başlatmaz)."
  echo "→ Panelde güncellemeler artık sarı görünmez; yeniden başlatma gerekirse panoda iş olarak çıkar."
  exit 0
fi

# ── --auto: cron'dan sessiz çalışma (çıktı kayda) ─────────────────────────────
if [ "${1:-}" = "--auto" ]; then
  AUTO=true
  exec >>"$LOG" 2>&1
  # Dağıtım sürüyorsa bu gece atla (yarın tekrar)
  if [ -f /run/yerihisset-deploying ] && [ $(( $(date +%s) - $(cat /run/yerihisset-deploying 2>/dev/null || echo 0) )) -lt 1200 ]; then
    echo "$(date '+%F %T') gece güncellemesi atlandı: dağıtım sürüyor"; exit 0
  fi
fi

# Yeniden başlatma sonrası her şey kendiliğinden kalkar mı? (fix=true → düzeltilebileni düzeltir)
READY_MSG=()
ready() {
  local fix="$1" okk=true
  READY_MSG=()
  if [ "$(systemctl is-enabled docker 2>/dev/null)" = enabled ]; then READY_MSG+=("✓ Docker açılışta başlıyor")
  elif $fix && systemctl enable docker >/dev/null 2>&1; then READY_MSG+=("✓ Docker açılışta başlayacak şekilde ayarlandı")
  else READY_MSG+=("✗ Docker açılışta başlamıyor"); okk=false; fi
  local nopol
  nopol=$(docker ps --format '{{.Names}}' 2>/dev/null | while read -r n; do
    p=$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$n" 2>/dev/null)
    case "$p" in always|unless-stopped|on-failure) ;; *) printf '%s ' "$n" ;; esac
  done)
  if [ -z "$nopol" ]; then READY_MSG+=("✓ Konteynerler ($(docker ps -q | wc -l)) kendiliğinden yeniden başlıyor")
  else READY_MSG+=("✗ Yeniden başlama kuralı olmayan konteyner: $nopol"); okk=false; fi
  if command -v pm2 >/dev/null 2>&1; then
    if [ "$(systemctl is-enabled pm2-root 2>/dev/null)" = enabled ]; then READY_MSG+=("✓ Site (pm2) açılışta başlıyor")
    elif $fix && pm2 startup systemd -u root --hp /root >>"$LOG" 2>&1 && [ "$(systemctl is-enabled pm2-root 2>/dev/null)" = enabled ]; then
      READY_MSG+=("✓ Site (pm2) açılışta başlayacak şekilde ayarlandı")
    else READY_MSG+=("$($fix && echo ✗ || echo •) Site (pm2) açılışta başlama kurulu değil$($fix || echo ' — --reboot kurar')"); $fix && okk=false; fi
    $fix && { pm2 save >>"$LOG" 2>&1 && READY_MSG+=("✓ Çalışan site süreçleri kaydedildi (pm2 save)") || { READY_MSG+=("✗ pm2 save başarısız"); okk=false; }; }
  else READY_MSG+=("✗ pm2 bulunamadı"); okk=false; fi
  # Açılışta site, arka uç (veritabanı / REST / giriş) hazır olunca başlasın; o zamana kadar bakım sayfası (2026-11-14)
  # pm2-root servisine systemd ek dosyası: scripts/wait-for-backend.sh önce çalışır. Yalnız denetim şu an "hazır"
  # diyorsa kurulur (yanlış ayarda her açılışta 10 dk beklemesin).
  local DROPIN=/etc/systemd/system/pm2-root.service.d/wait-backend.conf
  if [ -f "$DROPIN" ] && grep -q "wait-for-backend.sh" "$DROPIN"; then READY_MSG+=("✓ Açılışta site, veritabanı hazır olunca başlıyor (o zamana kadar bakım sayfası)")
  elif $fix; then
    if bash "$APP_DIR/scripts/wait-for-backend.sh" --check >>"$LOG" 2>&1; then
      mkdir -p "$(dirname "$DROPIN")"
      printf '%s\n' "# scripts/server-update.sh kurdu — site, arka uç hazır olunca başlar (scripts/wait-for-backend.sh)" \
        "[Unit]" "After=docker.service network-online.target" "Wants=docker.service network-online.target" \
        "[Service]" "ExecStartPre=/bin/bash $APP_DIR/scripts/wait-for-backend.sh" "TimeoutStartSec=900" >"$DROPIN"
      systemctl daemon-reload
      READY_MSG+=("✓ Açılışta site, veritabanı hazır olunca başlayacak şekilde ayarlandı (o zamana kadar bakım sayfası)")
    else
      READY_MSG+=("• Açılış beklemesi kurulmadı: arka uç denetimi şu an cevap vermiyor ($(bash "$APP_DIR/scripts/wait-for-backend.sh" --check 2>&1 | tail -1)) — Claude'a ilet")
    fi
  else READY_MSG+=("• Açılışta site veritabanını beklemiyor — --reboot kurar"); fi
  if systemctl list-unit-files caddy.service >/dev/null 2>&1 && systemctl list-unit-files caddy.service | grep -q caddy; then
    if [ "$(systemctl is-enabled caddy 2>/dev/null)" = enabled ]; then READY_MSG+=("✓ Caddy (https) açılışta başlıyor")
    else READY_MSG+=("✗ Caddy açılışta başlamıyor"); okk=false; fi
  fi
  $okk
}

# ── --reboot ─────────────────────────────────────────────────────────────────
if [ "${1:-}" = "--reboot" ]; then
  echo "YeriHisset — yeniden başlatma"; line
  if [ ! -f /var/run/reboot-required ]; then
    # Yeniden başlatma gerekmese de açılış hazırlığını (açılış beklemesi dahil) kur — bir sonraki açılış için
    ready true; R=$?
    printf '%s\n' "${READY_MSG[@]}"; line
    [ $R -eq 0 ] && echo "SONUÇ: ✓ TAMAM — yeniden başlatma gerekmiyor; açılış hazırlığı denetlendi / kuruldu." \
      || echo "SONUÇ: ✗ HATA — açılış hazırlığında eksik var (yukarıdaki ✗ satırları); çıktıyı Claude'a gönder."
    exit 0
  fi
  if [ -f /run/yerihisset-deploying ] && [ $(( $(date +%s) - $(cat /run/yerihisset-deploying 2>/dev/null || echo 0) )) -lt 1200 ]; then
    fail "şu an dağıtım (deploy) sürüyor; bitince tekrar çalıştır."
  fi
  echo "Gerektiren paketler: $(sort -u /var/run/reboot-required.pkgs 2>/dev/null | paste -sd' ' - || echo '?')"
  ready true; R=$?
  printf '%s\n' "${READY_MSG[@]}"
  [ $R -eq 0 ] || fail "yeniden başlatma sonrası her şey kendiliğinden kalkmayabilir; yeniden başlatılmadı."
  line
  echo "SONUÇ: ↻ Sunucu 10 saniye içinde yeniden başlıyor (iptal: Ctrl+C)."
  echo "→ SSH bağlantın kopacak. Site ~2-3 dakika kapalı olur."
  echo "→ 5 dakika sonra panelde Ayrıntı › Sunucu Sağlığı'na bak (Ctrl+Shift+R); 15 dk içindeki kontrolde her şey yeşil olmalı."
  echo "$(date '+%F %T') reboot (server-update.sh)" >>"$LOG"
  sleep 10
  systemctl reboot
  exit 0
fi

# ── Güncelleme ───────────────────────────────────────────────────────────────
echo "YeriHisset — sunucu güncellemesi ($(date '+%d.%m.%Y %H:%M'))"; line
echo "$(date '+%F %T') ===== güncelleme başladı" >>"$LOG"
echo "1/4 Paket listesi yenileniyor…"
apt-get -o DPkg::Lock::Timeout=600 update -q >>"$LOG" 2>&1 || fail "paket listesi yenilenemedi (apt-get update)."

PKGS=$(apt list --upgradable 2>/dev/null | tail -n +2 | cut -d/ -f1)
N=$(printf '%s' "$PKGS" | grep -c . || true)
if [ "$N" -eq 0 ]; then
  echo "   Yüklenecek güncelleme yok."
else
  echo "   $N paket: $(printf '%s' "$PKGS" | head -20 | paste -sd' ' -)$([ "$N" -gt 20 ] && echo ' …')"
  if printf '%s' "$PKGS" | grep -qE '^(docker|containerd)'; then
    echo
    echo "   ⚠ Docker güncelleniyor: veritabanı ve site ~1 dakika kesilebilir (konteynerler kendiliğinden geri gelir)."
    if [ -t 0 ]; then read -r -p "   Devam edilsin mi? (e/h) " a; [ "$a" = e ] || [ "$a" = E ] || { line; echo "SONUÇ: Vazgeçildi — bir şey yüklenmedi. Sakin bir saatte tekrar çalıştır."; exit 0; }; fi
  fi
fi

echo "2/4 Güncellemeler yükleniyor (birkaç dakika sürebilir)…"
if [ "$N" -gt 0 ]; then
  apt-get -y -q -o DPkg::Lock::Timeout=600 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold --with-new-pkgs upgrade >>"$LOG" 2>&1 \
    || { tail -n 15 "$LOG"; fail "güncelleme yüklenirken hata çıktı (son satırlar yukarıda)."; }
fi
LEFT=$(/usr/lib/update-notifier/apt-check 2>&1 || echo "?;?")
echo "   Kalan: ${LEFT%%;*} paket (güvenlik: ${LEFT##*;})$([ "${LEFT%%;*}" != 0 ] && echo ' — Ubuntu bazılarını kademeli dağıtır, sonraki günlerde gelir; sorun değil')"

echo "3/4 Site ve veritabanı kontrol ediliyor…"
# Docker güncellendiyse konteynerler / site birkaç dakikada kalkar → gecede 3 dakikaya kadar bekle (yanlış "hata" işi düşmesin)
for i in $(seq 1 $($AUTO && echo 36 || echo 1)); do
  sleep 5
  DOWN=$(docker ps -a --format '{{.Names}}|{{.State}}' 2>/dev/null | awk -F'|' '$2 != "running" {print $1}' | paste -sd, -)
  CODE=$(curl -s -o /dev/null -m 15 -w '%{http_code}' http://127.0.0.1:3000/ || echo 000)
  [ -z "$DOWN" ] && { [ "${CODE:0:1}" = 2 ] || [ "${CODE:0:1}" = 3 ]; } && break
done
[ -z "$DOWN" ] && echo "   ✓ Konteynerler çalışıyor" || echo "   ✗ Çalışmayan konteyner: $DOWN"
[ "${CODE:0:1}" = 2 ] || [ "${CODE:0:1}" = 3 ] && echo "   ✓ Site yanıt veriyor (HTTP $CODE)" || echo "   ✗ Site yanıt vermiyor (HTTP $CODE)"

if [ -n "$DOWN" ] || ! { [ "${CODE:0:1}" = 2 ] || [ "${CODE:0:1}" = 3 ]; }; then
  fail "güncelleme sonrası site / veritabanı çalışmıyor."
fi
auto_state 1 "$([ "$N" -gt 0 ] && echo "$N paket yüklendi" || echo "güncelleme yoktu")$([ -f /var/run/reboot-required ] && echo ' · yeniden başlatma gerekiyor')"

echo "4/4 Panel durumu yenileniyor…"
bash "$APP_DIR/scripts/server-health.sh" --quiet >>"$LOG" 2>&1 || true

line
if [ -f /var/run/reboot-required ]; then
  echo "Yeniden başlatma isteyen paketler: $(sort -u /var/run/reboot-required.pkgs 2>/dev/null | paste -sd' ' - || echo '?')"
  ready false
  printf '   %s\n' "${READY_MSG[@]}"
  line
  echo "SONUÇ: ↻ YÜKLENDİ, YENİDEN BAŞLATMA GEREKİYOR"
  echo "→ Sakin bir saatte (site ~2-3 dk kapanır) şunu çalıştır:"
  echo "   bash $APP_DIR/scripts/server-update.sh --reboot"
else
  echo "SONUÇ: ✓ TAMAM — güncellemeler yüklendi, yeniden başlatma gerekmiyor."
  echo "→ Paneli yenile (Ctrl+Shift+R); uyarı kalkmış olmalı."
fi
echo "$(date '+%F %T') ===== bitti" >>"$LOG"
