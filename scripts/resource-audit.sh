#!/usr/bin/env bash
# YeriHisset — KAYNAK İSRAFI TARAMASI (SALT OKUNUR: hiçbir şeyi değiştirmez, yeniden başlatmaz)
#
# Bellek / işlemci israfı var mı: çekirdek-RAM, API kapısı (Kong/Envoy) işçi sayısı, sağlık kontrolü aralıkları,
# log sınırları ve en büyük loglar, zombi süreçler, genel yük, site (pm2) süreçleri, dakikalık cron işleri,
# açık Supabase servisleri. Çıktı şifre / kişisel veri içermez (cron satırlarında başlık ve anahtarlar maskelenir);
# Claude'a yapıştırılabilir. Deploy bittikten birkaç dakika sonra çalıştır (deploy anı ölçümü bozar).
#
# Kullanım:  bash /opt/yerihisset-app/scripts/resource-audit.sh

set -uo pipefail
SB=/opt/yerihisset-supabase
sec() { echo; echo "── $* ──"; }

echo "== KAYNAK TARAMASI — $(hostname) — $(date '+%F %T %Z') =="

sec "1) Kurulum"
echo "çekirdek: $(nproc) · $(free -m | awk '/^Mem:/{print "RAM " $2 " MB"} /^Swap:/{print "· takas " $2 " MB"}' | tr '\n' ' ')"
echo "açılış: $(uptime -p) · yük: $(cut -d' ' -f1-3 /proc/loadavg)"
echo "Supabase konteynerleri:"
docker ps --format '  {{.Names}} | {{.Image}} | {{.Status}}' | sort
GW=$(docker ps --format '{{.Names}}' | grep -E 'kong|envoy|api-gw' | head -1)
echo "API kapısı: ${GW:-YOK}"

sec "2) API kapısı işçi sayısı"
if [ -n "$GW" ]; then
  echo "süreçler (ad sayı):"
  docker top "$GW" -eo comm 2>/dev/null | tail -n +2 | sort | uniq -c | sed 's/^/  /'
  docker exec "$GW" sh -c 'env' 2>/dev/null | grep -E '^KONG_NGINX_WORKER_PROCESSES=' || echo "  KONG_NGINX_WORKER_PROCESSES: tanımlı değil (Envoy'da geçerli değil)"
  docker inspect --format '  komut: {{join .Config.Cmd " "}}' "$GW" 2>/dev/null | cut -c1-300
fi

sec "3) Sağlık kontrolü aralıkları"
docker inspect --format '  {{.Name}} | {{if .Config.Healthcheck}}{{.Config.Healthcheck.Interval}}{{else}}yok{{end}} | init={{.HostConfig.Init}} | restart={{.HostConfig.RestartPolicy.Name}}' $(docker ps -q) | sed 's#| /#| #' | sort

