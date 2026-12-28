import { randomUUID } from 'node:crypto';

import type { Withdrawal } from '@chakam/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withTransaction } from '../src/db/transaction';
import { startJobs } from '../src/jobs';
import { checkWithdrawals, sendWithdrawal } from '../src/modules/withdrawals/payouts';
import { settleWithdrawal } from '../src/modules/withdrawals/withdrawals';
import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

const PIN = '2580';
const FEE = 2_500;
const FULL = 5_000_000;

let api: TestApp;
let tools: ReturnType<typeof shopTools>;
let shop: TestShop;
let bankAccountId: string;

beforeEach(async () => {
  api = await createTestApp();
  tools = shopTools(api);
  shop = await tools.openShop('Mama Chidi');
  await api.call('PUT', '/me/pin', { pin: PIN }, { token: shop.token });
  // Exactly enough for one withdrawal of ₦50,000.
  await tools.pay(shop.number, { amountKobo: FULL + FEE });
  await tools.processAll();
  bankAccountId = (await saveBank()).body.bankAccount.id;
  await makeReady();
  // Results come when a test asks for them, not after 10 seconds.
  api.simulator.payoutMs = 60 * 60_000;
});

// Whatever a test did, the books must balance.
afterEach(async () => {
  const [books] = await rows(`select
    coalesce(sum(amount_kobo) filter (where side = 'debit'), 0)::bigint as debits,
    coalesce(sum(amount_kobo) filter (where side = 'credit'), 0)::bigint as credits
    from ledger_entries`);
  const [wrong] = await rows(`select count(*)::int as total from ledger_accounts a where
    balance_kobo <> (select coalesce(sum(case when e.side = a.normal_side
      then amount_kobo else -amount_kobo end), 0) from ledger_entries e where account_id = a.id)`);
  await api.close();
  expect(books?.debits).toBe(books?.credits);
  expect(wrong?.total).toBe(0);
});

const rows = async (sql: string, values: unknown[] = []) =>
  (await api.pool.query(sql, values)).rows;
const payouts = () => ({
  pool: api.pool,
  provider: api.simulator,
  announce: api.live.announce,
  log: api.app.log,
});
const saveBank = (changes: object = {}, token = shop.token) =>
  api.call(
    'PUT',
    '/bank-account',
    { bankCode: '044', accountNumber: '000 000 4321', pin: PIN, ...changes },
    { token },
  );
const makeReady = () => rows(`update bank_accounts set ready_at = now() - interval '1 second'`);
const withdraw = (changes: object = {}, key: string = randomUUID(), token = shop.token) =>
  api.call(
    'POST',
    '/withdrawals',
    { amountKobo: FULL, bankAccountId, pin: PIN, ...changes },
    { token, key },
  );
const available = async () =>
  (await tools.get('/withdrawals/setup', shop.token)).body.availableKobo as number;
const read = async (id: string) =>
  (await tools.get(`/withdrawals/${id}`, shop.token)).body.withdrawal as Withdrawal;
const paidOut = () => rows('select * from simulator_payouts');
/** The provider finishes now. */
const finish = (result: 'success' | 'failed', extra = '') =>
  rows(`update simulator_payouts set result = $1, due_at = now() - interval '1 second' ${extra}`, [
    result,
  ]);
const makeDue = () => rows(`update withdrawals set next_check_at = now() - interval '1 second'`);
const check = async () => {
  await makeDue();
  await checkWithdrawals(payouts());
};

async function sent() {
  const { body } = await withdraw();
  const withdrawal = body.withdrawal as Withdrawal;
  await sendWithdrawal(payouts(), withdrawal.id);
  return withdrawal;
}

describe('the bank account', () => {
  it('keeps only the last 4 digits', async () => {
    const { bankAccount } = (await tools.get('/withdrawals/setup', shop.token)).body;
    expect(bankAccount).toMatchObject({ bank: 'Access Bank', last4: '4321', ready: true });
    expect(JSON.stringify(await rows('select * from bank_accounts'))).not.toContain('0000004321');
    expect(api.logs.join('')).not.toContain('0000004321');
  });

  it('needs the right PIN', async () => {
    expect(await saveBank({ pin: '9999' })).toMatchObject({
      status: 403,
      body: { error: 'wrong_pin' },
    });
  });

  it('refuses anything that could be a real account', async () => {
    expect(await saveBank({ accountNumber: '0123456789' })).toMatchObject({
      status: 400,
      body: { error: 'real_account' },
    });
  });

  it('waits before money can go to a new one', async () => {
    const { id } = (await saveBank({ accountNumber: '0000009999' })).body.bankAccount;
    expect(await withdraw({ bankAccountId: id })).toMatchObject({
      status: 409,
      body: { error: 'bank_account_new' },
    });
    expect(await available()).toBe(FULL + FEE);
    await makeReady();
    expect((await withdraw({ bankAccountId: id })).status).toBe(201);
  });

  it('refuses to send to an account they were not looking at', async () => {
    await saveBank({ accountNumber: '0000009999' });
    await makeReady();
    expect(await withdraw()).toMatchObject({
      status: 409,
      body: { error: 'bank_account_changed' },
    });
  });
});

