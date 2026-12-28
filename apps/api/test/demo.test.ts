import { DEMO_CODE, DEMO_OWNER, DEMO_PIN, DEMO_STAFF } from '@chakam/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startJobs } from '../src/jobs';
import { ensureDemo, resetDemo } from '../src/modules/demo/reset';
import { sendWithdrawal } from '../src/modules/withdrawals/payouts';
import { createTestApp, type TestApp } from './app';
import { shopTools } from './shopTools';

let api: TestApp;
let tools: ReturnType<typeof shopTools>;

beforeEach(async () => {
  api = await createTestApp({ DEMO_MODE: 'true', NODE_ENV: 'production' });
  tools = shopTools(api);
});
afterEach(async () => {
  const { rows } = await api.pool.query(
    `select coalesce(sum(case side when 'debit' then amount_kobo else -amount_kobo end), 0)::int
     as difference from ledger_entries`,
  );
  await api.close();
  expect(rows[0].difference).toBe(0);
});

const disconnect = vi.fn();
const options = () => ({
  pool: api.pool,
  config: api.config,
  simulator: api.simulator,
  log: api.app.log,
  disconnect,
});
const reset = () => resetDemo(options());
async function signIn({ phone }: { phone: string }) {
  await api.call('POST', '/auth/code', { phone });
  const reply = await api.call('POST', '/auth/verify', { phone, code: DEMO_CODE });
  expect(reply.status).toBe(200);
  return reply.body.accessToken as string;
}
const shopOf = async (token: string) => (await tools.get('/shops/current', token)).body.shop;
const balance = async (token: string) => (await tools.get('/balance', token)).body.availableKobo;
const count = async (table: string) =>
  Number((await api.pool.query(`select count(*) from ${table}`)).rows[0].count);

describe('the demo', () => {
  it('has a shop with an owner, staff, payments and a bank account that is ready', async () => {
    await reset();
    await tools.processAll();
    const owner = await signIn(DEMO_OWNER);
    const staff = await signIn(DEMO_STAFF);
    expect(await shopOf(owner)).toMatchObject({ role: 'owner', userName: DEMO_OWNER.name });
    expect(await shopOf(staff)).toMatchObject({ role: 'staff', userName: DEMO_STAFF.name });
    expect((await shopOf(staff)).id).toBe((await shopOf(owner)).id);
    expect(await balance(owner)).toBe(2_350_000);
    const setup = (await tools.get('/withdrawals/setup', owner)).body;
    expect(setup.bankAccount).toMatchObject({ bank: 'GTBank', ready: true });
    const pin = await api.call('POST', '/me/pin/check', { pin: DEMO_PIN }, { token: staff });
    expect(pin.status).toBe(204);
  });

  it('lets staff finish a sale with a pretend customer', async () => {
    await reset();
    const token = await signIn(DEMO_STAFF);
    const key = crypto.randomUUID();
    const { sale } = (
      await api.call('POST', '/sales', { amountKobo: 500_000, note: '' }, { token, key })
    ).body;
    expect((await api.call('POST', '/demo/pay', { amountKobo: 500_000 }, { token })).status).toBe(
      204,
    );
    await tools.processAll();
    expect((await tools.get(`/sales/${sale.id}`, token)).body.sale.status).toBe('paid');
  });

  it('lets the owner have a withdrawal rejected, and gives the money back', async () => {
    await reset();
    await tools.processAll();
    const token = await signIn(DEMO_OWNER);
    const { bankAccount } = (await tools.get('/withdrawals/setup', token)).body;
    const body = { amountKobo: 200_000, bankAccountId: bankAccount.id, pin: DEMO_PIN };
    const { withdrawal } = (
      await api.call('POST', '/withdrawals', body, { token, key: crypto.randomUUID() })
    ).body;
    await sendWithdrawal(
      {
        pool: api.pool,
        provider: api.simulator,
        announce: api.live.announce,
        log: api.app.log,
      },
      withdrawal.id,
    );
    expect(await balance(token)).toBe(2_350_000 - 202_500);
    const url = `/demo/withdrawals/${withdrawal.id}/reject`;
    expect((await api.call('POST', url, {}, { token })).status).toBe(204);
    await tools.processAll();
    expect(await balance(token)).toBe(2_350_000);
  });

  it('refuses amounts that are not a sale', async () => {
    await reset();
    const token = await signIn(DEMO_STAFF);
    for (const amountKobo of [0, -500_000, 1.5, 500_000_001]) {
      expect((await api.call('POST', '/demo/pay', { amountKobo }, { token })).status).toBe(400);
    }
  });

  it('does not let one visitor lock out the others', async () => {
    await reset();
    const token = await signIn(DEMO_OWNER);
    const change = { pin: '9753', currentPin: DEMO_PIN };
    const refused = await api.call('PUT', '/me/pin', change, { token });
    expect(refused).toMatchObject({ status: 403, body: { error: 'demo' } });
    const { staff } = (await tools.get('/staff', token)).body;
    const removed = await api.call('DELETE', `/staff/${staff[0].id}`, undefined, { token });
    expect(removed).toMatchObject({ status: 403, body: { error: 'demo' } });
    await signIn(DEMO_STAFF);
    // More visitors in an hour than one ordinary number may have codes.
    for (let visitor = 0; visitor < 7; visitor += 1) await signIn(DEMO_OWNER);
  });
});

