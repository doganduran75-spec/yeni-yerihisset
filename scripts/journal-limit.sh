#!/usr/bin/env bash
# YeriHisset — SİSTEM GÜNLÜĞÜ SINIRI (kullanıcı 2026-12-02): günlük kurulumdan beri sınırsız birikiyordu (3,5 ay, 1,5 GB).
#   - 3 aydan eski kayıt kendiliğinden silinir (MaxRetentionSec), parça 100 MB (silme parça parça), üst sınır 2 GB
#     (saldırı günlüğü şişirirse diski doldurmasın).
#   - Bir kerelik: 30 günden eski kayıtlar şimdi silinir (kullanıcı kararı). Sonra 3 aya kadar birikir, daha eskisi silinir.
# Kim okuyor: server-health.sh (15 dk'da bir, yeni SSH girişi), server-audit.sh (son 30 gün SSH girişleri) — 30 gün korunur.
# Ayar dosyası gece yedeğine girer (db-backup.sh CFG_PATHS).
#
# Kullanım:  bash /opt/yerihisset-app/scripts/journal-limit.sh
# Geri alma: rm /etc/systemd/journald.conf.d/00-yerihisset.conf && systemctl restart systemd-journald
set -uo pipefail
[ "$(id -u)" = 0 ] || { echo "root olarak çalıştırılmalı"; exit 1; }
CONF=/etc/systemd/journald.conf.d/00-yerihisset.conf

echo "▸ önce: $(journalctl --disk-usage 2>/dev/null | grep -oE '[0-9.]+[KMG]') · en eski kayıt $(journalctl -q --no-pager -o short-iso 2>/dev/null | head -1 | cut -c1-10)"
mkdir -p /etc/systemd/journald.conf.d
cat > "$CONF" <<'CONF'
# YeriHisset 2026-12-02 (scripts/journal-limit.sh): 3 ay sakla, 100 MB parça, en çok 2 GB
[Journal]
MaxRetentionSec=3month
SystemMaxFileSize=100M
SystemMaxUse=2G
CONF
systemctl restart systemd-journald || { echo "✗ günlük servisi yeniden başlamadı — ayar geri alınıyor"; rm -f "$CONF"; systemctl restart systemd-journald; exit 1; }
journalctl --rotate >/dev/null 2>&1
journalctl --vacuum-time=30d 2>&1 | tail -1
echo "▸ sonra: $(journalctl --disk-usage 2>/dev/null | grep -oE '[0-9.]+[KMG]') · en eski kayıt $(journalctl -q --no-pager -o short-iso 2>/dev/null | head -1 | cut -c1-10)"
systemctl is-active --quiet systemd-journald && echo "✓ günlük çalışıyor; ayar: $CONF" || echo "✗ günlük servisi çalışmıyor"
