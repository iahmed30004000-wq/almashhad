// قاعدة «المشهد» الخاصة فيها: اتصال + تشغيل الترحيلات بالترتيب (جدول schema_migrations).
import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// تقني: رقم القفل الاستشاري لمنع تشغيل ترحيلين بنفس الوقت
const LOCK_ID = 7710001;
const MIGRATIONS = fileURLToPath(new URL('./migrations/', import.meta.url));

export function createPool(databaseUrl) {
  // تقني: حجم التجمّع وأزمنة الاتصال والاستعلام
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 5, connectionTimeoutMillis: 4000, query_timeout: 3000, idleTimeoutMillis: 30000 });
  pool.on('error', (e) => console.error('db idle error', e.code ?? e.message));
  return pool;
}

/** كل ملف .sql بالترتيب، مرّة وحدة، داخل معاملة، وقفل استشاري حتى ما تتصادم نسختين. */
export async function migrate(pool, dir = MIGRATIONS) {
  const all = (await readdir(dir)).filter((f) => f.endsWith('.sql'));
  const bad = all.filter((f) => !/^\d{3}_[a-z0-9_]+\.sql$/.test(f));
  if (bad.length) throw new Error(`اسم ترحيل غلط (لازم NNN_name.sql): ${bad.join(', ')}`);
  const files = all.sort();
  const client = await pool.connect();
  const applied = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = await readFile(join(dir, f), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
        await client.query('COMMIT');
        applied.push(f);
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`الترحيل ${f} فشل: ${e.message}`, { cause: e });
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    client.release();
  }
  return applied;
}