describe('the nightly reset', () => {
  it('gives the logins a new shop, and leaves the old books alone', async () => {
    await reset();
    await tools.processAll();
    const old = await signIn(DEMO_OWNER);
    const oldShop = await shopOf(old);
    await api.call('POST', '/demo/pay', { amountKobo: 900_000 }, { token: old });
    await tools.processAll();
    const entries = await api.pool.query('select * from ledger_entries order by id');

    disconnect.mockClear();
    await reset();
    await tools.processAll();
    expect(disconnect).toHaveBeenCalledTimes(2);
    expect((await tools.get('/balance', old)).status).toBe(401);
    const fresh = await signIn(DEMO_OWNER);
    expect((await shopOf(fresh)).id).not.toBe(oldShop.id);
    expect(await balance(fresh)).toBe(2_350_000);

    const now = await api.pool.query('select * from ledger_entries order by id');
    const ids = new Set(entries.rows.map(({ id }) => id));
    expect(now.rows.filter(({ id }) => ids.has(id))).toEqual(entries.rows);
  });

  it('cannot be undone by an old invite, and stops the old evening payout', async () => {
    await reset();
    const token = await signIn(DEMO_OWNER);
    await api.pool.query(
      `insert into staff_invites (shop_id, name, phone, invited_by, expires_at)
       select $1, 'X', $2, owner_id, now() + interval '1 day' from shops where id = $1`,
      [(await shopOf(token)).id, DEMO_STAFF.phone],
    );
    await api.pool.query('update shops set evening_payout = true');
    await reset();
    expect((await api.pool.query('select from shops where evening_payout')).rowCount).toBe(0);
    const staff = await signIn(DEMO_STAFF);
    expect((await shopOf(staff)).id).toBe((await shopOf(await signIn(DEMO_OWNER))).id);
  });

  it('happens on a restart only when the demo is missing or half made', async () => {
    await ensureDemo(options());
    expect(await count('shops')).toBe(1);
    await ensureDemo(options());
    expect(await count('shops')).toBe(1);
    await api.pool.query(`update memberships set status = 'removed' where role = 'staff'`);
    await ensureDemo(options());
    expect(await count('shops')).toBe(2);
  });

  it('is started by the job runner, only in the demo', async () => {
    const common = {
      pool: api.pool,
      config: api.config,
      providers: api.providers,
      accounts: api.simulator,
      payouts: api.simulator,
      books: api.books,
      announce: api.live.announce,
      log: api.app.log,
    };
    const without = await startJobs(common);
    const planned = `select cron, timezone from pgboss.schedule where name = 'reset-demo'`;
    expect((await api.pool.query(planned)).rows).toEqual([]);
    await without.stop();

    const jobs = await startJobs({ ...common, demo: { simulator: api.simulator, disconnect } });
    try {
      expect((await api.pool.query(planned)).rows).toEqual([
        { cron: '0 3 * * *', timezone: 'Africa/Lagos' },
      ]);
      await vi.waitFor(async () => expect(await count('bank_accounts')).toBe(1), {
        timeout: 20_000,
        interval: 200,
      });
      // Its payments come last.
      await vi.waitFor(async () => expect(await count('provider_events')).toBe(3), {
        timeout: 10_000,
        interval: 200,
      });
    } finally {
      await jobs.stop();
    }
  });
});
