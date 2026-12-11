// أوامر إدارة من داخل الحاوية (مش من الإنترنت):
//   node server/cli.mjs owner:set <email>     كلمة السر بتنقرأ من stdin (سطر واحد) — ما بتنكتب بأمر ولا بملف
//   node server/cli.mjs migrate               بيشغّل الترحيلات
import { loadConfig } from './config.mjs';
import { createPool, migrate } from './db.mjs';
import { createAuth } from './auth.mjs';

const [cmd, ...args] = process.argv.slice(2);

async function readLine() {
  let buf = '';
  for await (const c of process.stdin) buf += c;
  return buf.split(/\r?\n/)[0];
}

const config = loadConfig({ ...process.env, NODE_ENV: 'production' });
if (!config) {
  console.error('DATABASE_URL وAUTH_SECRET لازم يكونوا مضبوطين');
  process.exit(1);
}
const pool = createPool(config.databaseUrl);
try {
  const applied = await migrate(pool);
  if (cmd === 'migrate') console.log(applied.length ? `تمّت: ${applied.join(', ')}` : 'ما في ترحيلات جديدة');
  else if (cmd === 'owner:set') {
    if (!args[0]) throw new Error('اكتب الإيميل: owner:set <email>');
    const r = await createAuth({ pool, config }).setOwner(args[0], await readLine());
    console.log(r.created ? 'انعمل حساب المالك' : 'تغيّرت كلمة السر وانقفلت كل الجلسات');
  } else throw new Error('أمر غير معروف. المتاح: migrate، owner:set <email>');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
