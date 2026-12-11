// فحص «ما في رقم تجاري بالكود»: أي رقم حرفي بكود الخادم لازم يكون:
//   · من الأرقام المسموحة (0 1 2 10، وأكواد HTTP على سطر فيه status/send/writeHead)، أو
//   · على سطر (أو اللي قبله) فيه تعليق «تقني» أو «وحدة» مع سبب، أو
//   · بملف السجل server/settings.mjs (المكان الوحيد للقيم الافتراضية اللي بيغيّرها أحمد).
// ما بيفحص النصوص ولا التعليقات ولا الـregex. كل مرحلة بتضيف مجلداتها لـ ROOTS.
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const ROOTS = ['server'];
const EXEMPT = new Set(['server/settings.mjs']);
const ALLOWED = new Set(['0', '1', '2', '10']);
const MARK = /(تقني|وحدة)/;
const HTTP = /\b(status|send|writeHead|fail)\b/;

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules') yield* walk(p);
    } else if (/\.mjs$/.test(e.name)) yield p;
  }
}

/** كل سطر: { code: الكود بدون نصوص/تعليقات/regex، note: نص التعليق } */
export function split(src) {
  const lines = [{ code: '', note: '' }];
  let st = 'code';
  let prevSig = '';
  const cur = () => lines[lines.length - 1];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '\n') {
      lines.push({ code: '', note: '' });
      if (st === 'line') st = 'code';
      continue;
    }
    if (st === 'line') cur().note += c;
    else if (st === 'block') {
      cur().note += c;
      if (c === '*' && n === '/') {
        st = 'code';
        i++;
      }
    } else if (st === "'" || st === '"' || st === '`') {
      if (c === '\\') i++;
      else if (c === st) st = 'code';
      else if (st === '`' && c === '$' && n === '{') {
        // ${...} داخل قالب: بنعتبره كود بسيط لحد }
        let d = 1;
        i += 2;
        for (; i < src.length && d; i++) {
          if (src[i] === '{') d++;
          else if (src[i] === '}') d--;
          else if (src[i] === '\n') lines.push({ code: '', note: '' });
          else if (d) cur().code += src[i];
        }
        i--;
      }
    } else if (c === '/' && n === '/') {
      st = 'line';
      i++;
    } else if (c === '/' && n === '*') {
      st = 'block';
      i++;
    }
    else if (c === "'" || c === '"' || c === '`') st = c;
    else if (c === '/' && /[(,=:[!&|?{};]|^$/.test(prevSig)) {
      // regex حرفي
      let inClass = false;
      for (i++; i < src.length; i++) {
        if (src[i] === '\\') i++;
        else if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) break;
      }
      while (/[a-z]/.test(src[i + 1] ?? '')) i++;
      cur().code += ' 0 ';
      prevSig = ')';
    } else {
      cur().code += c;
      if (!/\s/.test(c)) prevSig = c;
    }
  }
  return lines;
}

export function findings(src) {
  const lines = split(src);
  const out = [];
  lines.forEach((l, i) => {
    const marked = MARK.test(l.note) || MARK.test(lines[i - 1]?.note ?? '') || (i > 0 && !lines[i - 1].code.trim() && MARK.test(lines[i - 1].note));
    for (const m of l.code.matchAll(/(?<![\w.$])(\d[\d_]*(?:\.\d+)?)(?![\w])/g)) {
      const v = m[1].replaceAll('_', '');
      if (ALLOWED.has(v) || marked) continue;
      if (/^[1-5]\d\d$/.test(v) && HTTP.test(l.code)) continue;
      out.push({ line: i + 1, value: m[1] });
    }
  });
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let bad = 0;
  for (const r of ROOTS) {
    for await (const f of walk(join(REPO, r))) {
      const rel = relative(REPO, f);
      if (EXEMPT.has(rel)) continue;
      for (const x of findings(await readFile(f, 'utf8'))) {
        console.error(`${rel}:${x.line}  رقم ${x.value} بالكود. حطّه إعداد بـ server/settings.mjs أو علّق «تقني: السبب»`);
        bad++;
      }
    }
  }
  if (bad) {
    console.error(`\nفحص الأرقام: ${bad} رقم`);
    process.exit(1);
  }
  console.log('فحص الأرقام: نظيف');
}
