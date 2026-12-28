import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { startJobs } from '../src/jobs';
import { processEvent, processWaitingEvents } from '../src/modules/payments/process';
import { signWebhook } from '../src/providers/signature';
import { createTestApp, testConfig, type TestApp } from './app';

let api: TestApp;
let shop: { id: string; account: { number: string } };

beforeEach(async () => {
  api = await createTestApp();
  shop = await openShop();
});
afterEach(() => api.close());

async function openShop() {
  const { accessToken: token } = await api.signIn();
  const body = { shopName: 'Mama Chidi', ownerName: 'Chidinma Okafor', bvn: '22200000001' };
  return (await api.call('POST', '/shops', body, { token })).body.shop;
}

const payment = (changes: object = {}) => ({
  id: 'evt_1',
  type: 'payment.received',
  data: {
    reference: 'sim_8f2c',
    accountNumber: shop.account.number,
    amountKobo: 500_000,
    senderName: 'Tunde Bakare',
    senderBank: 'OPay',
    paidAt: '2026-12-28T13:14:00.000Z',
    ...changes,
  },
});

async function send(
  event: object,
  { secret = testConfig().SIMULATOR_WEBHOOK_SECRET, age = 0 } = {},
) {
  const body = Buffer.from(JSON.stringify(event));
  const signature = signWebhook(body, secret, Math.floor(Date.now() / 1000) - age);
  const response = await api.app.inject({
    method: 'POST',
    url: '/webhooks/simulator',
    payload: body,
    headers: { 'content-type': 'application/json', 'simulator-signature': signature },
  });
  return response.statusCode;
}

const processAll = () =>
  processWaitingEvents(api.pool, api.providers, api.app.log, api.live.announce);
const rows = async (sql: string) => (await api.pool.query(sql)).rows;
const events = () => rows('select status, note from provider_events order by received_at');
const saved = async () => ({
  payments: (await rows('select id from payments')).length,
  movements: (await rows('select id from ledger_transactions')).length,
  balance: Number(
    (
      await rows(`select sum(balance_kobo) as total from ledger_accounts where shop_id is not null`)
    )[0].total,
  ),
});

describe('a webhook', () => {
  it('makes one payment and one ledger transaction', async () => {
    expect(await send(payment())).toBe(200);
    // Replied before doing the work.
    expect(await events()).toEqual([{ status: 'received', note: null }]);
    expect(await saved()).toEqual({ payments: 0, movements: 0, balance: 0 });

    await processAll();
    expect(await saved()).toEqual({ payments: 1, movements: 1, balance: 500_000 });
    expect(await events()).toEqual([{ status: 'done', note: null }]);
    expect(await rows('select * from payments')).toMatchObject([
      {
        shop_id: shop.id,
        amount_kobo: '500000',
        sender_name: 'Tunde Bakare',
        sender_bank: 'OPay',
        provider: 'simulator',
        provider_ref: 'sim_8f2c',
        status: 'not_matched',
        sale_id: null,
        paid_at: new Date('2026-12-28T13:14:00.000Z'),
      },
    ]);
    expect(await rows('select kind, reference from ledger_transactions')).toEqual([
      { kind: 'payment_received', reference: 'simulator:sim_8f2c' },
    ]);
  });

  it('sent ten times at once still makes one', async () => {
    const replies = await Promise.all(Array.from({ length: 10 }, () => send(payment())));
    // Always 200, or the provider would keep sending it.
    expect(new Set(replies)).toEqual(new Set([200]));
    await Promise.all(Array.from({ length: 5 }, processAll));
    expect(await saved()).toEqual({ payments: 1, movements: 1, balance: 500_000 });
  });

  it('for the same payment under another event id still makes one', async () => {
    await send(payment());
    await send({ ...payment(), id: 'evt_2' });
    await Promise.all([processAll(), processAll()]);
    expect(await saved()).toEqual({ payments: 1, movements: 1, balance: 500_000 });
    expect(await events()).toEqual([
      { status: 'done', note: null },
      { status: 'done', note: null },
    ]);
  });

  it('that reuses a reference for a different amount is left for a person', async () => {
    await send(payment());
    await processAll();
    await send({ ...payment({ amountKobo: 900_000 }), id: 'evt_2' });
    await processAll();
    expect(await saved()).toEqual({ payments: 1, movements: 1, balance: 500_000 });
    expect((await events())[1]).toEqual({ status: 'needs_review', note: 'reference_reused' });
  });

  it('credits only the shop that owns the account number', async () => {
    const other = await openShop();
    await send(payment({ accountNumber: other.account.number }));
    await processAll();
    expect(await rows('select shop_id from payments')).toEqual([{ shop_id: other.id }]);
  });
});

