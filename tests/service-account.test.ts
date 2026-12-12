import { describe, expect, it } from 'vitest';
import { parseServiceAccount } from '../src/ui/serviceAccount';

const pem = '-----BEGIN ' + 'PRIVATE KEY-----\nAAAA\n-----END ' + 'PRIVATE KEY-----\n';
const good = { type: 'service_account', project_id: 'p', client_email: 'a@p.iam.gserviceaccount.com', private_key: pem, client_id: '1', token_uri: 'https://oauth2.googleapis.com/token' };

describe('ملف مفتاح حساب الخدمة', () => {
  it('ملف صحيح: الإيميل بيطلع، والقيمة بتنقص لتلات حقول بس', () => {
    const r = parseServiceAccount(JSON.stringify(good, null, 2));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.email).toBe('a@p.iam.gserviceaccount.com');
    expect(Object.keys(JSON.parse(r.value))).toEqual(['type', 'client_email', 'private_key']);
    expect(r.value.length).toBeLessThan(3500);
  });
  it('BOM بأول الملف مقبول', () => {
    expect(parseServiceAccount('﻿' + JSON.stringify(good)).ok).toBe(true);
  });
  it('مرفوض: مش JSON، نوع ثاني، بدون إيميل أو إيميل مش صالح، بدون مفتاح خاص، ملف ضخم', () => {
    const bad = (x: unknown) => parseServiceAccount(typeof x === 'string' ? x : JSON.stringify(x));
    expect(bad('hello')).toEqual({ ok: false, reason: 'not_json' });
    expect(bad({ ...good, type: 'authorized_user' })).toEqual({ ok: false, reason: 'not_service_account' });
    expect(bad({ ...good, client_email: undefined })).toEqual({ ok: false, reason: 'not_service_account' });
    expect(bad({ ...good, client_email: 'not an email' })).toEqual({ ok: false, reason: 'not_service_account' });
    expect(bad({ ...good, private_key: 'abc' })).toEqual({ ok: false, reason: 'not_service_account' });
    expect(bad('[]')).toEqual({ ok: false, reason: 'not_service_account' });
    expect(bad('null')).toEqual({ ok: false, reason: 'not_service_account' });
    expect(bad({ ...good, junk: 'x'.repeat(30000) })).toEqual({ ok: false, reason: 'too_big' });
    expect(bad({ ...good, private_key: pem + 'A'.repeat(4000) })).toEqual({ ok: false, reason: 'value_too_big' });
  });
});
