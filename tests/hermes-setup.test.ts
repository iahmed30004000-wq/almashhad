// نص الربط بهيرمز: مفتاحه مكانه بس (ما في مفتاح حقيقي)، وdocs/HERMES.md فيه نفس النص حرفياً.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { KEY_PLACEHOLDER, hermesSetup } from '../src/ui/hermesSetup';

describe('نص الربط بهيرمز', () => {
  const text = hermesSetup('https://mashhad.example');
  it('فيه عنوان البوابة ومكان المفتاح وكرون كل دقيقتين وأدوات اللوحة', () => {
    expect(text).toContain('url: "https://mashhad.example/api/mcp"');
    expect(text).toContain(KEY_PLACEHOLDER);
    expect(text).toContain('every 2m');
    for (const t of ['take_work', 'heartbeat_work', 'finish_work', 'fail_work']) expect(text).toContain(t);
    expect(text).toMatch(/DELETE the local copies/);
    expect(text).not.toMatch(/msh_[A-Za-z0-9_-]{20,}/);
  });
  it('الشرطة المائلة الأخيرة بالعنوان ما بتضاعف', () => {
    expect(hermesSetup('https://a.example/')).toContain('"https://a.example/api/mcp"');
  });
  it('docs/HERMES.md فيه النص نفسه (العنوان مكانه)', () => {
    const doc = readFileSync(new URL('../docs/HERMES.md', import.meta.url), 'utf8');
    expect(doc).toContain(hermesSetup('https://<MASHHAD-ADDRESS>'));
  });
});