describe('a webhook that is refused', () => {
  it('has a wrong signature or an old time, and nothing is stored', async () => {
    expect(await send(payment(), { secret: 'someone-else' })).toBe(401);
    expect(await send(payment(), { age: 301 })).toBe(401);
    const unsigned = await api.app.inject({
      method: 'POST',
      url: '/webhooks/simulator',
      payload: payment(),
    });
    expect(unsigned.statusCode).toBe(401);
    expect(await events()).toEqual([]);
  });

  it('is checked before it is read, so broken JSON with no signature gets 401', async () => {
    const response = await api.app.inject({
      method: 'POST',
      url: '/webhooks/simulator',
      payload: '{broken',
      headers: { 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(401);
  });
});

describe('money is never dropped silently', () => {
  it('keeps an unknown account number for review', async () => {
    await send(payment({ accountNumber: '9000000000' }));
    await processAll();
    expect(await events()).toEqual([{ status: 'needs_review', note: 'unknown_account' }]);
    expect(await saved()).toEqual({ payments: 0, movements: 0, balance: 0 });
  });

  it.each([{ amountKobo: 10.5 }, { amountKobo: 0 }, { amountKobo: '500000' }, { reference: '' }])(
    'keeps a signed event we cannot read: %j',
    async (changes) => {
      expect(await send(payment(changes))).toBe(200);
      await processAll();
      expect(await events()).toEqual([{ status: 'needs_review', note: 'unreadable' }]);
      expect((await saved()).balance).toBe(0);
    },
  );

  it('ignores kinds of event we do not use', async () => {
    await send({ id: 'evt_9', type: 'customer.updated', data: {} });
    await processAll();
    expect(await events()).toEqual([{ status: 'ignored', note: null }]);
  });

  it('keeps the exact bytes that were signed', async () => {
    await send(payment());
    expect((await rows('select raw_body from provider_events'))[0].raw_body).toBe(
      JSON.stringify(payment()),
    );
  });
});

describe('a crash halfway', () => {
  it('saves nothing, and the sweeper finishes it later', async () => {
    await send(payment());
    // The payment row goes in, then the ledger breaks.
    await api.owner.query(`
      create function break_it() returns trigger language plpgsql as $$
      begin raise exception 'Power cut'; end $$;
      create trigger power_cut before insert on ledger_entries
        for each row execute function break_it();`);
    const [event] = await rows('select id from provider_events');
    await expect(
      processEvent(api.pool, api.providers, event.id, api.live.announce),
    ).rejects.toThrow('Power cut');
    expect(await saved()).toEqual({ payments: 0, movements: 0, balance: 0 });
    expect(await events()).toEqual([{ status: 'received', note: null }]);

    // Still broken: the sweeper reports it and carries on.
    await processAll();
    expect(await events()).toEqual([{ status: 'received', note: null }]);

    await api.owner.query('drop trigger power_cut on ledger_entries');
    await processAll();
    expect(await saved()).toEqual({ payments: 1, movements: 1, balance: 500_000 });
  });
});

describe('the job runner', () => {
  it('processes a payment by itself soon after the webhook', async () => {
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
    api.onEventSaved((id) => jobs.processEvent(id));
    try {
      await send(payment());
      await expect.poll(saved, { timeout: 5_000, interval: 100 }).toMatchObject({ payments: 1 });
    } finally {
      await jobs.stop();
    }
  }, 20_000);

  it('does not matter if it cannot be reached: the reply is still 200', async () => {
    api.onEventSaved(() => Promise.reject(new Error('Queue is down')));
    expect(await send(payment())).toBe(200);
    await processAll();
    expect((await saved()).payments).toBe(1);
  });
});

describe('POST /dev/simulate-payment', () => {
  const simulate = (options: object = {}) =>
    api.call('POST', '/dev/simulate-payment', {
      accountNumber: shop.account.number,
      amountKobo: 500_000,
      ...options,
    });

  it('sends a real signed webhook', async () => {
    expect(await simulate({ senderName: 'Aisha Bello', senderBank: 'GTBank' })).toMatchObject({
      status: 200,
      body: { replies: [200] },
    });
    await processAll();
    expect(await rows('select sender_name, sender_bank from payments')).toEqual([
      { sender_name: 'Aisha Bello', sender_bank: 'GTBank' },
    ]);
  });

  it('can send a duplicate', async () => {
    expect((await simulate({ duplicate: true })).body.replies).toEqual([200, 200]);
    await processAll();
    expect(await saved()).toEqual({ payments: 1, movements: 1, balance: 500_000 });
  });

  it('can send a bad signature', async () => {
    expect((await simulate({ badSignature: true })).body.replies).toEqual([401]);
    expect(await events()).toEqual([]);
  });

  it('can send it late', async () => {
    expect((await simulate({ delaySeconds: 1 })).status).toBe(202);
    expect(await events()).toEqual([]);
    await expect.poll(events, { timeout: 3_000, interval: 100 }).toHaveLength(1);
  });

  it('makes a new payment each time', async () => {
    await simulate();
    await simulate();
    await processAll();
    expect((await saved()).balance).toBe(1_000_000);
  });

  it('does not exist on the public demo', async () => {
    const demo = await createTestApp({ DEMO_MODE: 'true' });
    try {
      const reply = await demo.call('POST', '/dev/simulate-payment', {});
      expect(reply.status).toBe(404);
    } finally {
      await demo.close();
    }
  });
});

describe('server logs', () => {
  it('never contain a full account number or the sender', async () => {
    await send(payment());
    await send({ ...payment({ accountNumber: '9000000000' }), id: 'evt_2' });
    await processAll();
    const logs = api.logs.join('\n');
    for (const secret of [shop.account.number, '9000000000', 'Tunde Bakare']) {
      expect(logs).not.toContain(secret);
    }
  });
});
