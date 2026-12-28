import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApp, type TestApp } from './app';
import { shopTools } from './shopTools';

/**
 * Who may call each route, written out again here on purpose. If someone gives a route the wrong
 * action, or adds one and forgets to protect it, this list disagrees with the server and fails.
 */
const access = {
  anyone: [
    'GET /health',
    'GET /live', // Asks for a token in its first message. See live.test.ts.
    'POST /auth/code',
    'POST /auth/verify',
    'POST /auth/refresh',
    'POST /auth/logout',
    'POST /admin/sign-in',
    'POST /admin/sign-out',
    'POST /webhooks/simulator', // Checks a signature instead. See signature.test.ts.
    // Never loaded in production or on the demo.
    'POST /dev/evening-payouts',
    'POST /dev/simulator',
    'POST /dev/simulate-payment',
    'POST /dev/break-books',
    'POST /dev/suspicious-payments',
  ],
  /** A shop's sign-in is worth nothing here, not even the owner's. */
  adminOnly: [
    'GET /admin/me',
    'GET /admin/reconciliation/:date',
    'POST /admin/reconciliation/:date/run',
    'POST /admin/reconciliation/:date/recover',
    'GET /admin/flags',
    'POST /admin/flags/:id/review',
  ],
  signedIn: ['PUT /me/pin', 'POST /me/pin/check', 'POST /shops', 'GET /shops/current'],
  staff: [
    'GET /payments',
    'GET /payments/:id',
    'POST /payments/:id/match',
    'POST /sales',
    'GET /sales',
    'GET /sales/:id',
    'POST /sales/:id/cancel',
    'POST /sales/:id/accept-part',
    'POST /demo/pay',
  ],
  ownerOnly: [
    'GET /balance',
    'PUT /bank-account',
    'GET /withdrawals/setup',
    'GET /withdrawals',
    'GET /withdrawals/:id',
    'POST /withdrawals',
    'PUT /shops/current/evening-payout',
    'GET /staff',
    'POST /staff/invites',
    'DELETE /staff/invites/:id',
    'DELETE /staff/:id',
    'GET /reports/daily',
    'GET /activity',
    'POST /demo/withdrawals/:id/reject',
  ],
};

let api: TestApp;
let owner: string;
let staff: string;

beforeAll(async () => {
  api = await createTestApp();
  const tools = shopTools(api);
  const shop = await tools.openShop('Mama Chidi');
  owner = shop.token;
  staff = await tools.addStaff(shop.id);
});
afterAll(() => api.close());

function ask(route: string, token?: string) {
  const [method, url] = route.split(' ') as ['GET' | 'POST' | 'PUT' | 'DELETE', string];
  return api.call(
    method,
    url.replace(':id', randomUUID()).replace(':date', '2026-01-01'),
    method === 'GET' ? undefined : {},
    {
      token,
      key: randomUUID(),
    },
  );
}

describe('every route', () => {
  it('is in the list above, and nothing in the list is gone', () => {
    const real = api.routes.filter((route) => !/^(HEAD|OPTIONS) /.test(route));
    expect([...new Set(real)].sort()).toEqual(Object.values(access).flat().sort());
  });

  it.each(access.ownerOnly)('refuses staff: %s', async (route) => {
    expect(await ask(route, staff)).toMatchObject({ status: 403, body: { error: 'owner_only' } });
    expect([401, 403]).not.toContain((await ask(route, owner)).status);
  });

  it.each(access.adminOnly)('refuses everyone in a shop: %s', async (route) => {
    for (const token of [owner, staff, undefined]) {
      expect((await ask(route, token)).status).toBe(401);
    }
  });

  it.each([...access.staff, ...access.signedIn])('lets staff in: %s', async (route) => {
    expect([401, 403]).not.toContain((await ask(route, staff)).status);
    expect([401, 403]).not.toContain((await ask(route, owner)).status);
  });

  it.each([...access.staff, ...access.signedIn, ...access.ownerOnly])(
    'needs a sign-in: %s',
    async (route) => {
      expect((await ask(route)).status).toBe(401);
    },
  );
});