describe('asking', () => {
  it('takes the amount and the fee straight away', async () => {
    const { status, body } = await withdraw();
    expect(status).toBe(201);
    expect(body.withdrawal).toMatchObject({
      status: 'created',
      amountKobo: FULL,
      feeKobo: FEE,
      bank: 'Access Bank',
      last4: '4321',
    });
    expect(await available()).toBe(0);
  });

  it('makes one withdrawal from five taps', async () => {
    const key = randomUUID();
    const replies = await Promise.all(Array.from({ length: 5 }, () => withdraw({}, key)));
    expect(replies.map(({ status }) => status)).toEqual([201, 201, 201, 201, 201]);
    expect(new Set(replies.map(({ body }) => body.withdrawal.id)).size).toBe(1);
    expect(await rows('select id from withdrawals')).toHaveLength(1);
  });

  it('gives the saved answer again later, even though the balance is now empty', async () => {
    const key = randomUUID();
    const first = await withdraw({}, key);
    expect(await withdraw({}, key)).toEqual(first);
  });

  it('refuses a key that was used for something else', async () => {
    const key = randomUUID();
    await withdraw({}, key);
    expect(await withdraw({ amountKobo: 20_000 }, key)).toMatchObject({
      status: 409,
      body: { error: 'key_reused' },
    });
  });

  it('refuses a request with no key', async () => {
    const body = { amountKobo: FULL, bankAccountId, pin: PIN };
    const { status } = await api.call('POST', '/withdrawals', body, { token: shop.token });
    expect(status).toBe(400);
  });

  it('lets one of two phones take the full balance', async () => {
    const replies = await Promise.all([withdraw(), withdraw()]);
    expect(replies.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await available()).toBe(0);
  });

  it('refuses a wrong PIN, and locks after five', async () => {
    const wrong = () => withdraw({ pin: '9999' });
    for (let i = 0; i < 4; i += 1) expect((await wrong()).status).toBe(403);
    expect((await wrong()).status).toBe(429);
    expect((await withdraw()).status).toBe(429);
    expect(await available()).toBe(FULL + FEE);
  });

  it('says how much they can withdraw after the fee', async () => {
    const { status, body } = await withdraw({ amountKobo: FULL + 100 });
    expect(status).toBe(409);
    expect(body.message).toBe('You can withdraw up to ₦50,000 after the ₦25 fee.');
  });

  it('keeps to ₦100 at least and ₦200,000 a day', async () => {
    await tools.pay(shop.number, { amountKobo: 40_000_000 });
    await tools.processAll();
    expect((await withdraw({ amountKobo: 9_900 })).body.error).toBe('too_small');
    expect((await withdraw({ amountKobo: 20_000_100 })).body.error).toBe('over_daily_limit');
    // Two at once must not both fit under the limit.
    const both = await Promise.all([
      withdraw({ amountKobo: 15_000_000 }),
      withdraw({ amountKobo: 15_000_000 }),
    ]);
    expect(both.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect((await withdraw({ amountKobo: 5_000_100 })).body.error).toBe('over_daily_limit');
    expect((await withdraw({ amountKobo: 5_000_000 })).status).toBe(201);
  });

  it('is for owners only', async () => {
    const staff = await tools.addStaff(shop.id);
    const { id } = (await withdraw()).body.withdrawal;
    const replies = await Promise.all([
      withdraw({}, randomUUID(), staff),
      saveBank({}, staff),
      tools.get('/withdrawals/setup', staff),
      tools.get('/withdrawals', staff),
      tools.get(`/withdrawals/${id}`, staff),
    ]);
    expect(replies.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403]);
  });

  it('hides it from another shop', async () => {
    const other = await tools.openShop('Second Shop');
    const { id } = (await withdraw()).body.withdrawal;
    expect((await tools.get(`/withdrawals/${id}`, other.token)).status).toBe(404);
    expect((await tools.get('/withdrawals', other.token)).body.withdrawals).toEqual([]);
  });
});

