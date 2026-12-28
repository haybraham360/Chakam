import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

let api: TestApp;
let tools: ReturnType<typeof shopTools>;
let shopA: TestShop;
let shopB: TestShop;

beforeEach(async () => {
  api = await createTestApp();
  tools = shopTools(api);
  shopA = await tools.openShop('Mama Chidi');
  shopB = await tools.openShop('Bala Phones');
});
afterEach(() => api.close());

const ids = (page: { payments: { id: string }[] }) => page.payments.map(({ id }) => id);

describe('GET /payments', () => {
  it('gives 20 at a time, newest first, with nothing skipped or repeated', async () => {
    const added: string[] = [];
    for (let n = 0; n < 45; n += 1) {
      // Several share one time, as they would in a rush.
      const at = new Date(Date.UTC(2026, 11, 1, 9, Math.floor(n / 3))).toISOString();
      added.push(await tools.addPayment(shopA.id, { at }));
    }
    const first = (await tools.get('/payments', shopA.token)).body;
    expect(first.payments).toHaveLength(20);

    // New money arrives between pages. Page numbers would now repeat a row.
    const late = await tools.addPayment(shopA.id);
    const second = (await tools.get(`/payments?cursor=${first.nextCursor}`, shopA.token)).body;
    const third = (await tools.get(`/payments?cursor=${second.nextCursor}`, shopA.token)).body;
    expect(third.nextCursor).toBeNull();

    const seen = [...ids(first), ...ids(second), ...ids(third)];
    expect(seen).toHaveLength(45);
    expect(new Set(seen)).toEqual(new Set(added));
    expect(ids((await tools.get('/payments', shopA.token)).body)[0]).toBe(late);
  });

  it('keeps payments apart that landed within the same millisecond', async () => {
    for (let n = 0; n < 25; n += 1) {
      const micro = String(n).padStart(3, '0');
      await tools.addPayment(shopA.id, { at: `2026-12-01T09:00:00.000${micro}Z` });
    }
    const first = (await tools.get('/payments', shopA.token)).body;
    const second = (await tools.get(`/payments?cursor=${first.nextCursor}`, shopA.token)).body;
    expect(new Set([...ids(first), ...ids(second)]).size).toBe(25);
  });

  it('says there are no more when exactly 20 exist', async () => {
    for (let n = 0; n < 20; n += 1) await tools.addPayment(shopA.id);
    expect((await tools.get('/payments', shopA.token)).body.nextCursor).toBeNull();
  });

  it('filters by status', async () => {
    const notMatched = await tools.addPayment(shopA.id, { status: 'not_matched' });
    const partPaid = await tools.addPayment(shopA.id, { status: 'part_paid' });
    await tools.addPayment(shopA.id);
    expect(ids((await tools.get('/payments?filter=not_matched', shopA.token)).body)).toEqual([
      notMatched,
    ]);
    expect(ids((await tools.get('/payments?filter=part_paid', shopA.token)).body)).toEqual([
      partPaid,
    ]);
    expect(ids((await tools.get('/payments?filter=all', shopA.token)).body)).toHaveLength(3);
  });

  it('adds up each Lagos day in full, even when the page ends halfway through it', async () => {
    for (let n = 0; n < 22; n += 1) {
      await tools.addPayment(shopA.id, { at: '2026-12-02T09:00:00Z', kobo: 1_000 });
    }
    // 11:30 PM UTC on the 2nd is already the 3rd in Lagos.
    await tools.addPayment(shopA.id, { at: '2026-12-02T23:30:00Z', kobo: 500 });
    const { days } = (await tools.get('/payments', shopA.token)).body;
    expect(days).toEqual([
      { day: '2026-12-03', totalKobo: 500 },
      { day: '2026-12-02', totalKobo: 22_000 },
    ]);
  });

  it.each(['filter=everything', 'cursor=2'])('refuses ?%s', async (query) => {
    expect((await tools.get(`/payments?${query}`, shopA.token)).status).toBe(400);
  });

  it('is empty for a new shop', async () => {
    expect((await tools.get('/payments', shopA.token)).body).toEqual({
      payments: [],
      days: [],
      nextCursor: null,
    });
  });
});

