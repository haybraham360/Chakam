import type { Flag } from '@chakam/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startJobs } from '../src/jobs';
import { saveAdmin } from '../src/modules/admin/admins';
import { checkForFraud, checkPayment, oneAtATime } from '../src/modules/admin/flags';
import { crowdAround, isLarge, lastChange, usualAmount } from '../src/modules/admin/fraudRules';
import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

const MINUTE = 60_000;

describe('the rules', () => {
  it('uses the middle amount, so one huge payment does not hide the next', () => {
    expect(usualAmount([100, 100, 100, 100])).toBeUndefined();
    expect(usualAmount([100, 300, 200, 100_000, 100])).toBe(200);
    expect(usualAmount([1, 2, 3, 4, 5, 6])).toBe(4);
  });

  it('is large only above ten times', () => {
    expect(isLarge(1000, 100)).toBe(false);
    expect(isLarge(1001, 100)).toBe(true);
  });

  it('needs more than five in ten minutes', () => {
    const minutes = (...list: number[]) => list.map((n) => n * MINUTE);
    expect(crowdAround(minutes(0, 1, 2, 3, 4), 0)).toBeUndefined();
    expect(crowdAround(minutes(0, 2, 4, 6, 8, 10), 0)).toEqual({ from: 0, to: 10 * MINUTE });
    expect(crowdAround(minutes(0, 2, 4, 6, 8, 10.1), 0)).toBeUndefined();
    // A crowd that this payment is not part of.
    expect(crowdAround(minutes(0, 11, 12, 13, 14, 15, 16), 0)).toBeUndefined();
  });

  it('knows what a changed bank account is', () => {
    const at = new Date();
    const account = (last4: string) => ({ bankName: 'GTBank', last4, readyAt: at, createdAt: at });
    expect(lastChange([account('1111')])).toBeUndefined();
    expect(lastChange([account('1111'), account('1111')])).toBeUndefined();
    const accounts = [account('2222'), account('2222'), account('1111')];
    expect(lastChange(accounts)).toEqual({ now: accounts[1], before: accounts[2] });
  });
});

