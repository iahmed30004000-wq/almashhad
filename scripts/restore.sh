#!/bin/sh
# استرجاع نسخة: restore.sh <ملف.dump> <TARGET_DATABASE_URL>
# بيمسح الجداول الموجودة بالهدف ويرجّعها من النسخة. أي هدف اسمه ما فيه scratch (أو ما بنتهي بـ _test) لازم CONFIRM=yes بالبيئة.
set -eu
FILE="${1:?اسم ملف النسخة}"
TARGET="${2:?رابط القاعدة الهدف}"
[ -f "$FILE" ] || { echo "الملف مش موجود: $FILE" >&2; exit 1; }
NAME="${TARGET##*/}"; NAME="${NAME%%\?*}"
case "$NAME" in
  *scratch*|*_test) ;;   # قواعد تجريبية: بدون تأكيد
  *) if [ "${CONFIRM:-}" != "yes" ]; then echo "الهدف \"$NAME\" مش قاعدة تجريبية (اسمها لازم فيه scratch). اكتب CONFIRM=yes إذا متأكد إنها الحيّة." >&2; exit 1; fi ;;
esac
pg_restore --list "$FILE" >/dev/null
pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error --dbname="$TARGET" "$FILE"
echo "restore ok: $FILE"
