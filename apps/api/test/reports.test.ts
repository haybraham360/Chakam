import { randomUUID } from 'node:crypto';

import { formatNaira, lagosDay, type DailyReport } from '@chakam/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { describe as sentenceFor } from '../src/modules/reports/reports';
import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

let api: TestApp;
let tools: ReturnType<typeof shopTools>;
let shop: TestShop;

beforeEach(async () => {
  api = await createTestApp();
  tools = shopTools(api);
  shop = await tools.openShop('Mama Chidi');
});
afterEach(() => api.close());

const report = async (query = '', token = shop.token) =>
  (await tools.get(`/reports/daily${query}`, token)).body as DailyReport;
const startSale = async (token: string, amountKobo: number) =>
  (await api.call('POST', '/sales', { amountKobo, note: '' }, { token, key: randomUUID() })).body
    .sale as { id: string; number: number };

async function pay(amountKobo: number) {
  await tools.pay(shop.number, { amountKobo });
  await tools.processAll();
}

/** Too little for the sale, so someone has to say which sale it was for. */
async function payPart(saleId: string, amountKobo: number) {
  await pay(amountKobo);
  const [payment] = (await tools.get('/payments', shop.token)).body.payments;
  const body = { saleId };
  const url = `/payments/${payment.id}/match`;
  expect((await api.call('POST', url, body, { token: shop.token })).status).toBe(200);
}

describe('GET /reports/daily', () => {
  it('adds up on a day with matched, part paid and unmatched payments', async () => {
    const staff = await tools.addStaff(shop.id);
    await pay(230_000); // Nobody has started a sale.
    await startSale(shop.token, 400_000);
    await pay(400_000);
    await startSale(staff, 900_000);
    await pay(900_000);
    const { id } = await startSale(staff, 500_000);
    await payPart(id, 300_000);

    const today = await report();
    expect(today).toMatchObject({
      day: lagosDay(Date.now()),
      count: 4,
      totalKobo: 1_830_000,
      matchedKobo: 1_300_000,
      partPaidKobo: 300_000,
      notMatchedKobo: 230_000,
    });
    // The staff member confirmed more, so they come first.
    expect(today.people.map((person) => person.totalKobo)).toEqual([1_200_000, 400_000]);
    const people = today.people.reduce((total, person) => total + person.totalKobo, 0);
    expect(people + today.notMatchedKobo).toBe(today.totalKobo);
  });

  it('counts from midnight to midnight in Lagos', async () => {
    // Lagos is one hour ahead of UTC.
    await tools.addPayment(shop.id, { at: '2026-03-04T22:59:59.999Z', kobo: 1 });
    await tools.addPayment(shop.id, { at: '2026-03-04T23:00:00.000Z', kobo: 20 });
    await tools.addPayment(shop.id, { at: '2026-03-05T22:59:59.999Z', kobo: 300 });
    await tools.addPayment(shop.id, { at: '2026-03-05T23:00:00.000Z', kobo: 4000 });
    expect(await report('?date=2026-03-05')).toMatchObject({ totalKobo: 320, count: 2 });
  });

  it('is all zero on a quiet day, and never shows another shop', async () => {
    const other = await tools.openShop('Bala Phones');
    await tools.addPayment(other.id);
    expect(await report()).toMatchObject({ totalKobo: 0, count: 0, people: [] });
  });

  it.each(['?date=yesterday', '?date=2026-02-30'])('refuses %s', async (query) => {
    expect((await tools.get(`/reports/daily${query}`, shop.token)).status).toBe(400);
  });
});

describe('GET /activity', () => {
  it('says who did what, newest first', async () => {
    const { number, id } = await startSale(shop.token, 500_000);
    await payPart(id, 300_000);
    await api.call('POST', `/sales/${id}/accept-part`, {}, { token: shop.token });
    const invited = { name: 'Blessing Ade', phone: '08031112222' };
    await api.call('POST', '/staff/invites', invited, { token: shop.token });

    const { items } = (await tools.get('/activity', shop.token)).body;
    const sentences = items.map((item: { sentence: string }) => item.sentence);
    expect(sentences.slice(0, 2)).toEqual([
      'Test invited Blessing Ade',
      `Test accepted ${formatNaira(300_000)} for sale #${number}`,
    ]);
    expect(sentences).toContain('Test opened the shop');
  });

  it('gives every entry once, page by page', async () => {
    await api.pool.query(
      `insert into audit_log (shop_id, action, about)
       select $1, 'staff_removed', 'Person ' || n from generate_series(1, 70) n`,
      [shop.id],
    );
    const seen: number[] = [];
    let cursor: number | null = null;
    do {
      const query: string = cursor ? `?cursor=${cursor}` : '';
      const { body } = await tools.get(`/activity${query}`, shop.token);
      seen.push(...body.items.map((item: { id: number }) => item.id));
      cursor = body.nextCursor;
    } while (cursor);
    const { rows } = await api.pool.query('select count(*)::int as total from audit_log');
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(rows[0].total);
    expect(seen).toEqual([...seen].sort((a, b) => b - a));
  });

  it('names the evening payout when nobody asked for the withdrawal', () => {
    const entry = { who: null, about: null, sale: null, amountKobo: 1_000_000 };
    expect(sentenceFor({ ...entry, action: 'evening_payout_sent' })).toBe(
      '₦10,000 was sent by the evening payout',
    );
  });
});
