import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { refuseOwner } from '../src/db/access';
import { safeError } from '../src/logging';
import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

let api: TestApp;
let tools: ReturnType<typeof shopTools>;
let shop: TestShop;

beforeAll(async () => {
  api = await createTestApp();
  tools = shopTools(api);
  shop = await tools.openShop('Mama Chidi');
  await tools.pay(shop.number);
  await tools.processAll();
});
afterAll(() => api.close());

describe('HTTPS', () => {
  it('is the only way in once Chakam is online', async () => {
    const live = await createTestApp({ NODE_ENV: 'production', DEMO_MODE: 'true' });
    try {
      const get = (url: string, proto?: string) =>
        live.app.inject({ url, headers: proto ? { 'x-forwarded-proto': proto } : {} });
      for (const reply of [await get('/shops/current'), await get('/shops/current', 'http')]) {
        expect(reply.statusCode).toBe(403);
        expect(reply.json().error).toBe('https_only');
      }
      const reply = await get('/shops/current', 'https');
      expect(reply.statusCode).toBe(401);
      expect(reply.headers['strict-transport-security']).toContain('max-age=31536000');
      expect((await get('/health')).statusCode).toBe(200);
      // Someone who found a way around the proxy cannot just claim to use HTTPS.
      const direct = await live.app.inject({
        url: '/shops/current',
        remoteAddress: '8.8.8.8',
        headers: { 'x-forwarded-proto': 'https' },
      });
      expect(direct.statusCode).toBe(403);
    } finally {
      await live.close();
    }
  });

  it('believes only the host about who is calling, so nobody can invent an address', async () => {
    const live = await createTestApp({ NODE_ENV: 'production', DEMO_MODE: 'true' });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 31; i += 1) {
        const reply = await live.app.inject({
          method: 'POST',
          url: '/auth/code',
          payload: { phone: `0803555${1000 + i}` },
          // The caller writes the first address. The host adds the last one.
          headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': `1.2.3.${i}, 9.9.9.9` },
        });
        statuses.push(reply.statusCode);
      }
      expect(statuses.at(-2)).toBe(202);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await live.close();
    }
  });

  it('counts callers by the address Railway writes, not by one they made up', async () => {
    const env = { NODE_ENV: 'production', DEMO_MODE: 'true', ON_RAILWAY: 'true' };
    const live = await createTestApp(env);
    try {
      const ask = async (i: number, real: string) =>
        (
          await live.app.inject({
            method: 'POST',
            url: '/auth/code',
            payload: { phone: `0803555${1000 + i}` },
            // Their proxies call from many addresses.
            remoteAddress: `100.64.0.${i}`,
            headers: {
              'x-forwarded-proto': 'https',
              'x-forwarded-for': `1.2.3.${i}`,
              'x-real-ip': real,
            },
          })
        ).statusCode;
      for (let i = 0; i < 30; i += 1) expect(await ask(i, '9.9.9.9')).toBe(202);
      expect(await ask(30, '9.9.9.9')).toBe(429);
      expect(await ask(31, '8.8.4.4')).toBe(202);
    } finally {
      await live.close();
    }
  });
});

describe('browsers', () => {
  it('may call from the web version of the app, and from no other website', async () => {
    const web = 'https://chakam-demo.example';
    const live = await createTestApp({ WEB_APP: web });
    try {
      const allowed = async (origin: string) =>
        (await live.app.inject({ url: '/health', headers: { origin } })).headers[
          'access-control-allow-origin'
        ];
      expect(await allowed(web)).toBe(web);
      expect(await allowed('https://evil.example')).toBeUndefined();
      expect(await allowed(`${web}.evil.example`)).toBeUndefined();
    } finally {
      await live.close();
    }
  });
});

describe('limits', () => {
  it('stops one phone asking for withdrawals without end, and nobody else', async () => {
    const other = await tools.openShop('Bola Fabrics');
    // From one address, as if both were on the same mobile network.
    const ask = async (token: string) =>
      (await api.call('POST', '/withdrawals', {}, { token, key: randomUUID() })).status;
    const statuses: number[] = [];
    for (let i = 0; i < 61; i += 1) statuses.push(await ask(shop.token));
    expect(statuses.slice(0, 60).every((status) => status === 400)).toBe(true);
    expect(statuses[60]).toBe(429);
    expect(await ask(other.token)).toBe(400);
  });
});

