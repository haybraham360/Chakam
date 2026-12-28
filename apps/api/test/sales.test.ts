import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { expireSales } from '../src/modules/sales/sales';
import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

let api: TestApp;
let tools: ReturnType<typeof shopTools>;
let shopA: TestShop;

beforeEach(async () => {
  api = await createTestApp();
  tools = shopTools(api);
  shopA = await tools.openShop('Mama Chidi');
});
afterEach(() => api.close());

const post = (url: string, body: object, token = shopA.token, key?: string) =>
  api.call('POST', url, body, { token, key });
const start = (
  amountKobo = 500_000,
  options: { note?: string; token?: string; key?: string } = {},
) => post('/sales', { amountKobo, note: options.note }, options.token, options.key ?? randomUUID());
const startOk = async (amountKobo?: number, options?: Parameters<typeof start>[1]) => {
  const { status, body } = await start(amountKobo, options);
  expect(status).toBe(201);
  return body.sale;
};
const getSale = async (id: string, token = shopA.token) =>
  (await tools.get(`/sales/${id}`, token)).body.sale;
const openSales = async () => (await tools.get('/sales', shopA.token)).body.sales;
const latest = async (token = shopA.token) =>
  (await tools.get('/payments', token)).body.payments[0];
const land = async (amountKobo: number, senderName = 'Tunde Bakare') => {
  await tools.pay(shopA.number, { amountKobo, senderName });
  await tools.processAll();
  return latest();
};
const rows = async (sql: string, values?: unknown[]) => (await api.pool.query(sql, values)).rows;
const audit = () => rows('select action, sale_id, amount_kobo from audit_log order by id');
const age = (id: string, interval: string) =>
  rows(`update sales set created_at = now() - $2::interval where id = $1`, [id, interval]);
async function named(name: string) {
  const token = await tools.addStaff(shopA.id);
  await rows(
    `update users set name = $1 where name is null and id in (
    select user_id from memberships where role = 'staff')`,
    [name],
  );
  return token;
}

