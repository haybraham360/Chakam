import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { startJobs } from '../src/jobs';
import { finishPendingShops } from '../src/modules/shops/shops';
import { createTestApp, type TestApp } from './app';

const details = {
  shopName: 'Mama Chidi Provisions',
  ownerName: 'Chidinma Okafor',
  bvn: '222 0000 0001',
};

let api: TestApp;
let token: string;
beforeEach(async () => {
  api = await createTestApp();
  token = (await api.signIn()).accessToken;
});
afterEach(() => api.close());

const create = (changes: object = {}, as = token) =>
  api.call('POST', '/shops', { ...details, ...changes }, { token: as });
const current = (as = token) => api.call('GET', '/shops/current', undefined, { token: as });
const rows = async (sql: string) => (await api.pool.query(sql)).rows;

describe('POST /shops', () => {
  it('gives a new shop its own account number', async () => {
    expect((await current()).body).toEqual({ shop: null });

    const reply = await create();
    expect(reply).toMatchObject({
      status: 201,
      body: {
        shop: {
          name: 'Mama Chidi Provisions',
          role: 'owner',
          status: 'active',
          account: { number: expect.stringMatching(/^\d{10}$/), bank: 'Test Bank' },
        },
      },
    });
    expect((await current()).body).toEqual(reply.body);
  });

  it('opens a ledger account and records who did what', async () => {
    const { shop } = (await create()).body;
    expect(
      await rows('select shop_id, balance_kobo from ledger_accounts where shop_id is not null'),
    ).toEqual([{ shop_id: shop.id, balance_kobo: '0' }]);
    expect(await rows('select action, shop_id from audit_log order by id')).toEqual([
      { action: 'shop_created', shop_id: shop.id },
      { action: 'account_opened', shop_id: shop.id },
    ]);
    expect(await rows('select name from users')).toEqual([{ name: 'Chidinma Okafor' }]);
  });

  it.each([
    ['22200000002', 422, 'name_mismatch'],
    ['22200000003', 503, 'identity_unavailable'],
    ['12345678901', 400, 'unknown_bvn'],
    ['222', 400, 'invalid_request'],
  ])('refuses BVN %s and saves nothing', async (bvn, status, error) => {
    expect(await create({ bvn })).toMatchObject({ status, body: { error } });
    expect(await rows('select id from shops')).toEqual([]);
    // They can fix it and carry on.
    expect((await create()).status).toBe(201);
  });

  it('keeps only the last 4 digits of the BVN, in the database and in the logs', async () => {
    await create();
    await create({ bvn: '22200000002' });
    await create({ bvn: '12345678901' });
    expect(await rows('select kyc_status, bvn_last4 from shops')).toEqual([
      { kyc_status: 'passed', bvn_last4: '0001' },
    ]);
    const tables = await rows(
      `select table_name as name from information_schema.tables where table_schema = 'public'`,
    );
    const saved = await Promise.all(tables.map(({ name }) => rows(`select * from "${name}"`)));
    const everything = JSON.stringify(saved) + api.logs.join('\n');
    expect(everything).toContain('Mama Chidi');
    for (const bvn of ['22200000001', '222 0000 0001', '22200000002', '12345678901']) {
      expect(everything).not.toContain(bvn);
    }
  });

  it.each([{ shopName: ' ' }, { ownerName: '' }, { shopName: 'x'.repeat(41) }])(
    'refuses %j',
    async (changes) => expect((await create(changes)).status).toBe(400),
  );

  it('makes one shop when tapped five times together', async () => {
    const replies = await Promise.all(Array.from({ length: 5 }, () => create()));
    const ids = new Set(replies.map((reply) => reply.body.shop.id));
    expect(ids.size).toBe(1);
    expect(await rows('select count(*)::int as total from virtual_accounts')).toEqual([
      { total: 1 },
    ]);
    expect(await rows('select count(*)::int as total from audit_log')).toEqual([{ total: 2 }]);
  });

  it('never gives two shops the same number, and keeps them apart', async () => {
    const others = await Promise.all(Array.from({ length: 5 }, () => api.signIn()));
    const replies = await Promise.all(
      others.map(({ accessToken }, index) => create({ shopName: `Shop ${index}` }, accessToken)),
    );
    expect(new Set(replies.map((reply) => reply.body.shop.account.number)).size).toBe(5);
    expect((await current(others[3]!.accessToken)).body.shop.name).toBe('Shop 3');
    expect((await current()).body.shop).toBeNull();
  });

  it('needs a signed-in person', async () => {
    expect((await api.call('POST', '/shops', details)).status).toBe(401);
    expect((await api.call('GET', '/shops/current')).status).toBe(401);
  });
});

