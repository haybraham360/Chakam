import { DEMO_OWNER } from '@chakam/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestApp, type TestApp } from './app';

const phone = '0803 555 0142';

let api: TestApp;
beforeEach(async () => {
  api = await createTestApp();
});
afterEach(() => api.close());

/** A code that is certainly wrong. */
const wrong = (code: string) => (code === '111111' ? '222222' : '111111');

describe('POST /auth/code', () => {
  it('sends a 6-digit code and saves only its hash', async () => {
    const reply = await api.call('POST', '/auth/code', { phone });
    expect(reply.status).toBe(202);
    expect(api.codes).toEqual([
      { phone: '+2348035550142', code: expect.stringMatching(/^\d{6}$/) },
    ]);
    const { rows } = await api.pool.query('select * from login_codes');
    expect(JSON.stringify(rows)).not.toContain(api.lastCode());
  });

  it('gives the same reply for a number with an account and one without', async () => {
    await api.signIn(phone);
    const known = await api.call('POST', '/auth/code', { phone });
    const unknown = await api.call('POST', '/auth/code', { phone: '08099999999' });
    const withoutCode = ({ status, body }: typeof known) => ({ status, ...body, code: null });
    expect(withoutCode(known)).toEqual(withoutCode(unknown));
  });

  it('gives the code to the app in development, where no text is sent', async () => {
    const reply = await api.call('POST', '/auth/code', { phone });
    expect(reply.body).toEqual({ sent: true, code: api.lastCode() });
  });

  it.each<Record<string, string>>([
    { DEMO_MODE: 'true' },
    { DEMO_MODE: 'true', NODE_ENV: 'production' },
  ])('never gives the code away with %j', async (env) => {
    const demo = await createTestApp(env);
    try {
      const reply = await demo.call('POST', '/auth/code', { phone: DEMO_OWNER.phone });
      expect(reply.body).toEqual({ sent: true });
    } finally {
      await demo.close();
    }
  });

  it('refuses a number that is not a Nigerian mobile', async () => {
    const reply = await api.call('POST', '/auth/code', { phone: '12345' });
    expect(reply).toMatchObject({ status: 400, body: { error: 'invalid_request' } });
    expect(api.codes).toHaveLength(0);
  });

  it('limits one number to 5 codes an hour, even from different addresses', async () => {
    for (let index = 1; index <= 5; index += 1) {
      const reply = await api.call('POST', '/auth/code', { phone }, { ip: `10.0.1.${index}` });
      expect(reply.status).toBe(202);
    }
    const sixth = await api.call('POST', '/auth/code', { phone }, { ip: '10.0.1.6' });
    expect(sixth).toMatchObject({ status: 429, body: { error: 'too_many_requests' } });
    expect(api.codes).toHaveLength(5);
  });

  it('limits one number even when requests arrive together', async () => {
    const replies = await Promise.all(
      Array.from({ length: 12 }, () => api.call('POST', '/auth/code', { phone })),
    );
    expect(replies.filter((reply) => reply.status === 202)).toHaveLength(5);
  });

  it('limits one address to 30 codes an hour across all numbers', async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 31; index += 1) {
      const other = `08030000${String(index).padStart(3, '0')}`;
      statuses.push((await api.call('POST', '/auth/code', { phone: other })).status);
    }
    expect(statuses.slice(0, 30).every((status) => status === 202)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});

describe('POST /auth/verify', () => {
  const verify = (code: string) => api.call('POST', '/auth/verify', { phone, code });

  it('signs in a new person, who has no PIN yet', async () => {
    await api.call('POST', '/auth/code', { phone });
    const reply = await verify(api.lastCode());
    expect(reply).toMatchObject({
      status: 200,
      body: { user: { phone: '+2348035550142', hasPin: false } },
    });
  });

  it('finds the same person again, however they type the number', async () => {
    await api.signIn('08035550142');
    await api.signIn('+2348035550142');
    const { rows } = await api.pool.query('select id from users');
    expect(rows).toHaveLength(1);
  });

  it('refuses a wrong code', async () => {
    await api.call('POST', '/auth/code', { phone });
    expect(await verify(wrong(api.lastCode()))).toMatchObject({
      status: 400,
      body: { error: 'wrong_code' },
    });
  });

  it('refuses the sixth try, even with the right code', async () => {
    await api.call('POST', '/auth/code', { phone });
    const code = api.lastCode();
    for (let tries = 0; tries < 5; tries += 1) {
      expect((await verify(wrong(code))).body.error).toBe('wrong_code');
    }
    expect((await verify(code)).status).toBe(400);
  });

  it('allows only 5 tries when 20 arrive together', async () => {
    await api.call('POST', '/auth/code', { phone });
    const code = api.lastCode();
    await Promise.all(Array.from({ length: 20 }, () => verify(wrong(code))));
    const { rows } = await api.pool.query('select tries from login_codes');
    expect(rows).toEqual([{ tries: 5 }]);
  });

  it('refuses an expired code', async () => {
    await api.call('POST', '/auth/code', { phone });
    await api.pool.query(`update login_codes set expires_at = now() - interval '1 second'`);
    expect((await verify(api.lastCode())).body.error).toBe('wrong_code');
  });

  it('lasts 5 minutes', async () => {
    await api.call('POST', '/auth/code', { phone });
    const { rows } = await api.pool.query(
      'select extract(epoch from expires_at - created_at)::int as seconds from login_codes',
    );
    expect(rows).toEqual([{ seconds: 300 }]);
  });

  it('accepts a code once', async () => {
    await api.call('POST', '/auth/code', { phone });
    const replies = await Promise.all([verify(api.lastCode()), verify(api.lastCode())]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 400]);
  });

  it('refuses the old code after a new one is sent', async () => {
    await api.call('POST', '/auth/code', { phone });
    const old = api.lastCode();
    await api.call('POST', '/auth/code', { phone });
    if (old !== api.lastCode()) expect((await verify(old)).status).toBe(400);
    expect((await verify(api.lastCode())).status).toBe(200);
  });

  it('refuses a code sent to another number', async () => {
    await api.call('POST', '/auth/code', { phone });
    const code = api.lastCode();
    const reply = await api.call('POST', '/auth/verify', { phone: '08099999999', code });
    expect(reply.body.error).toBe('wrong_code');
  });
});