describe('how it ends', () => {
  it('arrives', async () => {
    const { id } = await sent();
    expect(await read(id)).toMatchObject({ status: 'processing', arrivedAt: null });
    await finish('success');
    await check();
    const done = await read(id);
    expect(done.status).toBe('success');
    expect(done.arrivedAt).not.toBeNull();
    expect(await available()).toBe(0);
  });

  it('gives back the amount and the fee when it fails', async () => {
    const { id, reference } = await sent();
    await api.simulator.rejectPayout(reference);
    await tools.processAll();
    expect(await read(id)).toMatchObject({ status: 'failed', reason: 'Bank not responding' });
    expect(await available()).toBe(FULL + FEE);
    // It does not count towards today's limit.
    expect((await tools.get('/withdrawals/setup', shop.token)).body.leftTodayKobo).toBe(20_000_000);
  });

  it('gives back the money when it arrives and is then sent back', async () => {
    const { id, reference } = await sent();
    await finish('success');
    await api.simulator.tellPayout(reference);
    await tools.processAll();
    expect((await read(id)).status).toBe('success');
    await finish('success', ", reverses_at = now() - interval '1 second'");
    await api.simulator.tellPayout(reference);
    await tools.processAll();
    const done = await read(id);
    expect(done).toMatchObject({ status: 'reversed', reason: 'Bank sent it back' });
    expect(done.arrivedAt).not.toBeNull();
    expect(await available()).toBe(FULL + FEE);
  });

  it('records both steps when it only hears about the reversal', async () => {
    const { id } = await sent();
    await finish('success', ", reverses_at = now() - interval '1 second'");
    await check();
    expect((await read(id)).status).toBe('reversed');
    expect(await available()).toBe(FULL + FEE);
    const kinds = await rows('select kind from ledger_transactions order by id');
    expect(kinds.map(({ kind }) => kind)).toEqual([
      'payment_received',
      'withdrawal_sent',
      'withdrawal_arrived',
      'withdrawal_reversed',
    ]);
  });

  it.each(['success', 'failed'] as const)(
    'settles %s once when the webhook and the check arrive together',
    async (result) => {
      const { id, reference } = await sent();
      await finish(result);
      await api.simulator.tellPayout(reference);
      await makeDue();
      await Promise.all([
        tools.processAll(),
        checkWithdrawals(payouts()),
        tools.processAll(),
        checkWithdrawals(payouts()),
      ]);
      expect((await read(id)).status).toBe(result);
      expect(await available()).toBe(result === 'failed' ? FULL + FEE : 0);
    },
  );

  it('believes only one of two different results that arrive together', async () => {
    for (let i = 0; i < 6; i += 1) {
      const { body } = await withdraw({ amountKobo: 10_000 });
      const { reference } = body.withdrawal as Withdrawal;
      const settled = await Promise.all(
        (['success', 'failed'] as const).map((status) =>
          withTransaction(api.pool, (tx) => settleWithdrawal(tx, reference, { status })),
        ),
      );
      expect(settled.map(({ kind }) => kind).sort()).toEqual(['changed', 'conflict']);
    }
  });

  it('copes with the webhook arriving before the reply', async () => {
    api.simulator.payouts = 'webhook_first';
    const deliver = api.simulator.deliver;
    // The webhook is fully processed while we are still waiting for the answer.
    api.simulator.deliver = async (webhook) => {
      await deliver(webhook);
      await tools.processAll();
    };
    const { id } = await sent();
    expect((await read(id)).status).toBe('success');
    expect(await available()).toBe(0);
  });

  it('keeps contradictions for a person, and moves no money', async () => {
    const { id, reference } = await sent();
    await api.simulator.rejectPayout(reference);
    await tools.processAll();
    await finish('success');
    await api.simulator.tellPayout(reference);
    await tools.processAll();
    expect((await read(id)).status).toBe('failed');
    expect(await available()).toBe(FULL + FEE);
    expect(await rows('select review_note from withdrawals')).toEqual([
      { review_note: 'conflicting_result' },
    ]);
  });
});

