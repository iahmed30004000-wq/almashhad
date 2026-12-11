#!/bin/sh
# استرجاع نسخة: restore.sh <ملف.dump> <TARGET_DATABASE_URL>
# بيمسح الجداول الموجودة بالهدف ويرجّعها من النسخة. على القاعدة الحيّة لازم CONFIRM=yes بالبيئة.
set -eu
FILE="${1:?اسم ملف النسخة}"
TARGET="${2:?رابط القاعدة الهدف}"
[ -f "$FILE" ] || { echo "الملف مش موجود: $FILE" >&2; exit 1; }
if [ "$TARGET" = "${DATABASE_URL:-}" ] && [ "${CONFIRM:-}" != "yes" ]; then
  echo "هاي القاعدة الحيّة. اكتب CONFIRM=yes إذا متأكد." >&2
  exit 1
fi
pg_restore --list "$FILE" >/dev/null
pg_restore --clean --if-exists --no-owner --dbname="$TARGET" "$FILE"
echo "restore ok: $FILE"
