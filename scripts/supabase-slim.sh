#!/usr/bin/env bash
# YeriHisset — KAYNAK TASARRUFU (kullanıcı 2026-12-02, kaynak taraması sonrası onaylı):
#   1) Sitenin kullanmadığı Supabase servisleri kapatılır: studio (web ekranı, kullanıcı kullanmıyor) + meta (yalnız
#      studio için), realtime (canlı güncelleme — kodda yok), supavisor (bağlantı havuzu — kod / betikler 6543'e
#      bağlanmıyor), functions (sunucu fonksiyonu — kodda yok). Ölçülen: ~490 MB bellek + boşta ~%7 işlemci, ayrıca
#      realtime / pooler veritabanına sürekli NOTIFY atıyordu.
#   2) Site (pm2) 4 kopya yerine 2 kopya (her biri ~300 MB; trafik az). ecosystem.config.js de 2.
#
# Mevcut docker-compose.override.yml'e DOKUNULMAZ: ayrı docker-compose.slim.yml yazılır, .env'deki COMPOSE_FILE'a
# eklenir (servisler "kapali" profiline alınır; api-gw'nin studio bağımlılığı kaldırılır). Önce .env yedeği,
# `docker compose config -q` doğrulaması; sonra önce / sonra bellek, site sağlık kontrolü, regresyon.
# Uygularken Supabase API'de birkaç saniye – 30 sn kesinti olabilir → sessiz saatte çalıştır.
#
# Kullanım:   bash /opt/yerihisset-app/scripts/supabase-slim.sh
# Geri alma:  bash /opt/yerihisset-app/scripts/supabase-slim.sh --geri-al

set -uo pipefail
SB=/opt/yerihisset-supabase
APP=/opt/yerihisset-app
SLIM=docker-compose.slim.yml
OFF="studio meta realtime supavisor functions"
cd "$SB" || { echo "✗ $SB yok"; exit 1; }

mem() { # kullanılan RAM (MB) + Supabase konteynerlerinin toplamı (MB) + site süreçleri (MB)
  local used sb site
  used=$(free -m | awk '/^Mem:/{print $3}')
  sb=$(docker stats --no-stream --format '{{.MemUsage}}' | awk '{v=$1; u=v; gsub(/[0-9.]/,"",u); gsub(/[A-Za-z]/,"",v);
        if (u=="GiB") v*=1024; else if (u=="KiB") v/=1024; s+=v} END {printf "%d", s}')
  site=$(pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const a=JSON.parse(s);console.log(a.length+" kopya "+Math.round(a.reduce((x,p)=>x+p.monit.memory,0)/1048576))}catch{console.log("?")}})')
  echo "kullanılan RAM ${used} MB · Supabase ${sb} MB ($(docker ps -q | wc -l) konteyner) · site ${site} MB · yük $(cut -d' ' -f1-3 /proc/loadavg)"
}
health() {
  local i
  for i in $(seq 1 30); do
    curl -sf -m 6 http://127.0.0.1:3000/api/health | grep -q '"ok":true' && { echo "  ✓ site + veritabanı yanıt veriyor"; return 0; }
    sleep 2
  done
  echo "  ✗ site sağlık kontrolü 60 sn içinde geçmedi"; return 1
}

if [ "${1:-}" = "--geri-al" ]; then
  B=$(ls -t .env.bak-slim-* 2>/dev/null | head -1)
  [ -n "$B" ] || { echo "✗ .env.bak-slim-* yedeği yok"; exit 1; }
  echo "▸ geri alınıyor: $B → .env"
  cp "$B" .env
  docker compose config -q || { echo "✗ compose ayarı geçersiz — elle bak"; exit 1; }
  docker compose up -d
  pm2 scale yerihisset 4 && pm2 save
  health
  echo "▸ sonra: $(mem)"
  echo "Not: ecosystem.config.js depoda 2 kopya — kalıcı geri dönüş için Claude'a söyle."
  exit 0
fi

grep -qE '^COMPOSE_FILE=' .env || { echo "✗ .env'de COMPOSE_FILE yok — hiçbir şey değiştirilmedi"; exit 1; }
echo "▸ önce: $(mem)"
TS=$(date +%Y%m%d-%H%M%S)
cp .env ".env.bak-slim-$TS"
echo "  yedek: $SB/.env.bak-slim-$TS"

cat > "$SLIM" <<'YML'
# 2026-12-02 kaynak tasarrufu (scripts/supabase-slim.sh): sitenin kullanmadığı servisler "kapali" profilinde →
# `docker compose up -d` onları açmaz. Geri: bash /opt/yerihisset-app/scripts/supabase-slim.sh --geri-al
# (ya da COMPOSE_FILE'dan bu dosyayı çıkarıp docker compose up -d). Studio'ya bir kez gerekirse:
#   docker compose --profile kapali up -d studio meta
services:
  studio:    { profiles: ["kapali"] }
  meta:      { profiles: ["kapali"] }
  realtime:  { profiles: ["kapali"] }
  supavisor: { profiles: ["kapali"] }
  functions: { profiles: ["kapali"] }
  api-gw:
    depends_on: !reset {}
YML

if ! grep -qE "^COMPOSE_FILE=.*$SLIM" .env; then
  sed "s#^\(COMPOSE_FILE=.*\)\$#\1:$SLIM#" .env > .env.tmp-slim && cat .env.tmp-slim > .env && rm -f .env.tmp-slim
fi
grep -E '^COMPOSE_FILE=' .env | sed 's/^/  /'

if ! docker compose config -q; then
  echo "✗ compose ayarı geçersiz — geri alınıyor, hiçbir servis değişmedi"
  cp ".env.bak-slim-$TS" .env; rm -f "$SLIM"; exit 1
fi
echo "  ✓ docker compose config -q geçti"

echo "▸ kullanılmayan servisler kapatılıyor: $OFF"
docker compose --profile kapali rm -sf $OFF
docker compose up -d
echo "▸ site 2 kopyaya iniyor (sırayla, kesintisiz)"
pm2 scale yerihisset 2 && pm2 save

if ! health; then
  echo "✗ sorun var → otomatik geri alınıyor"
  bash "$APP/scripts/supabase-slim.sh" --geri-al
  exit 1
fi
sleep 20
echo "▸ sonra: $(mem)"
docker ps --format '  {{.Names}} | {{.Status}}' | sort

echo
echo "▸ regresyon (~1 dk)"
cd "$APP" && nice -n 10 node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/regression.mjs || true
echo
echo "Geri almak gerekirse: bash $APP/scripts/supabase-slim.sh --geri-al"