describe('input', () => {
  const nonsense: unknown[] = [
    undefined,
    null,
    [],
    'text',
    12,
    { amountKobo: '1; drop table payments', phone: { $ne: null }, pin: ['2580'], id: -1 },
    { amountKobo: 1e308, bankAccountId: '../../etc/passwd', note: 'x'.repeat(5000), on: 'yes' },
  ];

  it('never breaks the server, whatever is sent to any route', async () => {
    const { token } = await tools.openShop('Emeka Phones');
    const routes = api.routes.filter((route) => !/^(HEAD|OPTIONS)|\/live$|\/health$/.test(route));
    expect(routes.length).toBeGreaterThan(35);
    const broke: string[] = [];
    for (const route of routes) {
      const [method, path = ''] = route.split(' ');
      for (const body of nonsense) {
        const url = `${path.replace(/:\w+/g, "'%00--")}?cursor=%27&filter[]=x&date=9&show=1`;
        const reply = await api.app.inject({
          method: method as 'GET',
          url,
          ...(method !== 'GET' && {
            payload: body === undefined ? '' : JSON.stringify(body),
          }),
          headers: {
            authorization: `Bearer ${token}`,
            'idempotency-key': "' or 1=1",
            ...(method !== 'GET' && { 'content-type': 'application/json' }),
          },
        });
        if (reply.statusCode >= 500) broke.push(`${route} ${JSON.stringify(body)}`);
      }
    }
    expect(broke).toEqual([]);
  });

  it('is only ever read through Zod', () => {
    const src = join(import.meta.dirname, '../src');
    const reads = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .flatMap((file) =>
        readFileSync(join(src, file), 'utf8')
          .split('\n')
          .filter((line) => /request\.(body|query|params)\b/.test(line))
          .map((line) => `${file}: ${line.trim()}`),
      );
    expect(reads.length).toBeGreaterThan(20);
    const unchecked = reads.filter((line) => !/parse\(|safeParse\(/.test(line));
    // The one exception. Its signature is checked against the exact bytes first, then Zod reads it.
    const raw = unchecked.filter((line) => !line.includes('webhooks.ts: const rawBody'));
    // Two calls that Prettier splits over lines.
    expect(
      raw.filter((line) => !/^modules\/(dev|admin)\/routes\.ts: request\.\w+/.test(line)),
    ).toEqual([]);
  });
});

describe('the API’s own database user', () => {
  it.each([
    'alter table ledger_entries add column note text',
    'alter table ledger_entries disable trigger all',
    'drop trigger entries_are_final on ledger_entries',
    'drop trigger entries_must_balance on ledger_entries',
    'create trigger mine before insert on ledger_entries for each row execute function refuse_change()',
    'create or replace function refuse_change() returns trigger language plpgsql as $$ begin return new; end $$',
    'alter table ledger_accounts drop constraint shop_money_never_negative',
    'drop table ledger_entries cascade',
    'truncate ledger_entries',
    'update ledger_entries set amount_kobo = 1',
    'delete from ledger_entries',
    `update ledger_transactions set reference = 'changed'`,
    'delete from ledger_transactions',
    `update ledger_accounts set code = 'fee_income'`,
    'delete from ledger_accounts',
    `update audit_log set about = 'nothing to see'`,
    'delete from audit_log',
    'delete from payments',
    'create table public.mine (id int)',
    'set session_replication_role = replica',
    'set role chakam',
  ])('may not: %s', async (statement) => {
    await expect(api.pool.query(statement)).rejects.toMatchObject({
      message: expect.stringMatching(/permission denied|must be owner/),
    });
  });

  it('is told apart from the owner, so the API never starts as the owner', async () => {
    await expect(refuseOwner(api.pool)).resolves.toBeUndefined();
    await expect(refuseOwner(api.owner)).rejects.toThrow('MIGRATE_DATABASE_URL');
  });
});

describe('logs', () => {
  it('leave out the row that a database error repeats', async () => {
    const phone = '+2348035550199';
    await api.pool.query('insert into users (phone) values ($1)', [phone]);
    const error = await api.pool
      .query('insert into users (phone) values ($1)', [phone])
      .catch((problem: unknown) => problem);
    expect(JSON.stringify(error)).toContain(phone);
    const saved = safeError(error);
    expect(JSON.stringify(saved)).not.toContain('8035550199');
    expect(saved).toMatchObject({ code: '23505', constraint: 'users_phone_unique' });
    expect(safeError(new Error('No account 9012345678')).message).toBe('No account [number]');
  });

  it('hold no secrets after a whole day in a shop', async () => {
    const before = api.logs.length;
    const phone = '08035550177';
    const { accessToken: token, refreshToken } = await api.signIn(phone);
    const code = api.lastCode();
    await api.call('PUT', '/me/pin', { pin: '2580' }, { token });
    const body = { shopName: 'Kemi Shoes', ownerName: 'Kemi Ade', bvn: '22200000001' };
    const { shop: mine } = (await api.call('POST', '/shops', body, { token })).body;
    const { number } = mine.account;
    await tools.pay(number, { amountKobo: 9_000_000 });
    await tools.processAll();
    const bank = { bankCode: '044', accountNumber: '0000004321', pin: '2580' };
    const saved = await api.call('PUT', '/bank-account', bank, { token });
    await api.pool.query('update bank_accounts set ready_at = now()');
    const withdrawal = {
      amountKobo: 500_000,
      bankAccountId: saved.body.bankAccount.id,
      pin: '2580',
    };
    const sent = await api.call('POST', '/withdrawals', withdrawal, { token, key: randomUUID() });
    expect(sent.status).toBe(201);
    const next = (await api.call('POST', '/auth/refresh', { refreshToken })).body;

    const lines = api.logs.slice(before);
    expect(lines.length).toBeGreaterThan(10);
    const text = lines.join('\n');
    const secrets = [token, refreshToken, next.accessToken, next.refreshToken, number];
    for (const secret of [...secrets, bank.accountNumber, body.bvn, phone.slice(1)]) {
      expect(text).not.toContain(secret);
    }
    // Short ones can turn up inside ids and times by chance, so look at whole values.
    const values = lines.flatMap((line) => line.match(/"[^"]*"|\b\d+\b/g) ?? []);
    for (const secret of [code, '2580']) expect(values).not.toContain(`"${secret}"`);
    expect(text).not.toMatch(/"(pin|code|token|password|authorization|cookie)":/i);
  });
});