describe('flags', () => {
  let api: TestApp;
  let tools: ReturnType<typeof shopTools>;
  let shop: TestShop;
  let cookie: string;

  beforeEach(async () => {
    api = await createTestApp();
    tools = shopTools(api);
    shop = await tools.openShop('Mama Chidi');
    const password = await saveAdmin(api.pool, api.config, 'ada');
    const reply = await api.app.inject({
      method: 'POST',
      url: '/admin/sign-in',
      payload: { username: 'ada', password },
    });
    cookie = String(reply.headers['set-cookie']).split(';')[0]!;
  });
  afterEach(() => api.close());

  let made = 0;
  /** A customer pays through the real webhook, some minutes ago. */
  async function pay(kobo: number, minutesAgo: number, senderName = `Person ${made}`) {
    made += 1;
    await api.simulator.deliver(
      api.simulator.paymentWebhook({
        accountNumber: shop.number,
        amountKobo: kobo,
        reference: `SIM-TEST-${made}`,
        senderName,
        senderBank: 'OPay',
        paidAt: new Date(Date.now() - minutesAgo * MINUTE).toISOString(),
      }),
    );
    await tools.processAll();
  }
  const ordinary = async (count = 5) => {
    for (let i = 0; i < count; i += 1) await pay(100_000, 300 - i * 20);
  };
  const check = () => checkForFraud(api.pool, api.app.log);
  const list = async (show = 'waiting') =>
    (await api.call('GET', `/admin/flags?show=${show}`, undefined, { cookie })).body as {
      waiting: number;
      flags: Flag[];
    };
  const review = (id: string, body: object) =>
    api.call('POST', `/admin/flags/${id}/review`, body, { cookie });
  const reasons = async () => (await list()).flags.map(({ reason }) => reason);

  it('flags a payment above ten times the usual, once, and still credits it', async () => {
    await ordinary();
    await pay(1_000_000, 10);
    await pay(1_000_001, 5);
    await check();
    await check();
    expect(await reasons()).toMatchObject([
      { kind: 'large_payment', amountKobo: 1_000_001, usualKobo: 100_000 },
    ]);
    const balance = await tools.get('/balance', shop.token);
    expect(balance.body.availableKobo).toBe(2_500_001);
  });

  it('says nothing about size until a shop has a usual amount', async () => {
    await ordinary(4);
    await pay(50_000_000, 5);
    await check();
    expect(await reasons()).toEqual([]);
  });

  it('does not count another shop’s payments', async () => {
    await ordinary();
    const other = await tools.openShop('Bola Fabrics');
    shop = other;
    await pay(50_000_000, 5);
    await check();
    expect(await reasons()).toEqual([]);
  });

  it('flags six payments from one sender once, and lets more of them join', async () => {
    for (const minutes of [9, 8, 7, 6, 5]) await pay(100_000, minutes, 'Sade Bello');
    await check();
    expect(await reasons()).toEqual([]);

    await pay(100_000, 4, 'Sade Bello');
    await check();
    await pay(100_000, 3, 'Sade Bello');
    await pay(100_000, 2, 'Sade Bello');
    await check();
    expect(await reasons()).toMatchObject([
      { kind: 'many_payments', senderName: 'Sade Bello', count: 8, totalKobo: 800_000 },
    ]);
  });

  it('goes by when they paid, not when the webhook came', async () => {
    // An outage ends, and six payments made over an hour all land together.
    for (const minutes of [60, 50, 40, 30, 20, 10]) await pay(100_000, minutes, 'Sade Bello');
    await check();
    expect(await reasons()).toEqual([]);
  });

  it('flags the same crowd once when several servers check together', async () => {
    for (const minutes of [9, 8, 7, 6, 5, 4]) await pay(100_000, minutes, 'Sade Bello');
    const { rows } = await api.pool.query('select id from payments');
    // Nothing can be flagged until all six checks are under way, each on its own server.
    const holder = await api.pool.connect();
    await holder.query('begin; lock table flags in share mode');
    const checks = rows.map(({ id }) =>
      oneAtATime(api.pool, (tx) => checkPayment(tx, id as string)),
    );
    await vi.waitFor(async () => {
      const waiting = await holder.query(
        `select count(distinct pid)::int as count from pg_locks where not granted
         and database = (select oid from pg_database where datname = current_database())`,
      );
      expect(waiting.rows[0].count).toBe(6);
    }, 5000);
    await holder.query('commit');
    holder.release();
    await Promise.all(checks);
    expect((await list()).waiting).toBe(1);
  });

  it('runs as a job, on what the demo command makes', async () => {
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
      await api.call('POST', '/dev/suspicious-payments', { accountNumber: shop.number });
      await tools.processAll();
      await jobs.runNow('check-for-fraud');
      await vi.waitFor(async () => expect((await list()).waiting).toBe(2), 10_000);
      expect((await reasons()).map(({ kind }) => kind).sort()).toEqual([
        'large_payment',
        'many_payments',
      ]);
    } finally {
      await jobs.stop();
    }
  });

  describe('withdrawals', () => {
    async function useBank(last4: string) {
      const { rows } = await api.pool.query(
        `insert into bank_accounts (shop_id, bank_name, last4, recipient_ref, ready_at)
         values ($1, 'GTBank', $2, 'test', now()) returning id`,
        [shop.id, last4],
      );
      return rows[0].id as string;
    }
    async function withdraw(bankAccountId: string, hoursLater = 1) {
      await api.pool.query(
        `insert into withdrawals (shop_id, bank_account_id, amount_kobo, fee_kobo, reference,
                                  status, created_at)
         values ($1, $2, 500000, 2500, gen_random_uuid(), 'success',
                 now() + make_interval(hours => $3))`,
        [shop.id, bankAccountId, hoursLater],
      );
    }

    it('flags one soon after a change', async () => {
      await useBank('1111');
      await withdraw(await useBank('2222'));
      await check();
      expect(await reasons()).toMatchObject([
        { kind: 'new_bank_account', account: 'GTBank, ending 2222', before: 'GTBank, ending 1111' },
      ]);
    });

    it('leaves the first account, the same account again, and a day later alone', async () => {
      await withdraw(await useBank('1111'));
      await withdraw(await useBank('1111'));
      await withdraw(await useBank('2222'), 25);
      await check();
      expect(await reasons()).toEqual([]);
    });

    it('judges it by the account it went to, not one added since', async () => {
      const first = await useBank('1111');
      await withdraw(first);
      await useBank('2222');
      await check();
      expect(await reasons()).toEqual([]);
    });
  });

  describe('reviewing', () => {
    beforeEach(async () => {
      await ordinary();
      await pay(5_000_000, 5);
      await check();
    });

    it('keeps who decided what, and one person decides', async () => {
      const [flag] = (await list()).flags;
      const replies = await Promise.all([
        review(flag!.id, { result: 'suspicious', note: ' Call them ' }),
        review(flag!.id, { result: 'fine' }),
      ]);
      expect(replies.map(({ status }) => status).sort()).toEqual([204, 409]);
      expect(await list()).toEqual({ waiting: 0, flags: [] });
      const [done] = (await list('reviewed')).flags;
      expect(done!.review?.by).toBe('ada');
      const { rows } = await api.pool.query(
        `select about, shop_id from audit_log where action = 'flag_reviewed'`,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].shop_id).toBeNull();
    });

    it('never tells the shop', async () => {
      const [flag] = (await list()).flags;
      await review(flag!.id, { result: 'suspicious', note: 'Call them' });
      for (const url of ['/activity', '/payments', '/balance', '/shops/current']) {
        const { status, body } = await tools.get(url, shop.token);
        expect(status).toBe(200);
        expect(JSON.stringify(body)).not.toMatch(/flag|suspicious|checkedAt/i);
      }
    });

    it('refuses a flag or an answer that does not exist', async () => {
      const id = '00000000-0000-4000-8000-000000000000';
      expect((await review(id, { result: 'fine' })).status).toBe(404);
      const [flag] = (await list()).flags;
      expect((await review(flag!.id, { result: 'block' })).status).toBe(400);
    });
  });
});