describe('when the provider is down halfway', () => {
  it('keeps the shop as pending, then finishes it without asking again', async () => {
    api.simulator.available = false;
    const reply = await create();
    expect(reply).toMatchObject({
      status: 201,
      body: { shop: { status: 'pending', account: null } },
    });

    // Still down: nothing changes, and nothing breaks.
    await finishPendingShops(api.pool, api.simulator, api.app.log);
    expect((await current()).body.shop.status).toBe('pending');

    api.simulator.available = true;
    await finishPendingShops(api.pool, api.simulator, api.app.log);
    expect((await current()).body.shop).toMatchObject({
      id: reply.body.shop.id,
      status: 'active',
      account: { bank: 'Test Bank' },
    });
  });

  it('one broken shop does not hold up the others', async () => {
    api.simulator.available = false;
    await create();
    const other = (await api.signIn()).accessToken;
    await create({ shopName: 'Second' }, other);

    const provider = {
      createAccount: (input: { shopId: string; shopName: string; ownerName: string }) =>
        input.shopName === 'Second'
          ? api.simulator.createAccount(input)
          : Promise.reject(new Error('Refused')),
    };
    api.simulator.available = true;
    await finishPendingShops(api.pool, provider, api.app.log);
    expect((await current()).body.shop.status).toBe('pending');
    expect((await current(other)).body.shop.status).toBe('active');
  });

  it('uses the same number if our server crashed after the provider made it', async () => {
    api.simulator.available = false;
    const { shop } = (await create()).body;
    api.simulator.available = true;
    // The provider made an account, but we never saved the answer.
    const input = { shopId: shop.id, shopName: shop.name, ownerName: 'Chidinma Okafor' };
    const { accountNumber } = await api.simulator.createAccount(input);
    await finishPendingShops(api.pool, api.simulator, api.app.log);
    expect((await current()).body.shop.account.number).toBe(accountNumber);
  });

  it('is picked up by the job runner', async () => {
    api.simulator.available = false;
    await create();
    api.simulator.available = true;
    const jobs = await startJobs({
      pool: api.pool,
      config: api.config,
      providers: api.providers,
      accounts: api.simulator,
      payouts: api.simulator,
      books: api.books,
      announce: api.live.announce,
      log: api.app.log,
    });
    try {
      await jobs.runNow('finish-pending-shops');
      await expect
        .poll(async () => (await current()).body.shop.status, { timeout: 10_000, interval: 200 })
        .toBe('active');
    } finally {
      await jobs.stop();
    }
  }, 20_000);
});

describe('POST /dev/simulator', () => {
  it('turns the provider off and on in development', async () => {
    expect((await api.call('POST', '/dev/simulator', { available: false })).status).toBe(204);
    expect((await create()).body.shop.status).toBe('pending');
  });

  it('does not exist on the public demo', async () => {
    const demo = await createTestApp({ DEMO_MODE: 'true' });
    try {
      const reply = await demo.call('POST', '/dev/simulator', { available: false });
      expect(reply.status).toBe(404);
    } finally {
      await demo.close();
    }
  });
});