sec "4) Log sınırı + en büyük loglar"
docker inspect --format '  {{.Name}} | {{.HostConfig.LogConfig.Type}} {{index .HostConfig.LogConfig.Config "max-size"}}×{{index .HostConfig.LogConfig.Config "max-file"}}' $(docker ps -q) | sort
echo "  /etc/docker/daemon.json: $(cat /etc/docker/daemon.json 2>/dev/null | tr -d '\n ' || echo yok)"
echo "en büyük konteyner logları:"
du -sh /var/lib/docker/containers/*/*-json.log* 2>/dev/null | sort -h | tail -5 | while read -r s f; do
  id=$(basename "$(dirname "$f")"); n=$(docker inspect --format '{{.Name}}' "$id" 2>/dev/null || echo "(silinmiş)"); echo "  $s  $n"; done
echo "diğer büyük loglar:"
du -sh /var/log/* /root/.pm2/logs 2>/dev/null | sort -h | tail -5 | sed 's/^/  /'
journalctl --disk-usage 2>/dev/null | sed 's/^/  /'

sec "5) Zombi süreçler"
echo "  toplam: $(ps -eo stat | grep -c '^Z')"
ps -eo stat,ppid,comm | awk '$1 ~ /^Z/ {print $2}' | sort | uniq -c | sort -rn | head -5 | while read -r c p; do
  echo "  $c zombi · ebeveyn: $(ps -o comm= -p "$p" 2>/dev/null)"; done

sec "6) Genel yük"
free -m | sed 's/^/  /'
echo "konteynerler (bellek sırası):"
docker stats --no-stream --format '{{.MemUsage}}|{{.CPUPerc}}|{{.Name}}' | sort -t'|' -k1 -h -r | awk -F'|' '{printf "  %-28s %8s  %s\n", $1, $2, $3}'
echo "en çok işlemci:"
ps -eo pcpu,pmem,rss,comm --sort=-pcpu | head -8 | sed 's/^/  /'
echo "en çok bellek:"
ps -eo rss,pmem,comm --sort=-rss | head -8 | awk 'NR==1{print "  " $0; next} {printf "  %6d MB %5s%%  %s\n", $1/1024, $2, $3}'

sec "6b) Site (pm2)"
if command -v pm2 >/dev/null 2>&1; then
  pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const a=JSON.parse(s);console.log("  süreç sayısı: "+a.length);for(const p of a)console.log(`  ${p.name}#${p.pm_id} ${p.pm2_env.exec_mode} · ${Math.round(p.monit.memory/1048576)} MB · %${p.monit.cpu} · yeniden başlama ${p.pm2_env.restart_time} · açık ${Math.round((Date.now()-p.pm2_env.pm_uptime)/60000)} dk`)}catch(e){console.log("  okunamadı")}})'
fi

sec "7) Zamanlanmış işler"
echo "root crontab (anahtar / başlık maskeli):"
crontab -l 2>/dev/null | grep -vE '^\s*(#|$)' | sed -E 's/(x-cron-secret:)[^"]*/\1***/I; s/(secret|token|key|password)=[^ &"]*/\1=***/Ig' | cut -c1-160 | sed 's/^/  /'
echo "/etc/cron.d:"
for f in /etc/cron.d/*; do grep -vE '^\s*(#|$|SHELL|PATH|MAILTO)' "$f" 2>/dev/null | cut -c1-160 | sed "s#^#  $(basename "$f"): #"; done
echo "veritabanında zamanlanmış iş (pg_cron):"
docker exec supabase-db psql -U postgres -d postgres -Atc "SELECT '  ' || schedule || ' · ' || left(command, 80) FROM cron.job WHERE active" 2>/dev/null || echo "  pg_cron yok / kapalı"
echo "en sık çalışan 8 sorgu (çağrı sayısı · ort. ms):"
docker exec supabase-db psql -U postgres -d postgres -Atc "SELECT '  ' || calls || ' · ' || round(mean_exec_time::numeric, 1) || ' ms · ' || regexp_replace(left(query, 90), '\s+', ' ', 'g') FROM pg_stat_statements ORDER BY calls DESC LIMIT 8" 2>/dev/null || echo "  pg_stat_statements okunamadı"

sec "8) Supabase servisleri"
echo "  override dosyası: $(ls -la $SB/docker-compose.override.yml 2>/dev/null | awk '{print $5 " bayt, " $6 " " $7 " " $8}')"
grep -E '^COMPOSE_FILE=' $SB/.env 2>/dev/null | sed 's/^/  /'
for s in studio realtime functions pooler supavisor analytics vector imgproxy; do
  n=$(docker ps --format '{{.Names}}' | grep -i "$s" | head -1)
  [ -n "$n" ] && echo "  $s: AÇIK ($n · $(docker stats --no-stream --format '{{.MemUsage}} {{.CPUPerc}}' "$n"))" || echo "  $s: kapalı"
done
echo "son 24 saatte API kapısından geçen istek (servise göre):"
if [ -n "$GW" ]; then
  docker logs --tail 200000 "$GW" 2>/dev/null | awk -v d="$(date -d '-24 hours' '+%d/%b/%Y:%H')" '$4 > "["d' 2>/dev/null \
    | grep -oE '"(GET|POST|PATCH|PUT|DELETE|HEAD|OPTIONS) /[a-z0-9-]+/v1' | awk '{print $2}' | sort | uniq -c | sort -rn | head -10 | sed 's/^/  /'
fi

echo; echo "== Tarama bitti (hiçbir şey değiştirilmedi) =="