describe('shop A cannot read shop B', () => {
  it('in the list, in the totals, or with a borrowed cursor', async () => {
    const theirs = await tools.addPayment(shopB.id);
    await tools.addPayment(shopB.id, { at: '2026-12-01T09:00:00Z' });
    const mine = await tools.addPayment(shopA.id, { kobo: 700 });
    const page = (await tools.get('/payments', shopA.token)).body;
    expect(ids(page)).toEqual([mine]);
    expect(page.days).toMatchObject([{ totalKobo: 700 }]);
    expect(ids((await tools.get(`/payments?cursor=${theirs}`, shopA.token)).body)).toEqual([]);
  });

  it('by payment id: the reply is the same as for a payment that does not exist', async () => {
    const theirs = await tools.addPayment(shopB.id);
    const stolen = await tools.get(`/payments/${theirs}`, shopA.token);
    expect(stolen.status).toBe(404);
    expect(stolen).toEqual(await tools.get(`/payments/${randomUUID()}`, shopA.token));
    expect(stolen).toEqual(await tools.get('/payments/not-an-id', shopA.token));
    expect((await tools.get(`/payments/${theirs}`, shopB.token)).status).toBe(200);
  });
});

describe('GET /payments/:id', () => {
  it('gives the payment to owner and staff', async () => {
    const id = await tools.addPayment(shopA.id);
    const expected = {
      id,
      amountKobo: 100_000,
      senderName: 'Tunde Bakare',
      senderBank: 'OPay',
      status: 'paid',
    };
    for (const token of [shopA.token, await tools.addStaff(shopA.id)]) {
      const { status, body } = await tools.get(`/payments/${id}`, token);
      expect(status).toBe(200);
      expect(body.payment).toMatchObject(expected);
    }
  });
});

describe('GET /balance', () => {
  it('gives the owner the ledger balance and what landed today', async () => {
    await tools.pay(shopA.number);
    await tools.pay(shopA.number, { amountKobo: 1_250_000 });
    await tools.processAll();
    expect(await tools.get('/balance', shopA.token)).toEqual({
      status: 200,
      body: { availableKobo: 1_750_000, today: { totalKobo: 1_750_000, count: 2 } },
    });
  });

  it('counts today from midnight in Lagos', async () => {
    const { rows } = await api.pool.query(
      `select date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos' as t`,
    );
    const midnight: number = rows[0].t.getTime();
    await tools.addPayment(shopA.id, { at: new Date(midnight).toISOString(), kobo: 300 });
    await tools.addPayment(shopA.id, { at: new Date(midnight - 1).toISOString(), kobo: 9_000 });
    expect((await tools.get('/balance', shopA.token)).body.today).toEqual({
      totalKobo: 300,
      count: 1,
    });
  });

  it('refuses staff', async () => {
    const reply = await tools.get('/balance', await tools.addStaff(shopA.id));
    expect(reply.status).toBe(403);
    expect(JSON.stringify(reply.body)).not.toContain('availableKobo');
  });
});

describe('who may ask', () => {
  it.each(['/payments', `/payments/${randomUUID()}`, '/balance'])('%s', async (url) => {
    expect((await tools.get(url)).status).toBe(401);
    // Signed in, but with no shop yet.
    const { accessToken } = await api.signIn();
    expect((await tools.get(url, accessToken)).status).toBe(403);
    // Removed from the shop.
    const staff = await tools.addStaff(shopA.id);
    await api.pool.query(`update memberships set status = 'removed' where role = 'staff'`);
    expect((await tools.get(url, staff)).status).toBe(403);
  });
});
