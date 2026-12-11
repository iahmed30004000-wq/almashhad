// أوامر إدارة من داخل الحاوية (مش من الإنترنت):
//   node server/cli.mjs owner:set <email>     كلمة السر بتنقرأ من stdin (سطر واحد) — ما بتنكتب بأمر ولا بملف
//   node server/cli.mjs migrate               بيشغّل الترحيلات
import { loadConfig } from './config.mjs';
import { createPool, migrate } from './db.mjs';
import { createAuth } from './auth.mjs';

const [cmd, ...args] = process.argv.slice(2);

/** من الأنبوب: سطر واحد. من الطرفية: بدون صدى (الحروف ما بتظهر) وبنسأل مرتين. */
async function readLine() {
  if (process.stdin.isTTY) {
    const ask = (q) =>
      new Promise((resolve) => {
        process.stdout.write(q);
        let v = '';
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.setEncoding('utf8');
        const on = (ch) => {
          for (const c of ch) {
            if (c === '\r' || c === '\n' || c === '\u0004') {
              process.stdin.setRawMode(false);
              process.stdin.pause();
              process.stdin.off('data', on);
              process.stdout.write('\n');
              return resolve(v);
            }
            if (c === '\u0003') process.exit(130);
            if (c === '\u007f') v = v.slice(0, -1);
            else v += c;
          }
        };
        process.stdin.on('data', on);
      });
    const a = await ask('كلمة السر: ');
    if (a !== (await ask('كرّرها: '))) throw new Error('الكلمتين مش متطابقتين');
    return a;
  }
  let buf = '';
  for await (const c of process.stdin) buf += c;
  return buf.split(/\r?\n/)[0];
}

let pool;
try {
  const config = loadConfig({ ...process.env, NODE_ENV: 'production' });
  if (!config) throw new Error('DATABASE_URL وAUTH_SECRET لازم يكونوا مضبوطين');
  pool = createPool(config.databaseUrl);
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
  await pool?.end();
}
