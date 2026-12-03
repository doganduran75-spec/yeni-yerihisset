#!/usr/bin/env bash
# CADDY — www yönlendirmesine HSTS (kullanıcı 2026-12-03, site kontrolü "No HSTS header"): https://www.yerihisset.com →
# yerihisset.com 301 yanıtında Strict-Transport-Security yoktu (ana adreste Next.js veriyor). Tarayıcı www'ye ilk girişte de
# "hep HTTPS" kuralını öğrenir. Önce yedek, caddy validate; geçmezse eski ayar geri yüklenir. Tekrar çalıştırılabilir.
#
# Kullanım:  bash /opt/yerihisset-app/scripts/caddy-www-hsts.sh
set -uo pipefail
CF=/etc/caddy/Caddyfile
HDR='header Strict-Transport-Security "max-age=31536000; includeSubDomains"'
[ -f "$CF" ] || { echo "✗ $CF yok"; exit 1; }
grep -q '^www\.yerihisset\.com {' "$CF" || { echo "✗ Caddyfile'da www.yerihisset.com bloğu yok — hiçbir şey değişmedi"; exit 1; }
if awk '/^www\.yerihisset\.com \{/{b=1} b&&/Strict-Transport-Security/{f=1} b&&/^\}/{b=0} END{exit !f}' "$CF"; then
  echo "✓ www bloğunda HSTS zaten var — değişiklik yok"; exit 0
fi
TS=$(date +%Y%m%d-%H%M%S); cp "$CF" "$CF.bak-$TS"; echo "  yedek: $CF.bak-$TS"
TMP=$(mktemp)
awk -v h="$HDR" '{print} /^www\.yerihisset\.com \{/{print "\t" h}' "$CF" > "$TMP"
if caddy validate --config "$TMP" --adapter caddyfile >/tmp/caddy-validate.log 2>&1; then
  cat "$TMP" > "$CF"; rm -f "$TMP"
  systemctl reload caddy && echo "✓ Caddy güncellendi"
  sleep 2
  curl -sI -m 10 https://www.yerihisset.com/ | grep -iE "^(HTTP|location|strict-transport)" | sed 's/^/  /'
else
  rm -f "$TMP"; echo "✗ Caddy ayarı doğrulanamadı — hiçbir şey değişmedi. Hata:"; tail -5 /tmp/caddy-validate.log; exit 1
fi
