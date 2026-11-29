#!/usr/bin/env bash
# CRON_SECRET YENİLEME (canlı öncesi — docs/GUVENLIK-TURU-2026-10.md "Senden 1"; iş: c-cron-secret-log).
# Eski şifre sohbette ve sistem günlüğünde (journalctl -u cron: her dakika curl -H "x-cron-secret: …") görünmüştü.
#   1) Yeni rastgele şifre üretir (EKRANA YAZMAZ).
#   2) root crontab'daki  -H "x-cron-secret: …"  başlıklarını  -H @/root/.yh-cron-header  yapar
#      (şifre artık komut satırında değil, yalnız root'un okuyabildiği dosyada → günlüğe düşmez).
#   3) .env.local'daki CRON_SECRET'ı değiştirir, siteyi yeniden yükler (pm2), bir cron ucunu yeni şifreyle dener.
# Yedek: .env.local.bak-<zaman> ve /root/crontab.bak-<zaman>. Tekrar çalıştırılabilir (her seferinde yeni şifre).
# Kullanım (sunucuda, root):  cd /opt/yerihisset-app && bash scripts/cron-secret-rotate.sh
set -euo pipefail
cd "$(dirname "$0")/.."
F=.env.local
HDR=/root/.yh-cron-header
[ -f "$F" ] || { echo "✗ $F bulunamadı"; exit 1; }
command -v openssl >/dev/null || { echo "✗ openssl yok"; exit 1; }
TS=$(date +%Y%m%d-%H%M%S)
umask 077

# Önce crontab'ı dönüştür ve denetle — sorun varsa HİÇBİR ŞEY değişmeden dur
CT=$(mktemp); trap 'rm -f "$CT" "$CT.new"' EXIT
crontab -l > "$CT" 2>/dev/null || true
HDR="$HDR" perl -pe 's{(?:-H|--header)\s*(["\x27])x-cron-secret:[^"\x27]*\1}{-H \@$ENV{HDR}}gi' "$CT" > "$CT.new"
if grep -qi 'x-cron-secret' "$CT.new"; then
  echo "✗ crontab'da dönüştürülemeyen şifre satırı kaldı — hiçbir şey değiştirilmedi. Satırlar (şifresiz):"
  grep -ni 'x-cron-secret' "$CT.new" | sed -E 's/(x-cron-secret:)[[:space:]]*[^"\x27 ]*/\1 ***/I'
  exit 1
fi
N=$(grep -c -- "@$HDR" "$CT.new" || true)
echo "▸ crontab: $N cron satırı şifre dosyasını kullanacak"

# Yedekler
cp "$F" "$F.bak-$TS"
cp "$CT" "/root/crontab.bak-$TS"

# Yeni şifre → başlık dosyası + .env.local (ekrana yazılmaz)
NEW=$(openssl rand -hex 32)
printf 'x-cron-secret: %s\n' "$NEW" > "$HDR"
chmod 600 "$HDR"
if grep -q '^CRON_SECRET=' "$F"; then sed -i "s#^CRON_SECRET=.*#CRON_SECRET=$NEW#" "$F"; else echo "CRON_SECRET=$NEW" >> "$F"; fi
unset NEW
crontab "$CT.new"
echo "✓ şifre yenilendi (.env.local + $HDR, yalnız root okuyabilir)"

# Site yeni şifreyle yeniden başlasın
pm2 reload ecosystem.config.js --update-env >/dev/null
pm2 save >/dev/null
echo "▸ site yeniden yüklendi, deneniyor…"

# Deneme: yanlış şifre 401, yeni şifre kabul
OK=""
for i in $(seq 1 30); do
  C=$(curl -s -o /dev/null -w '%{http_code}' -m 60 -X POST -H @"$HDR" http://127.0.0.1:3000/api/cron/server-health || echo 000)
  if [ "$C" != "000" ] && [ "$C" != "401" ] && [ "$C" != "502" ] && [ "$C" != "503" ]; then OK=$C; break; fi
  sleep 2
done
W=$(curl -s -o /dev/null -w '%{http_code}' -m 30 -X POST -H "x-cron-secret: yanlis" http://127.0.0.1:3000/api/cron/server-health || echo 000)
if [ -n "$OK" ] && [ "$W" = "401" ]; then
  echo "✓ TAMAM — yeni şifre çalışıyor (HTTP $OK), yanlış şifre reddediliyor (HTTP $W)"
else
  echo "✗ deneme başarısız (yeni şifre: ${OK:-cevap yok}, yanlış şifre: $W). Geri almak için:"
  echo "   cp $F.bak-$TS $F && crontab /root/crontab.bak-$TS && pm2 reload ecosystem.config.js --update-env"
  exit 1
fi
