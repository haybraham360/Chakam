import { describe, expect, it } from 'vitest';

import { signWebhook, verifySignature } from '../src/providers/signature';

const secret = 'whsec_test';
const now = 1_800_000_000;
const body = Buffer.from('{"amount":500000}');
const good = signWebhook(body, secret, now);

const verify = (changes: { body?: Buffer; header?: string; secret?: string; now?: number } = {}) =>
  verifySignature(
    changes.body ?? body,
    'header' in changes ? changes.header : good,
    changes.secret ?? secret,
    changes.now ?? now,
  );

describe('verifySignature', () => {
  it('accepts a webhook we signed', () => expect(verify()).toBe(true));

  it('refuses a changed body, even by one space', () => {
    expect(verify({ body: Buffer.from('{"amount":900000}') })).toBe(false);
    expect(verify({ body: Buffer.from('{"amount": 500000}') })).toBe(false);
  });

  it('refuses the wrong secret', () => expect(verify({ secret: 'whsec_other' })).toBe(false));

  it('refuses a time more than 300 seconds away, in either direction', () => {
    expect(verify({ now: now + 300 })).toBe(true);
    expect(verify({ now: now + 301 })).toBe(false);
    expect(verify({ now: now - 301 })).toBe(false);
  });

  it('refuses a new time on an old signature', () => {
    expect(verify({ header: good.replace(`t=${now}`, `t=${now + 400}`), now: now + 400 })).toBe(
      false,
    );
  });

  it('accepts either signature while the secret is being changed', () => {
    const other = signWebhook(body, 'whsec_old', now).split(',')[1];
    expect(verify({ header: `${good},${other}` })).toBe(true);
    expect(verify({ header: `t=${now},${other},${good.split(',')[1]}` })).toBe(true);
  });

  it.each([undefined, '', 'nonsense', `t=${now}`, `t=${now},v1=`, `t=${now},v1=key:zz`, 't=,v1=a'])(
    'refuses the header %s',
    (header) => expect(verify({ header })).toBe(false),
  );
});
