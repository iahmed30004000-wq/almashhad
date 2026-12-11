#!/bin/sh
# الفحص الكامل: نسخة ← استرجاع على قاعدة فاضية ← مقارنة المحتوى. للـCI ولليد. بيحتاج DATABASE_URL (مع الصلاحية) وSCRATCH_DATABASE_URL (فاضية).
set -eu
: "${DATABASE_URL:?}" "${SCRATCH_DATABASE_URL:?}"
D="$(mktemp -d)"
trap 'rm -rf "$D"' EXIT
BACKUP_DIR="$D" sh "$(dirname "$0")/backup.sh"
F="$(ls "$D"/mashhad-*.dump | head -n1)"
sh "$(dirname "$0")/restore.sh" "$F" "$SCRATCH_DATABASE_URL"
Q="SELECT (SELECT count(*) FROM users)||'/'||(SELECT count(*) FROM schema_migrations)||'/'||coalesce((SELECT md5(string_agg(email||password_hash||session_ver, ',' ORDER BY email)) FROM users),'')"
A="$(psql -Atc "$Q" "$DATABASE_URL")"
B="$(psql -Atc "$Q" "$SCRATCH_DATABASE_URL")"
echo "live:    $A"
echo "restored: $B"
[ "$A" = "$B" ] && echo "backup-check ok" || { echo "المحتوى مختلف بعد الاسترجاع" >&2; exit 1; }
