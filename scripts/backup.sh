#!/bin/sh
# نسخة احتياطية وحدة من قاعدة «المشهد»: pg_dump بصيغة custom، بتنفحص (pg_restore --list) قبل ما تنحسب نسخة،
# وبتنمسح النسخ الأقدم من BACKUP_KEEP_DAYS. بيقرأ DATABASE_URL؛ ما بيطبع كلمة السر.
set -eu
umask 077
: "${DATABASE_URL:?DATABASE_URL ناقص}"
DIR="${BACKUP_DIR:-/backups}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
mkdir -p "$DIR"
chmod 700 "$DIR" 2>/dev/null || true
STAMP="$(date -u +%Y%m%d-%H%M%S)"
TMP="$DIR/.mashhad-$STAMP.partial"
OUT="$DIR/mashhad-$STAMP.dump"
trap 'rm -f "$TMP"' EXIT
pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" --file="$TMP"
pg_restore --list "$TMP" >/dev/null   # لو الملف تالف هون بتوقف
mv "$TMP" "$OUT"
chmod 600 "$OUT"
find "$DIR" -maxdepth 1 -name 'mashhad-*.dump' -mtime "+$KEEP" -delete
echo "$(date -u +%FT%TZ) $OUT $(wc -c <"$OUT")" >"$DIR/last-backup.txt"
echo "backup ok: $OUT"
