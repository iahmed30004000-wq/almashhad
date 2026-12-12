-- اسم القطعة بالبنك (قرار أحمد 23:13: شغلة «تصنيف وتسمية» بتحط نوع القطعة واسمها). عمود واحد اختياري، إضافة بس.
-- التراجع: server/migrations/down/010_piece_name.sql
ALTER TABLE piece ADD COLUMN name text CHECK (name IS NULL OR length(name) BETWEEN 1 AND 120);
