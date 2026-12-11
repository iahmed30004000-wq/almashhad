// يولّد src/data/demo.json من المولّد (npm run data:gen). النتيجة بتنراجع وبتنحط بالمستودع.
// بيجمّع المولّد مؤقتاً بـrolldown (جاي مع vite) ثم بيشغّله: بدون أدوات إضافية.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = `${root}node_modules/.cache/demogen`;
mkdirSync(tmp, { recursive: true });
const bundle = `${tmp}/demoGen.mjs`;
const r = spawnSync(`${root}node_modules/.bin/rolldown`, ['src/data/demoGen.ts', '--platform', 'node', '--format', 'esm', '--file', bundle], { cwd: root, stdio: 'inherit' });
if (r.status !== 0) process.exit(r.status ?? 1);
const { generateDemoData } = await import(pathToFileURL(bundle).href);
const data = generateDemoData();
writeFileSync(`${root}src/data/demo.json`, JSON.stringify(data) + '\n');
const items = data.products.reduce((a, p) => a + p.libraries.reduce((b, l) => b + l.items.length, 0), 0);
console.log(`demo.json: ${data.products.length} products, ${items} items`);
