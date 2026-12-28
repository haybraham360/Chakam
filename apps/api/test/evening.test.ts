import { randomUUID } from 'node:crypto';

import { addDays, lagosDay } from '@chakam/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startJobs } from '../src/jobs';
import { runEveningPayouts } from '../src/modules/withdrawals/evening';
import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

const PIN = '2580';
const FEE = 2_500;

let api: TestApp;
let tools: ReturnType<typeof shopTools>;
let shop: TestShop;

beforeEach(async () => {
  api = await createTestApp();
  tools = shopTools(api);
  shop = await ready('Mama Chidi', 1_000_000);
});
afterEach(async () => {
  vi.useRealTimers();
  const { rows } = await api.pool.query(
    `select coalesce(sum(case side when 'debit' then amount_kobo else -amount_kobo end), 0)::int
     as difference from ledger_entries`,
  );
  await api.close();
  expect(rows[0].difference).toBe(0);
});

/** A shop with money, a bank account that is ready, and the evening payout on. */
async function ready(name: string, amountKobo: number) {
  const opened = await tools.openShop(name);
  const { token } = opened;
  await api.call('PUT', '/me/pin', { pin: PIN }, { token });
  await tools.pay(opened.number, { amountKobo });
  await tools.processAll();
  const bank = { bankCode: '044', accountNumber: '0000004321', pin: PIN };
  await api.call('PUT', '/bank-account', bank, { token });
  await sql(`update bank_accounts set ready_at = now() - interval '1 second'`);
  expect((await turn(true, PIN, token)).status).toBe(204);
  return opened;
}

const sql = async (text: string, values: unknown[] = []) =>
  (await api.pool.query(text, values)).rows;
const turn = (on: boolean, pin?: string, token = shop.token) =>
  api.call('PUT', '/shops/current/evening-payout', { on, pin }, { token });
const run = () =>
  runEveningPayouts({
    pool: api.pool,
    config: api.config,
    log: api.app.log,
    onWithdrawalSaved: async () => {},
  });
const withdrawals = () =>
  sql(
    `select shop_id, requested_by, reference, amount_kobo::int, fee_kobo::int
     from withdrawals order by created_at`,
  );
const setup = async (token = shop.token) => (await tools.get('/withdrawals/setup', token)).body;

describe('the evening payout', () => {
  it('sends everything except the fee', async () => {
    await run();
    expect(await withdrawals()).toMatchObject([
      {
        amount_kobo: 1_000_000 - FEE,
        fee_kobo: FEE,
        requested_by: null,
        reference: `evening_${shop.id}_${lagosDay(Date.now())}`,
      },
    ]);
    expect((await setup()).availableKobo).toBe(0);
  });

  it('pays once when it runs twice, one after the other', async () => {
    await run();
    await tools.pay(shop.number, { amountKobo: 700_000 });
    await tools.processAll();
    await run();
    expect(await withdrawals()).toHaveLength(1);
    expect((await setup()).availableKobo).toBe(700_000);
  });

  it('pays once when it runs many times at the same moment', async () => {
    await Promise.all([run(), run(), run(), run()]);
    expect(await withdrawals()).toHaveLength(1);
  });

  it('pays again the next day', async () => {
    await run();
    await tools.pay(shop.number, { amountKobo: 700_000 });
    await tools.processAll();
    const tomorrow = addDays(lagosDay(Date.now()), 1);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${tomorrow}T19:00:00Z`) });
    await run();
    expect(await withdrawals()).toHaveLength(2);
  });

  it('never spends the same money as a withdrawal by hand', async () => {
    const { bankAccount } = await setup();
    const body = { amountKobo: 900_000, bankAccountId: bankAccount.id, pin: PIN };
    await Promise.all([
      run(),
      api.call('POST', '/withdrawals', body, { token: shop.token, key: randomUUID() }),
    ]);
    const spent = (await withdrawals()).reduce(
      (total, { amount_kobo, fee_kobo }) => total + amount_kobo + fee_kobo,
      0,
    );
    expect(spent).toBeGreaterThan(0);
    expect((await setup()).availableKobo).toBe(1_000_000 - spent);
  });

  it.each([
    [100_000 + FEE, 1],
    [100_000 + FEE - 1, 0],
  ])('with %i kobo it makes %i withdrawals', async (kobo, count) => {
    await turn(false);
    await ready('Bala Phones', kobo);
    await run();
    expect(await withdrawals()).toHaveLength(count);
  });

  it('skips a shop that turned it off, or whose bank account is still waiting', async () => {
    await turn(false);
    await run();
    await turn(true, PIN);
    await sql(`update bank_accounts set ready_at = now() + interval '1 hour'`);
    await run();
    expect(await withdrawals()).toEqual([]);
  });

  it('carries on with the other shops when one fails', async () => {
    const other = await ready('Bala Phones', 500_000);
    // Saving a withdrawal for the first shop now fails.
    await api.owner.query(
      `create function refuse() returns trigger language plpgsql as
       $$ begin if new.shop_id = '${shop.id}' then raise exception 'broken shop'; end if;
       return new; end $$`,
    );
    await api.owner.query(
      'create trigger refuse before insert on withdrawals for each row execute function refuse()',
    );
    await run();
    expect(await withdrawals()).toMatchObject([{ shop_id: other.id }]);
    expect(api.logs.join('')).toContain('Evening payout failed for a shop');
  });

  it('is scheduled for 8:00 PM in Lagos, and sends the money', async () => {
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
      expect(
        await sql(`select * from pgboss.schedule where name = 'evening-payouts'`),
      ).toMatchObject([{ cron: '0,10,20 20 * * *', timezone: 'Africa/Lagos' }]);
      await jobs.runNow('evening-payouts');
      await expect
        .poll(() => sql('select * from simulator_payouts'), { timeout: 10_000 })
        .toHaveLength(1);
    } finally {
      await jobs.stop();
    }
  }, 20_000);
});

describe('turning it on and off', () => {
  it('needs the right PIN to turn on, and none to turn off', async () => {
    expect((await turn(false)).status).toBe(204);
    expect((await setup()).eveningPayout).toBe(false);
    expect(await turn(true)).toMatchObject({ status: 400, body: { error: 'pin_needed' } });
    expect(await turn(true, '9999')).toMatchObject({ status: 403, body: { error: 'wrong_pin' } });
    expect((await setup()).eveningPayout).toBe(false);
    expect((await turn(true, PIN)).status).toBe(204);
    expect((await setup()).eveningPayout).toBe(true);
  });

  it('needs a bank account first', async () => {
    const { token } = await tools.openShop('Bala Phones');
    await api.call('PUT', '/me/pin', { pin: PIN }, { token });
    expect(await turn(true, PIN, token)).toMatchObject({
      status: 409,
      body: { error: 'no_bank_account' },
    });
  });
});