describe('silence', () => {
  it('never pays twice when the provider does not answer', async () => {
    api.simulator.payouts = 'no_answer';
    const { id } = await sent();
    expect(await read(id)).toMatchObject({ status: 'processing', returnedAt: null });
    expect(await available()).toBe(0);
    for (let i = 0; i < 3; i += 1) await check();
    expect((await read(id)).status).toBe('processing');
    expect(await paidOut()).toHaveLength(1);
    await finish('success');
    await check();
    expect((await read(id)).status).toBe('success');
    expect(await paidOut()).toHaveLength(1);
  });

  it('sends it again, with the same reference, when it never reached the provider', async () => {
    api.simulator.available = false;
    const { id, reference } = await sent();
    expect(await paidOut()).toEqual([]);
    await check();
    expect((await read(id)).status).toBe('processing');
    api.simulator.available = true;
    await check();
    expect(await paidOut()).toMatchObject([{ reference }]);
  });

  it('is not asked about before it is due', async () => {
    await sent();
    const asked = vi.spyOn(api.simulator, 'checkPayout');
    await checkWithdrawals(payouts());
    expect(asked).not.toHaveBeenCalled();
  });

  it('calls a person after a day, without guessing or sending again', async () => {
    api.simulator.available = false;
    const { id, reference } = await sent();
    await rows(`update withdrawals set sent_at = now() - interval '25 hours'`);
    api.simulator.available = true;
    await check();
    expect((await read(id)).status).toBe('processing');
    expect(await paidOut()).toEqual([]);
    expect(await available()).toBe(0);
    expect(await rows('select review_note from withdrawals')).toEqual([
      { review_note: 'no_answer' },
    ]);
    // If the provider does answer in the end, it is settled as normal.
    await rows(
      `insert into simulator_payouts values ($1, 'x', $2, 'failed', now() - interval '1 second')`,
      [reference, FULL],
    );
    await check();
    expect(await available()).toBe(FULL + FEE);
    expect(await rows('select review_note from withdrawals')).toEqual([{ review_note: null }]);
  });
});

describe('a crash', () => {
  it('before the save leaves nothing behind, and the same key works again', async () => {
    const key = randomUUID();
    await api.owner.query(`create function crash() returns trigger language plpgsql as
      $$ begin raise exception 'crash'; end $$`);
    await api.owner.query(`create trigger crash before insert on audit_log
      for each row execute function crash()`);
    expect((await withdraw({}, key)).status).toBe(500);
    expect(await rows('select id from withdrawals')).toEqual([]);
    expect(await available()).toBe(FULL + FEE);
    await api.owner.query('drop trigger crash on audit_log');
    expect((await withdraw({}, key)).status).toBe(201);
    expect(await available()).toBe(0);
  });

  it('after the save, before the job: the sweeper sends it', async () => {
    const { id } = (await withdraw()).body.withdrawal;
    await checkWithdrawals(payouts());
    expect((await read(id)).status).toBe('processing');
    expect(await paidOut()).toHaveLength(1);
  });

  it('after it is marked as processing, before the call: the check sends it', async () => {
    const { id } = (await withdraw()).body.withdrawal;
    await rows(`update withdrawals set status = 'processing', sent_at = now()`);
    await check();
    expect((await read(id)).status).toBe('processing');
    expect(await paidOut()).toHaveLength(1);
  });

  it('just after the provider accepted it: the check learns the result', async () => {
    const { id, reference } = (await withdraw()).body.withdrawal;
    await rows(`update withdrawals set status = 'processing', sent_at = now()`);
    await api.simulator.sendPayout({ reference, amountKobo: FULL, recipientRef: 'x' });
    await finish('success');
    await check();
    expect((await read(id)).status).toBe('success');
    expect(await paidOut()).toHaveLength(1);
  });

  it('two workers with the same withdrawal send it once', async () => {
    const send = vi.spyOn(api.simulator, 'sendPayout');
    const { id } = (await withdraw()).body.withdrawal;
    await Promise.all([1, 2, 3].map(() => sendWithdrawal(payouts(), id)));
    expect(send).toHaveBeenCalledTimes(1);
  });
});

it('goes all the way through the real jobs and webhooks', async () => {
  api.simulator.payoutMs = 100;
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
  api.onWithdrawalSaved((id) => jobs.sendWithdrawal(id));
  try {
    const { id } = (await withdraw()).body.withdrawal;
    await vi.waitFor(async () => expect((await read(id)).status).toBe('success'), {
      timeout: 8000,
      interval: 100,
    });
  } finally {
    await jobs.stop();
  }
}, 15_000);
