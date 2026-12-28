import { randomUUID } from 'node:crypto';

import { processWaitingEvents } from '../src/modules/payments/process';
import type { TestApp } from './app';

/** Two people and their shops, plus the shortcuts that tests about payments need. */
export function shopTools(api: TestApp) {
  async function openShop(shopName: string) {
    const { accessToken: token, refreshToken } = await api.signIn();
    const body = { shopName, ownerName: 'Test Owner', bvn: '22200000001' };
    const { shop } = (await api.call('POST', '/shops', body, { token })).body;
    return { token, refreshToken, id: shop.id as string, number: shop.account.number as string };
  }

  /** Straight into the database. staff.test.ts covers joining with an invite. */
  async function addStaff(shopId: string) {
    const { accessToken: token, user } = await api.signIn();
    await api.pool.query(
      `insert into memberships (user_id, shop_id, role)
       select id, $2, 'staff' from users where phone = $1`,
      [user.phone, shopId],
    );
    return token;
  }

  /** A payment row by itself, for testing lists. `at` is when it landed. */
  async function addPayment(
    shopId: string,
    { at = new Date().toISOString(), kobo = 100_000, status = 'paid' } = {},
  ) {
    const { rows } = await api.pool.query(
      `insert into payments (shop_id, amount_kobo, sender_name, sender_bank, provider,
                             provider_ref, status, paid_at, created_at)
       values ($1, $2, 'Tunde Bakare', 'OPay', 'simulator', $3, $4, $5, $5) returning id`,
      [shopId, kobo, randomUUID(), status, at],
    );
    return rows[0].id as string;
  }

  return {
    openShop,
    addStaff,
    addPayment,
    get: (url: string, token?: string) => api.call('GET', url, undefined, { token }),
    pay: (accountNumber: string, options: object = {}) =>
      api.call('POST', '/dev/simulate-payment', { accountNumber, amountKobo: 500_000, ...options }),
    processAll: () => processWaitingEvents(api.pool, api.providers, api.app.log, api.live.announce),
  };
}

export type TestShop = Awaited<ReturnType<ReturnType<typeof shopTools>['openShop']>>;
