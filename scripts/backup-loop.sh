#!/bin/sh
# حلقة الحاوية: نسخة كل ليلة الساعة BACKUP_HOUR (بتوقيت TZ، الافتراضي 3 فجراً)، ونسخة فورية لو آخر نسخة أقدم من 26 ساعة.
set -u
DIR="${BACKUP_DIR:-/backups}"
HOUR="$(printf '%02d' "$(( 10#${BACKUP_HOUR:-3} ))")"   # 3 و03 نفس الشي
mkdir -p "$DIR"
fresh() { [ -n "$(find "$DIR" -maxdepth 1 -name 'mashhad-*.dump' -mmin -1560 2>/dev/null | head -n1)" ]; }
fresh || sh /app/backup.sh || echo "backup FAILED" >&2
LAST=""
while true; do
  if [ "$(date +%H)" = "$HOUR" ] && [ "$(date +%F)" != "$LAST" ]; then
    if sh /app/backup.sh; then LAST="$(date +%F)"; else echo "backup FAILED" >&2; fi
  fi
  sleep 300
done
