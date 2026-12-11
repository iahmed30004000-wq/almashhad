// بيفحص الملفات المتتبَّعة بـ git: ما لازم يكون فيها مفاتيح ولا كلمات سر ولا توكنات. بيفشل (خروج 1) إذا لقي.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';

const RULES = [
  ['private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ['AWS access key id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['model provider key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/],
  ['Telegram bot token', /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/],
  ['JSON web token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ['URL with a password', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:(?!\$\{[A-Za-z0-9_]+\}@)[^\s:@/]{3,}@[^\s/]+/i],
  ['hard-coded secret assignment', /\b(?:api[_-]?key|secret|passw(?:or)?d|token|auth)\w*\s*[:=]\s*["'][A-Za-z0-9/+_=-]{20,}["']/i],
];
const SKIP_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff', '.woff2', '.mp4', '.webm', '.mp3', '.wav', '.pdf', '.zip']);
const SKIP_FILES = new Set(['package-lock.json', 'scripts/scan-secrets.mjs']);
const MAX_BYTES = 2_000_000;

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  .split('\0')
  .filter(Boolean);

const hits = [];
for (const f of files) {
  const name = basename(f);
  if (/^\.env(\..+)?$/.test(name) && name !== '.env.example') hits.push([f, 0, 'an environment file is tracked (only .env.example may be)']);
  if (SKIP_EXT.has(extname(f).toLowerCase()) || SKIP_FILES.has(f)) continue;
  let text;
  try {
    if (statSync(f).size > MAX_BYTES) continue;
    text = readFileSync(f, 'utf8');
  } catch {
    continue;
  }
  if (text.includes('\0')) continue;
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    // الأسطر الطويلة بنفحصها على قطع متداخلة
    const chunks = [];
    for (let o = 0; o < line.length || o === 0; o += 3000) chunks.push(line.slice(o, o + 4000));
    for (const c of chunks) for (const [label, re] of RULES) if (re.test(c)) hits.push([f, i + 1, label]);
  });
}

if (hits.length) {
  console.error('secrets scan: found possible secrets (values are not printed):');
  for (const [f, l, label] of hits) console.error(`  ${f}:${l}  ${label}`);
  process.exit(1);
}
console.log(`secrets scan: clean (${files.length} files)`);
