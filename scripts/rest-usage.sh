#!/usr/bin/env bash
# VERİTABANI İSTEK DAĞILIMI (SALT OKUNUR) — iş listesi c-rest-istek-sayisi (2026-12-02: 24 saatte ~120 bin /rest/v1 isteği,
# trafiğe göre fazla). Envoy (Supabase API kapısı) erişim kaydının son N satırından: süre, dakikalık hız, tablo / RPC başına
# sayı, sunucunun kendi istekleri ↔ dışarıdan (tarayıcı) gelenler, en çok isteyen tarayıcı kimlikleri.
# Sorgu parametreleri (?...) yazdırılmaz (e-posta vb. içerebilir). Hiçbir şeyi değiştirmez.
#
# Kullanım:  bash scripts/rest-usage.sh            (son 200 bin satır)
#            bash scripts/rest-usage.sh 400000     (daha geniş pencere)
set -uo pipefail
N="${1:-200000}"
C="$(docker ps --format '{{.Names}}' | grep -E 'envoy|api-gw|kong' | head -1)"
[ -z "$C" ] && { echo "Envoy konteyneri bulunamadı (docker ps)"; exit 1; }
SELF_IPS="$(hostname -I 2>/dev/null) 127.0.0.1"
TMP="$(mktemp)"; trap 'rm -f "$TMP"' EXIT
# `--since` büyük kayıtta takılıyor → --tail (new-server-infra notu)
docker logs --tail "$N" "$C" 2>&1 | grep -E '"(GET|POST|PATCH|PUT|DELETE|HEAD) /rest/v1/' > "$TMP"
TOTAL=$(wc -l < "$TMP")
[ "$TOTAL" -eq 0 ] && { echo "Kayıtta /rest/v1 isteği yok (konteyner: $C)"; exit 0; }
FIRST=$(head -1 "$TMP" | grep -oE '\[[^]]+\]' | head -1); LAST=$(tail -1 "$TMP" | grep -oE '\[[^]]+\]' | head -1)
echo "== Konteyner: $C · /rest/v1 isteği: $TOTAL · ilk $FIRST · son $LAST"
PYTHONIOENCODING=utf-8 python3 - "$TMP" "$SELF_IPS" <<'PY'
import sys, re, collections, datetime
path, selfips = sys.argv[1], set(sys.argv[2].split())
rx = re.compile(r'^(\S+) .*?\[([^\]]+)\] "(\w+) (/rest/v1/[^ ?"]*)')
by_ep, by_src, by_ua, by_min = collections.Counter(), collections.Counter(), collections.Counter(), collections.Counter()
ts = []
for line in open(path, errors="replace"):
    m = rx.search(line)
    if not m: continue
    ip, t, meth, ep = m.groups()
    ep = re.sub(r'/[0-9a-f-]{36}', '/<id>', ep)
    own = ip in selfips or ip.startswith(("172.", "10.", "192.168."))
    src = "sunucu" if own else "dışarı"
    by_ep[(src, meth, ep)] += 1; by_src[src] += 1
    q = line.split('"')
    ua = q[5] if len(q) > 5 else "?"
    ua = "node/sunucu" if ("node" in ua.lower() or "undici" in ua.lower()) else ("tarayıcı" if "mozilla" in ua.lower() else ua[:40])
    by_ua[ua] += 1
    try:
        d = datetime.datetime.strptime(t.split()[0], "%d/%b/%Y:%H:%M:%S"); ts.append(d); by_min[d.strftime("%H")] += 1
    except Exception: pass
if ts:
    span = max((max(ts) - min(ts)).total_seconds() / 60, 1)
    print(f"== Süre {span/60:.1f} saat · dakikada ortalama {sum(by_src.values())/span:.0f} istek · günlüğe çevrilmiş ~{sum(by_src.values())/span*1440:,.0f}")
print("== Kaynak:", ", ".join(f"{k} {v} (%{v*100//max(sum(by_src.values()),1)})" for k, v in by_src.most_common()))
print("== Tarayıcı kimliği:", ", ".join(f"{k} {v}" for k, v in by_ua.most_common(6)))
print("== En çok istenen 35 (kaynak · yöntem · tablo/RPC · sayı · %):")
tot = sum(by_ep.values())
for (src, meth, ep), n in by_ep.most_common(35):
    print(f"  {src:7} {meth:6} {ep:55} {n:7}  %{n*100/tot:.1f}")
print("== Saate göre (sunucu saati):", " ".join(f"{h}:{by_min[h]}" for h in sorted(by_min)))
PY
