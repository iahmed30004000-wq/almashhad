// ملفات Dart المولّدة لتطبيق الجوال لازم تطابق الموقع: لو تغيّر لون أو كلمة بالموقع بيفشل هالفحص لحد ما ينعاد التوليد
// (node --experimental-strip-types scripts/build-flutter-generated.mjs).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { render } from '../scripts/build-flutter-generated.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('ملفات فلاتر المولّدة', () => {
  it('التوليد ثابت: مرتين بنفس الناتج', async () => {
    expect(await render()).toEqual(await render());
  });

  it('مطابقة لما بيكتبه السكربت من الموقع', async () => {
    for (const [file, source] of await render()) {
      const current = readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
      expect(current === source, `${file} قديم: شغّل node --experimental-strip-types scripts/build-flutter-generated.mjs`).toBe(true);
    }
  });

  it('كل لون بـ :root بالموقع موجود، وكلمات الدخول والتطبيق موجودة', async () => {
    const [[, palette], [, strings]] = await render();
    for (const name of ['bg', 'ink', 'dim', 'faint', 'cyan', 'gold', 'red']) expect(palette).toContain(`static const Color ${name} =`);
    for (const name of ['loginEmail', 'loginPassword', 'loginSubmit', 'loginBad', 'loginThrottled', 'loginServer', 'loginNet', 'phoneUntested', 'accountSignOut']) {
      expect(strings).toContain(`static const String ${name} =`);
    }
  });

  it('ما في إنجليزي بكلمات التطبيق (ما عدا أسماء الملفات والرموز)', async () => {
    const [, [, strings]] = await render();
    const phone = [...strings.matchAll(/static const String (phone\w+|login\w+) = '((?:[^'\\]|\\.)*)'/g)];
    expect(phone.length).toBeGreaterThan(20);
    for (const [, name, value] of phone) expect(/[A-Za-z]/.test(value), `${name}: ${value}`).toBe(false);
  });
});