describe('POST /sales', () => {
  it('starts a sale, numbered from 1 in each shop', async () => {
    const shopB = await tools.openShop('Bala Phones');
    expect(await startOk(500_000, { note: '  Rice ' })).toMatchObject({
      number: 1,
      amountKobo: 500_000,
      receivedKobo: 0,
      note: 'Rice',
      status: 'waiting',
      startedBy: 'Test Owner',
      payments: [],
    });
    expect((await startOk()).number).toBe(2);
    expect((await startOk(500_000, { token: shopB.token })).number).toBe(1);
  });

  it('gives different numbers to sales started together, with none skipped', async () => {
    const sales = await Promise.all(Array.from({ length: 10 }, () => startOk()));
    expect(sales.map((sale) => sale.number).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it('makes one sale from a double tap', async () => {
    const key = randomUUID();
    const replies = await Promise.all(Array.from({ length: 5 }, () => start(500_000, { key })));
    expect(new Set(replies.map(({ body }) => body.sale.id)).size).toBe(1);
    expect(replies.every(({ status }) => status === 201)).toBe(true);
    expect(await openSales()).toHaveLength(1);
  });

  it('refuses the same key for a different sale', async () => {
    const key = randomUUID();
    await startOk(500_000, { key });
    expect(await start(700_000, { key })).toMatchObject({
      status: 422,
      body: { error: 'key_reused' },
    });
  });

  it('keeps one person’s keys apart from another’s', async () => {
    const key = randomUUID();
    const staff = await tools.addStaff(shopA.id);
    const first = await startOk(500_000, { key });
    expect((await startOk(500_000, { key, token: staff })).id).not.toBe(first.id);
  });

  it('needs a key', async () => {
    expect((await post('/sales', { amountKobo: 500_000 })).status).toBe(400);
  });

  it.each([
    [4_999, 400],
    [5_000, 201],
    [500_000_000, 201],
    [500_000_001, 400],
    [5_000.5, 400],
    [-5_000, 400],
  ])('%d kobo gives %d', async (amountKobo, status) => {
    expect((await start(amountKobo)).status).toBe(status);
  });
});

describe('a payment lands', () => {
  it('completes the one sale that needs it', async () => {
    const sale = await startOk();
    const payment = await land(500_000);
    expect(payment).toMatchObject({
      status: 'paid',
      sale: { id: sale.id, number: 1, startedBy: 'Test Owner' },
    });
    expect(await getSale(sale.id)).toMatchObject({
      status: 'paid',
      receivedKobo: 500_000,
      payments: [{ id: payment.id }],
    });
    expect(await openSales()).toEqual([]);
  });

  it('asks when two sales need the same amount', async () => {
    const [a, b] = [await startOk(), await startOk()];
    const payment = await land(500_000);
    expect(payment).toMatchObject({ status: 'not_matched', sale: null });
    for (const { id } of [a, b]) {
      expect(await getSale(id)).toMatchObject({
        status: 'waiting',
        possiblePayments: [{ id: payment.id }],
      });
    }
    await post(`/payments/${payment.id}/match`, { saleId: b.id });
    expect((await getSale(a.id)).possiblePayments).toEqual([]);
    expect((await getSale(b.id)).status).toBe('paid');
  });

  it('is not offered to a sale that started after it landed', async () => {
    await land(500_000);
    expect((await startOk()).possiblePayments).toEqual([]);
  });

  it('two at once never complete the same sale twice', async () => {
    const sale = await startOk();
    await Promise.all([tools.pay(shopA.number), tools.pay(shopA.number)]);
    await Promise.all([tools.processAll(), tools.processAll(), tools.processAll()]);
    expect(await getSale(sale.id)).toMatchObject({ status: 'paid', receivedKobo: 500_000 });
    const all = (await tools.get('/payments', shopA.token)).body.payments;
    expect(all.map((p: { status: string }) => p.status).sort()).toEqual(['not_matched', 'paid']);
  });

  it('never matches another shop’s sale', async () => {
    const shopB = await tools.openShop('Bala Phones');
    const theirs = await startOk(500_000, { token: shopB.token });
    expect((await land(500_000)).status).toBe('not_matched');
    expect((await getSale(theirs.id, shopB.token)).status).toBe('waiting');
  });

  it('credits the shop the same whether it matched or not', async () => {
    await startOk();
    await land(500_000);
    await land(70_000);
    expect((await tools.get('/balance', shopA.token)).body.availableKobo).toBe(570_000);
    expect(await rows('select kind, count(*)::int from ledger_transactions group by 1')).toEqual([
      { kind: 'payment_received', count: 2 },
    ]);
  });
});

describe('POST /payments/:id/match', () => {
  const match = (paymentId: string, saleId: string, token?: string) =>
    post(`/payments/${paymentId}/match`, { saleId }, token);

  it('₦3,000 then ₦2,000 completes a ₦5,000 sale', async () => {
    const sale = await startOk();
    const first = await land(300_000);
    expect((await match(first.id, sale.id)).body.sale).toMatchObject({
      status: 'part_paid',
      receivedKobo: 300_000,
    });
    expect((await latest()).status).toBe('part_paid');

    await land(200_000);
    const done = await getSale(sale.id);
    expect(done).toMatchObject({ status: 'paid', receivedKobo: 500_000 });
    expect(done.payments.map((p: { status: string }) => p.status)).toEqual(['paid', 'paid']);
  });

  it('counts more than the price as paid', async () => {
    const sale = await startOk();
    const payment = await land(550_000);
    expect((await match(payment.id, sale.id)).body.sale).toMatchObject({
      status: 'paid',
      receivedKobo: 550_000,
    });
  });

  it('two staff at once: one wins, the other is told who did it', async () => {
    const blessing = await named('Blessing Eze');
    const sadiq = await named('Sadiq Musa');
    for (let round = 0; round < 5; round += 1) {
      const [a, b] = [await startOk(), await startOk()];
      const payment = await land(500_000);
      const replies = await Promise.all([
        match(payment.id, a.id, blessing),
        match(payment.id, b.id, sadiq),
      ]);
      const won = replies.findIndex(({ status }) => status === 200);
      expect(replies[1 - won]).toMatchObject({
        status: 409,
        body: {
          error: 'already_matched',
          message: `${won === 0 ? 'Blessing' : 'Sadiq'} already matched this.`,
        },
      });
      const [saleA, saleB] = [await getSale(a.id), await getSale(b.id)];
      expect([saleA.receivedKobo, saleB.receivedKobo].sort()).toEqual([0, 500_000]);
      await post(`/sales/${(won === 0 ? b : a).id}/cancel`, {});
    }
  });

  it('gives the same answer when the first reply got lost', async () => {
    const sale = await startOk();
    const payment = await land(300_000);
    await match(payment.id, sale.id);
    expect(await match(payment.id, sale.id)).toMatchObject({
      status: 200,
      body: { sale: { receivedKobo: 300_000 } },
    });
  });

  it('says so when Chakam matched it by itself', async () => {
    await startOk();
    const payment = await land(500_000);
    const other = await startOk();
    expect(await match(payment.id, other.id)).toMatchObject({
      status: 409,
      body: { message: 'This payment is already matched to sale #1.' },
    });
  });

  it.each(['paid', 'cancelled'])('refuses a %s sale', async (status) => {
    const sale = await startOk();
    if (status === 'paid') await land(500_000);
    else await post(`/sales/${sale.id}/cancel`, {});
    const payment = await land(700);
    expect(await match(payment.id, sale.id)).toMatchObject({
      status: 409,
      body: { error: 'sale_closed' },
    });
    expect((await latest()).status).toBe('not_matched');
  });

  it('cannot use another shop’s payment or sale', async () => {
    const shopB = await tools.openShop('Bala Phones');
    const mine = await startOk();
    const theirs = await startOk(700_000, { token: shopB.token });
    const payment = await land(300_000);
    expect((await match(payment.id, theirs.id)).status).toBe(404);
    expect((await match(payment.id, theirs.id, shopB.token)).status).toBe(404);
    expect((await match(payment.id, mine.id, shopB.token)).status).toBe(404);
    expect((await latest()).status).toBe('not_matched');
  });
});

describe('POST /sales/:id/cancel', () => {
  it('cancels, and saves who did it once', async () => {
    const sale = await startOk();
    for (let tap = 0; tap < 2; tap += 1) {
      expect(await post(`/sales/${sale.id}/cancel`, {})).toMatchObject({
        status: 200,
        body: { sale: { status: 'cancelled' } },
      });
    }
    expect((await audit()).filter((row) => row.action === 'sale_cancelled')).toEqual([
      { action: 'sale_cancelled', sale_id: sale.id, amount_kobo: '500000' },
    ]);
    expect((await land(500_000)).status).toBe('not_matched');
  });

  it('is refused once money has come in', async () => {
    const part = await startOk();
    await post(`/payments/${(await land(300_000)).id}/match`, { saleId: part.id });
    const paid = await startOk(900_000);
    await land(900_000);
    for (const { id } of [part, paid]) {
      expect((await post(`/sales/${id}/cancel`, {})).status).toBe(409);
    }
  });

  it('or the payment wins a race, never both', async () => {
    for (let round = 0; round < 5; round += 1) {
      const sale = await startOk();
      await tools.pay(shopA.number);
      const [cancel] = await Promise.all([
        post(`/sales/${sale.id}/cancel`, {}),
        tools.processAll(),
      ]);
      const { status } = await getSale(sale.id);
      expect(status).toBe(cancel.status === 200 ? 'cancelled' : 'paid');
      expect((await latest()).status).toBe(status === 'paid' ? 'paid' : 'not_matched');
    }
  });
});

describe('POST /sales/:id/accept-part', () => {
  it('closes the sale, and saves who accepted how much', async () => {
    const sale = await startOk();
    expect((await post(`/sales/${sale.id}/accept-part`, {})).status).toBe(409);
    await post(`/payments/${(await land(300_000)).id}/match`, { saleId: sale.id });
    for (let tap = 0; tap < 2; tap += 1) {
      expect(await post(`/sales/${sale.id}/accept-part`, {})).toMatchObject({
        status: 200,
        body: { sale: { status: 'accepted_short', receivedKobo: 300_000 } },
      });
    }
    expect((await latest()).status).toBe('paid');
    expect((await audit()).filter((row) => row.action === 'sale_part_accepted')).toEqual([
      { action: 'sale_part_accepted', sale_id: sale.id, amount_kobo: '300000' },
    ]);
    // The rest arriving late has nowhere to go by itself.
    expect((await land(200_000)).status).toBe('not_matched');
  });
});

describe('after 24 hours', () => {
  it('open sales expire, and their money becomes not matched', async () => {
    const [part, waiting, fresh] = [await startOk(), await startOk(700_000), await startOk()];
    await post(`/payments/${(await land(300_000)).id}/match`, { saleId: part.id });
    await age(part.id, '24 hours 1 minute');
    await age(waiting.id, '24 hours 1 minute');
    await age(fresh.id, '23 hours');

    await expireSales(api.pool, api.live.announce);
    expect(await getSale(part.id)).toMatchObject({ status: 'expired', payments: [] });
    expect((await getSale(waiting.id)).status).toBe('expired');
    expect((await getSale(fresh.id)).status).toBe('waiting');
    expect(await latest()).toMatchObject({ status: 'not_matched', sale: null });
    expect((await tools.get('/balance', shopA.token)).body.availableKobo).toBe(300_000);
  });
});

describe('who may see and change sales', () => {
  it('staff can do everything here', async () => {
    const staff = await tools.addStaff(shopA.id);
    const sale = await startOk(500_000, { token: staff });
    expect((await tools.get('/sales', staff)).body.sales).toHaveLength(1);
    expect((await post(`/sales/${sale.id}/cancel`, {}, staff)).status).toBe(200);
  });

  it('another shop gets 404, the same as for a sale that does not exist', async () => {
    const shopB = await tools.openShop('Bala Phones');
    const { id } = await startOk();
    const missing = await tools.get(`/sales/${randomUUID()}`, shopB.token);
    expect(missing.status).toBe(404);
    expect(await tools.get(`/sales/${id}`, shopB.token)).toEqual(missing);
    expect(await tools.get('/sales/nonsense', shopB.token)).toEqual(missing);
    expect((await tools.get('/sales', shopB.token)).body.sales).toEqual([]);
    for (const action of ['cancel', 'accept-part']) {
      expect((await post(`/sales/${id}/${action}`, {}, shopB.token)).status).toBe(404);
    }
    expect((await getSale(id)).status).toBe('waiting');
  });

  it('nobody without signing in', async () => {
    expect((await tools.get('/sales')).status).toBe(401);
    expect((await api.call('POST', '/sales', { amountKobo: 500_000 })).status).toBe(401);
  });
});

describe('sale.updated', () => {
  it('is announced after every change', async () => {
    const announce = vi.spyOn(api.live, 'announce');
    const heard = () =>
      announce.mock.calls.flatMap(([, message]) =>
        message.type === 'sale.updated' ? [message.saleId] : [],
      );
    const sale = await startOk();
    expect(heard()).toEqual([sale.id]);
    await post(`/payments/${(await land(300_000)).id}/match`, { saleId: sale.id });
    expect(heard()).toHaveLength(2);
    await land(200_000);
    expect(heard()).toHaveLength(3);
    const second = await startOk();
    await post(`/sales/${second.id}/cancel`, {});
    expect(heard().slice(3)).toEqual([second.id, second.id]);
  });
});
