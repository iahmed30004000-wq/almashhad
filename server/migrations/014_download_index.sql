-- حالة تنزيل الروابط (ح4): فهرس لآخر شغلة `download` لكل رابط (payload.source) عشان القراءة كل 15 ثانية ما تفرز كل التاريخ.
-- إضافة فهرس بس. التراجع: server/migrations/down/014_download_index.sql
CREATE INDEX job_download_src_idx ON job ((payload->>'source'), put_at DESC, id DESC) WHERE type = 'download';
