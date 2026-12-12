#!/bin/sh
# الفحص الكامل: نسخة ← استرجاع على قاعدة فاضية ← مقارنة المحتوى. للـCI ولليد. بيحتاج DATABASE_URL (مع الصلاحية) وSCRATCH_DATABASE_URL (فاضية).
set -eu
: "${DATABASE_URL:?}" "${SCRATCH_DATABASE_URL:?}"
D="$(mktemp -d)"
trap 'rm -rf "$D"' EXIT
BACKUP_DIR="$D" sh "$(dirname "$0")/backup.sh"
F="$(ls "$D"/mashhad-*.dump | head -n1)"
sh "$(dirname "$0")/restore.sh" "$F" "$SCRATCH_DATABASE_URL"
Q="SELECT (SELECT count(*) FROM users)||'/'||(SELECT count(*) FROM schema_migrations)||'/'||(SELECT count(*) FROM settings)||'/'||(SELECT count(*) FROM api_tokens)||'/'||(SELECT count(*) FROM events)||'/'||(SELECT count(*) FROM product)||'/'||(SELECT count(*) FROM source_account)||'/'||(SELECT count(*) FROM link)||'/'||(SELECT count(*) FROM video)||'/'||(SELECT count(*) FROM video_ad)||'/'||(SELECT count(*) FROM import_run)||'/'||(SELECT count(*) FROM ad_day)||'/'||(SELECT count(*) FROM sync_run)||'/'||(SELECT count(*) FROM job)||'/'||(SELECT count(*) FROM piece)||'/'||coalesce((SELECT md5(string_agg(id||type||source||state||drive_url||uses, ',' ORDER BY id)) FROM piece),'')||'/'||coalesce((SELECT md5(string_agg(id||type||status||coalesce(taken_by,'')||coalesce(drive_url,'')||coalesce(result,''), ',' ORDER BY id)) FROM job),'')||'/'||(SELECT count(*) FROM ad_perf)||'/'||(SELECT count(*) FROM ad_product)||'/'||coalesce((SELECT md5(string_agg(ad_id||day::text||coalesce(spend::text,'-')||coalesce(results::text,'-')||orders||confirmed||delivered||collected||coalesce(creative_code,'')||coalesce(video_id::text,''), ',' ORDER BY ad_id, day)) FROM ad_perf),'')||'/'||coalesce((SELECT md5(string_agg(product_code||coalesce(break_even_usd::text,'-'), ',' ORDER BY product_code)) FROM ad_product),'')||'/'||coalesce((SELECT md5(data::text) FROM ad_judge),'')||'/'||coalesce((SELECT md5(string_agg(ad_name||day::text||spend::text||orders||delivered||collected||coalesce(video_id::text,''), ',' ORDER BY ad_name, day)) FROM ad_day),'')||'/'||coalesce((SELECT md5(string_agg(name||ciphertext, ',' ORDER BY name)) FROM vault),'')||'/'||coalesce((SELECT md5(string_agg(code||row_hash, ',' ORDER BY code)) FROM video),'')||'/'||coalesce((SELECT md5(string_agg(seq||platform||coalesce(platform_video_id,'')||canonical_url, ',' ORDER BY seq)) FROM link),'')||'/'||coalesce((SELECT md5(string_agg(email||password_hash||session_ver, ',' ORDER BY email)) FROM users),'')||'/'||coalesce((SELECT md5(string_agg(id||'.'||at||'.'||actor||'.'||verb||'.'||entity_id||'.'||summary, ',' ORDER BY id)) FROM events),'')||'/'||coalesce((SELECT md5(string_agg(key||value::text, ',' ORDER BY key)) FROM settings),'')||'/'||coalesce((SELECT md5(string_agg(id||token_hash||active::text, ',' ORDER BY id)) FROM api_tokens),'')"
A="$(psql -Atc "$Q" "$DATABASE_URL")"
B="$(psql -Atc "$Q" "$SCRATCH_DATABASE_URL")"
echo "live:    $A"
echo "restored: $B"
[ "$A" = "$B" ] && echo "backup-check ok" || { echo "المحتوى مختلف بعد الاسترجاع" >&2; exit 1; }
