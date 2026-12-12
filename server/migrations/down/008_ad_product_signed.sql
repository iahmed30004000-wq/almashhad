-- تراجع 008 (يدوي): بيرجّع القيدين. NOT VALID: الصفوف السالبة الموجودة ما بتمنع التراجع (الجديدة بس بتنفحص).
BEGIN;
ALTER TABLE ad_product ADD CONSTRAINT ad_product_break_even_usd_check CHECK (break_even_usd IS NULL OR break_even_usd >= 0) NOT VALID;
ALTER TABLE ad_product ADD CONSTRAINT ad_product_target_order_cost_usd_check CHECK (target_order_cost_usd IS NULL OR target_order_cost_usd >= 0) NOT VALID;
DELETE FROM schema_migrations WHERE name = '008_ad_product_signed.sql';
COMMIT;
