-- تراجع 017: بيشيل جدول حالة الإنذار والفهرسين (ما في بيانات أصلية بتضيع: الحالة بتنبني من جديد).
DROP INDEX IF EXISTS job_payload_from_idx;
DROP INDEX IF EXISTS job_payload_product_idx;
DROP TABLE IF EXISTS feed_state;
