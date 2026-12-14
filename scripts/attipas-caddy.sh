#!/usr/bin/env bash
# ATTIPAS VİTRİN — CADDY: attipas.com.tr + www bloklarını ekler (bir kez; DNS yeni sunucuyu gösterdikten SONRA).
# Site aynı uygulamadan açılır (src/proxy.ts alan adına bakıp /attipas-site sayfalarını verir).
#   attipas.com.tr      → uygulama (127.0.0.1:3000); eski WordPress bot adresleri → 410
#   www.attipas.com.tr  → kalıcı olarak attipas.com.tr (eski sitenin asıl adresi kökte)
# E-POSTA: mail.attipas.com.tr ayrı kayıt, eski sunucuda (84.247.132.22) kalır — DNS'te yalnız @ ve www değişir.
# Neden DNS'ten sonra: Caddy blok eklenince sertifika ister; DNS eski sunucudaysa istek düşer.
# Güvenli: yedek alır, "caddy validate" geçmezse geri koyar. Kullanım:  bash scripts/attipas-caddy.sh   (FORCE=1 DNS kontrolünü atlar)
set -euo pipefail
CF=/etc/caddy/Caddyfile
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NEW_IP=169.58.225.68

[ -f "$CF" ] || { echo "✗ $CF bulunamadı"; exit 1; }
if grep -qE '^attipas\.com\.tr[[:space:]]*\{' "$CF"; then echo "✓ attipas.com.tr zaten tanımlı — bir şey yapılmadı."; exit 0; fi

# DNS: alan adının kendi ad sunucusuna sor (sunucu önbelleği eski IP'yi bir süre tutabilir)
NOW_IP=""
if command -v dig >/dev/null; then
  for ns in p1.hosting.com.tr p2.hosting.com.tr; do NOW_IP=$(dig +short +time=3 +tries=1 @"$ns" attipas.com.tr A 2>/dev/null | grep -E '^[0-9.]+$' | head -1); [ -n "$NOW_IP" ] && break; done
fi
[ -n "$NOW_IP" ] || NOW_IP=$(getent ahostsv4 attipas.com.tr 2>/dev/null | awk 'NR==1{print $1}')
if [ "$NOW_IP" != "$NEW_IP" ] && [ "${FORCE:-}" != "1" ]; then
  echo "⚠ attipas.com.tr hâlâ $NOW_IP görünüyor (beklenen $NEW_IP)."
  echo "  DNS panelinde (hosting.com.tr) yalnız @ ve www A kaydını $NEW_IP yap; mail kaydına DOKUNMA. Birkaç dakika sonra yeniden çalıştır."
  exit 1
fi

BACKUP="$CF.bak-$(date +%Y%m%d-%H%M%S)"
cp "$CF" "$BACKUP"
echo "▸ Yedek: $BACKUP"

cat >> "$CF" <<EOF

# ── ATTIPAS VİTRİN (scripts/attipas-caddy.sh, $(date +%Y-%m-%d)) ──
attipas.com.tr {
	@wpbot path /xmlrpc.php /wp-login.php /wp-admin /wp-admin/* /wp-json /wp-json/* /wp-content/* /wp-includes/*
	respond @wpbot 410

	reverse_proxy 127.0.0.1:3000

	handle_errors {
		@down expression \`{err.status_code} in [502, 503, 504]\`
		handle @down {
			root * $APP_DIR/maintenance
			rewrite * /index.html
			header Cache-Control "no-store"
			header Retry-After "10"
			file_server {
				status 503
			}
		}
	}
}

www.attipas.com.tr {
	redir https://attipas.com.tr{uri} permanent
}
EOF

if caddy validate --config "$CF" --adapter caddyfile >/tmp/caddy-validate.log 2>&1; then
  systemctl reload caddy
  echo "✓ Caddy güncellendi. Sertifika 1–2 dakikada gelir; kontrol:"
  echo "  curl -sI https://attipas.com.tr | head -3"
else
  cp "$BACKUP" "$CF"
  echo "✗ Caddy ayarı doğrulanamadı, eski ayar geri yüklendi. Hata:"
  tail -5 /tmp/caddy-validate.log
  exit 1
fi