describe('sessions', () => {
  const refresh = (refreshToken: string) => api.call('POST', '/auth/refresh', { refreshToken });
  const canUse = async (token: string) =>
    (await api.call('POST', '/me/pin/check', { pin: '2580' }, { token })).status !== 401;

  it('saves only a hash of the refresh token', async () => {
    const { refreshToken } = await api.signIn();
    const { rows } = await api.pool.query('select * from sessions');
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(refreshToken);
  });

  it('swaps the refresh token for a new one each time', async () => {
    const first = await api.signIn();
    const second = await refresh(first.refreshToken);
    expect(second.status).toBe(200);
    expect(second.body.refreshToken).not.toBe(first.refreshToken);
    expect(await canUse(second.body.accessToken)).toBe(true);
    expect((await refresh(second.body.refreshToken)).status).toBe(200);
  });

  it('ends the whole chain when an old refresh token is used again', async () => {
    const first = await api.signIn();
    const second = (await refresh(first.refreshToken)).body;
    expect(await refresh(first.refreshToken)).toMatchObject({
      status: 401,
      body: { error: 'signed_out' },
    });
    // The newest token and the access token stop working too.
    expect((await refresh(second.refreshToken)).status).toBe(401);
    expect(await canUse(second.accessToken)).toBe(false);
  });

  it('leaves no usable token when the same one is used twice together', async () => {
    const { refreshToken } = await api.signIn();
    const replies = await Promise.all([refresh(refreshToken), refresh(refreshToken)]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 401]);
    const winner = replies.find((reply) => reply.status === 200)!;
    expect((await refresh(winner.body.refreshToken)).status).toBe(401);
  });

  it('does not touch the same person on another phone', async () => {
    const lost = await api.signIn(phone);
    const other = await api.signIn(phone);
    await refresh(lost.refreshToken);
    await refresh(lost.refreshToken);
    expect((await refresh(other.refreshToken)).status).toBe(200);
  });

  it('refuses an expired or made-up refresh token', async () => {
    const { refreshToken } = await api.signIn();
    await api.pool.query(`update sessions set expires_at = now() - interval '1 second'`);
    expect((await refresh(refreshToken)).status).toBe(401);
    expect((await refresh('made-up')).status).toBe(401);
  });

  it('ends at once when the person signs out', async () => {
    const { accessToken, refreshToken } = await api.signIn();
    expect((await api.call('POST', '/auth/logout', { refreshToken })).status).toBe(204);
    expect((await refresh(refreshToken)).status).toBe(401);
    expect(await canUse(accessToken)).toBe(false);
    // Signing out twice is fine.
    expect((await api.call('POST', '/auth/logout', { refreshToken })).status).toBe(204);
  });

  it('refuses a missing, damaged or wrongly signed access token', async () => {
    const { accessToken } = await api.signIn();
    const [header, payload] = accessToken.split('.');
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${payload}.`;
    for (const token of [undefined, 'nonsense', `${header}.${payload}.AAAA`, unsigned]) {
      const reply = await api.call('POST', '/me/pin/check', { pin: '2580' }, { token });
      expect(reply.status).toBe(401);
    }
  });

  it('gives access tokens 15 minutes and refresh tokens 30 days', async () => {
    const { accessToken } = await api.signIn();
    const claims = JSON.parse(Buffer.from(accessToken.split('.')[1]!, 'base64url').toString());
    expect(claims.exp - claims.iat).toBe(15 * 60);
    const { rows } = await api.pool.query(
      `select expires_at - created_at = interval '30 days' as month from sessions`,
    );
    expect(rows).toEqual([{ month: true }]);
  });
});

describe('PIN', () => {
  const setPin = (token: string, body: object) => api.call('PUT', '/me/pin', body, { token });
  const check = (token: string, pin: string) =>
    api.call('POST', '/me/pin/check', { pin }, { token });

  it('is saved with Argon2id, and then checks out', async () => {
    const { accessToken } = await api.signIn(phone);
    expect((await setPin(accessToken, { pin: '2580' })).status).toBe(204);
    const { rows } = await api.pool.query('select pin_hash from users');
    expect(rows[0].pin_hash).toMatch(/^\$argon2id\$/);
    expect((await check(accessToken, '2580')).status).toBe(204);
    expect((await api.signIn(phone)).user.hasPin).toBe(true);
  });

  it.each(['0000', '1234', '7777', '9876'])('refuses the weak PIN %s', async (pin) => {
    const { accessToken } = await api.signIn();
    expect((await setPin(accessToken, { pin })).body.error).toBe('weak_pin');
  });

  it.each(['12', '12345', 'abcd', 2580])('refuses %s, which is not four digits', async (pin) => {
    const { accessToken } = await api.signIn();
    expect((await setPin(accessToken, { pin })).status).toBe(400);
  });

  it('needs the old PIN to change it, so a stolen open phone is not enough', async () => {
    const { accessToken } = await api.signIn();
    await setPin(accessToken, { pin: '2580' });
    expect((await setPin(accessToken, { pin: '1357' })).body.error).toBe('pin_exists');
    expect((await setPin(accessToken, { pin: '1357', currentPin: '9999' })).body.error).toBe(
      'wrong_pin',
    );
    expect((await setPin(accessToken, { pin: '1357', currentPin: '2580' })).status).toBe(204);
    expect((await check(accessToken, '1357')).status).toBe(204);
  });

  it('locks after 5 wrong tries, even for the right PIN, and opens 15 minutes later', async () => {
    const { accessToken } = await api.signIn();
    await setPin(accessToken, { pin: '2580' });
    for (const triesLeft of [4, 3, 2, 1]) {
      expect(await check(accessToken, '9999')).toMatchObject({
        status: 403,
        body: { error: 'wrong_pin', triesLeft },
      });
    }
    expect(await check(accessToken, '9999')).toMatchObject({
      status: 429,
      body: { error: 'pin_locked' },
    });
    expect((await check(accessToken, '2580')).body.error).toBe('pin_locked');
    // Changing the PIN is not a way round the lock.
    expect((await setPin(accessToken, { pin: '1357', currentPin: '2580' })).status).toBe(429);

    const { rows } = await api.pool.query(
      'select round(extract(epoch from pin_locked_until - now()) / 60)::int as minutes from users',
    );
    expect(rows).toEqual([{ minutes: 15 }]);

    await api.pool.query(`update users set pin_locked_until = now() - interval '1 second'`);
    // A fresh start: five tries again, not one.
    expect((await check(accessToken, '9999')).body.triesLeft).toBe(4);
    expect((await check(accessToken, '2580')).status).toBe(204);
  });

  it('starts counting again after a right PIN', async () => {
    const { accessToken } = await api.signIn();
    await setPin(accessToken, { pin: '2580' });
    for (let tries = 0; tries < 4; tries += 1) await check(accessToken, '9999');
    expect((await check(accessToken, '2580')).status).toBe(204);
    expect((await check(accessToken, '9999')).body.triesLeft).toBe(4);
  });

  it('allows only 5 guesses when 30 arrive together', async () => {
    const { accessToken } = await api.signIn();
    await setPin(accessToken, { pin: '2580' });
    const guesses = Array.from({ length: 30 }, (_, index) => String(3000 + index * 7));
    const replies = await Promise.all(guesses.map((guess) => check(accessToken, guess)));
    // Four are told "wrong". The fifth locks it, and the other 25 are never checked.
    expect(replies.filter((reply) => reply.status === 403)).toHaveLength(4);
    expect(replies.filter((reply) => reply.status === 429)).toHaveLength(26);
  });

  it('follows the person, so another phone does not give more tries', async () => {
    const first = await api.signIn(phone);
    await setPin(first.accessToken, { pin: '2580' });
    for (let tries = 0; tries < 5; tries += 1) await check(first.accessToken, '9999');
    const second = await api.signIn(phone);
    expect((await check(second.accessToken, '2580')).body.error).toBe('pin_locked');
  });

  it('says so when there is no PIN yet', async () => {
    const { accessToken } = await api.signIn();
    expect((await check(accessToken, '2580')).body.error).toBe('no_pin');
  });
});

describe('server logs', () => {
  it('never contain a PIN, a code or a token', async () => {
    const { accessToken, refreshToken } = await api.signIn(phone);
    const code = api.lastCode();
    const token = accessToken;
    await api.call('PUT', '/me/pin', { pin: '2580' }, { token });
    await api.call('POST', '/me/pin/check', { pin: '2580' }, { token });
    await api.call('POST', '/me/pin/check', { pin: '9753' }, { token });
    await api.call('PUT', '/me/pin', { pin: '25801' }, { token });
    const next = (await api.call('POST', '/auth/refresh', { refreshToken })).body;
    // Even when the database breaks in the middle.
    await api.owner.query('alter table users rename to gone');
    expect((await api.call('POST', '/me/pin/check', { pin: '2580' }, { token })).status).toBe(500);
    await api.call('POST', '/auth/code', { phone });
    const broken = { phone, code: api.lastCode() };
    expect((await api.call('POST', '/auth/verify', broken)).status).toBe(500);

    // Times and ids can hold any four digits by chance, so look at everything else.
    const text = api.logs
      .map((line) => {
        const { time, reqId, pid, responseTime, req, ...rest } = JSON.parse(line);
        return JSON.stringify({ ...rest, url: req?.url });
      })
      .join('\n');
    expect(api.logs.length).toBeGreaterThan(10);
    for (const secret of [code, accessToken, refreshToken, next.accessToken, next.refreshToken]) {
      expect(api.logs.join('\n')).not.toContain(secret);
    }
    for (const pin of ['2580', '9753', '25801']) expect(text).not.toContain(`"${pin}"`);
    expect(text).not.toContain('8035550142');
  });
});

describe('demo mode', () => {
  it('accepts 000000 for demo numbers only, and says nothing about the others', async () => {
    const demo = await createTestApp({ DEMO_MODE: 'true' });
    try {
      const known = await demo.call('POST', '/auth/code', { phone: DEMO_OWNER.phone });
      const other = await demo.call('POST', '/auth/code', { phone });
      expect(known).toEqual(other);
      expect(demo.codes).toHaveLength(0);

      const verify = (number: string) =>
        demo.call('POST', '/auth/verify', { phone: number, code: '000000' });
      expect((await verify(DEMO_OWNER.phone)).status).toBe(200);
      expect((await verify(phone)).body.error).toBe('wrong_code');
    } finally {
      await demo.close();
    }
  });
});
