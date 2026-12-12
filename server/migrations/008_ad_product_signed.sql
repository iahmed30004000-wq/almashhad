-- نقطة التعادل والكلفة المستهدفة ممكن تطلع سالبة (منتج هامشه سالب): الباب بيرجّعها صح، فالقيد «>= 0» بيرفض رد سليم.
-- تخفيف قيد بس (ما في بيانات بتنمسح ولا جدول بيتغيّر شكله).
ALTER TABLE ad_product DROP CONSTRAINT IF EXISTS ad_product_break_even_usd_check;
ALTER TABLE ad_product DROP CONSTRAINT IF EXISTS ad_product_target_order_cost_usd_check;
