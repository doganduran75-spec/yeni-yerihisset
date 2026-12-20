#!/usr/bin/env bash
# DODURA VİTRİN — CADDY: dodura.com + www bloklarını ekler (bir kez; DNS yeni sunucuyu gösterdikten SONRA).
# Site aynı uygulamadan açılır (src/proxy.ts alan adına bakıp /dodura-site sayfalarını verir). Kopya: scripts/attipas-caddy.sh
#   dodura.com      → uygulama (127.0.0.1:3000); eski WordPress / bot adresleri → 410
#   www.dodura.com  → kalıcı olarak dodura.com (eski sitenin asıl adresi kökte)
# DNS: gkg.net (ns3/ns4.gkg.net). MX kaydına (park01.gkg.net) DOKUNMA — DNS'te yalnız @ ve www A kaydı değişir.
# Neden DNS'ten sonra: Caddy blok eklenince sertifika ister; DNS eski sunucudaysa istek düşer.
# Güvenli: yedek alır, "caddy validate" geçmezse geri koyar. Kullanım:  bash scripts/dodura-caddy.sh   (FORCE=1 DNS kontrolünü atlar)
set -euo pipefail
CF=/etc/caddy/Caddyfile
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NEW_IP=169.58.225.68

[ -f "$CF" ] || { echo "✗ $CF bulunamadı"; exit 1; }
if grep -qE '^dodura\.com[[:space:]]*\{' "$CF"; then echo "✓ dodura.com zaten tanımlı — bir şey yapılmadı."; exit 0; fi

# DNS: alan adının kendi ad sunucusuna sor (sunucu önbelleği eski IP'yi bir süre tutabilir)
NOW_IP=""
if command -v dig >/dev/null; then
  for ns in ns3.gkg.net ns4.gkg.net; do NOW_IP=$(dig +short +time=3 +tries=1 @"$ns" dodura.com A 2>/dev/null | grep -E '^[0-9.]+$' | head -1); [ -n "$NOW_IP" ] && break; done
fi
[ -n "$NOW_IP" ] || NOW_IP=$(getent ahostsv4 dodura.com 2>/dev/null | awk 'NR==1{print $1}')
if [ "$NOW_IP" != "$NEW_IP" ] && [ "${FORCE:-}" != "1" ]; then
  echo "⚠ dodura.com hâlâ $NOW_IP görünüyor (beklenen $NEW_IP)."
  echo "  DNS panelinde (gkg.net) yalnız @ ve www A kaydını $NEW_IP yap; mail kaydına DOKUNMA. Birkaç dakika sonra yeniden çalıştır."
  exit 1
fi

BACKUP="$CF.bak-$(date +%Y%m%d-%H%M%S)"
cp "$CF" "$BACKUP"
echo "▸ Yedek: $BACKUP"

cat >> "$CF" <<EOF

# ── DODURA VİTRİN (scripts/dodura-caddy.sh, $(date +%Y-%m-%d)) ──
dodura.com {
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

www.dodura.com {
	redir https://dodura.com{uri} permanent
}
EOF

if caddy validate --config "$CF" --adapter caddyfile >/tmp/caddy-validate.log 2>&1; then
  systemctl reload caddy
  echo "✓ Caddy güncellendi. Sertifika 1–2 dakikada gelir; kontrol:"
  echo "  curl -sI https://dodura.com | head -3"
else
  cp "$BACKUP" "$CF"
  echo "✗ Caddy ayarı doğrulanamadı, eski ayar geri yüklendi. Hata:"
  tail -5 /tmp/caddy-validate.log
  exit 1
fi
