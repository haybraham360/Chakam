import { addDays, lagosDay, type ReconcileRun } from '@chakam/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startJobs } from '../src/jobs';
import { requireAdmin, saveAdmin } from '../src/modules/admin/admins';
import { compare } from '../src/modules/admin/compare';
import { isSound, reconcile, reconcileYesterday } from '../src/modules/admin/reconcile';
import { sendWithdrawal } from '../src/modules/withdrawals/payouts';
import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

const TODAY = lagosDay(Date.now());
const YESTERDAY = addDays(TODAY, -1);

let api: TestApp;
let tools: ReturnType<typeof shopTools>;
let shop: TestShop;
let cookie: string;

beforeEach(async () => {
  api = await createTestApp();
  tools = shopTools(api);
  shop = await tools.openShop('Mama Chidi');
  cookie = await signIn(await saveAdmin(api.pool, api.config, 'ada'));
});
afterEach(async () => {
  vi.useRealTimers();
  await api.close();
});

async function signIn(password: string, username = 'ada') {
  const payload = { username, password };
  const reply = await api.app.inject({ method: 'POST', url: '/admin/sign-in', payload });
  return String(reply.headers['set-cookie'] ?? '').split(';')[0]!;
}
const sql = async (text: string, values: unknown[] = []) =>
  (await api.pool.query(text, values)).rows;
const run = async (day = YESTERDAY) =>
  api.call('POST', `/admin/reconciliation/${day}/run`, {}, { cookie });
const recover = (reference: string, day = YESTERDAY) =>
  api.call('POST', `/admin/reconciliation/${day}/recover`, { reference }, { cookie });
const result = (found: ReconcileRun, reference: string) =>
  found.items.find((item) => item.reference === reference)?.result;

async function breakBooks() {
  const { body } = await api.call('POST', '/dev/break-books', { accountNumber: shop.number });
  await tools.processAll();
  return body as { dropped: string; invented: string };
}

/** A customer pays, at a time we choose. */
async function pay(reference: string, amountKobo: number, paidAt: string, { lost = false } = {}) {
  const payment = {
    reference,
    amountKobo,
    accountNumber: shop.number,
    senderName: 'Tunde Bakare',
    senderBank: 'OPay',
  };
  await api.simulator.takePayment({ ...payment, paidAt: new Date(paidAt) });
  if (!lost) await api.simulator.deliver(api.simulator.paymentWebhook({ ...payment, paidAt }));
}

describe('compare', () => {
  const side = (reference: string, amountKobo: number) => ({ reference, amountKobo, shop: null });

  it('gives each payment one of the four results', () => {
    const theirs = [side('same', 100), side('lost', 200), side('changed', 300)];
    const ours = [side('same', 100), side('changed', 301), side('invented', 400)];
    expect(compare(theirs, ours).map(({ reference, result: r }) => [reference, r])).toEqual([
      ['same', 'match'],
      ['lost', 'missing_in_ours'],
      ['changed', 'different_amount'],
      ['invented', 'missing_at_provider'],
    ]);
  });
});

describe('a day that was broken on purpose', () => {
  it('finds the lost webhook and the invented payment', async () => {
    const { dropped, invented } = await breakBooks();
    const found = (await run()).body.run as ReconcileRun;
    expect(found).toMatchObject({
      ranBy: 'ada',
      counts: { match: 3, missing_in_ours: 1, missing_at_provider: 1, different_amount: 0 },
      providerKobo: 2_900_000,
      ledgerKobo: 2_380_000,
      missingInOursKobo: 700_000,
      missingAtProviderKobo: 180_000,
    });
    expect(result(found, dropped)).toBe('missing_in_ours');
    expect(result(found, invented)).toBe('missing_at_provider');
    // Problems come first.
    expect(found.items.slice(2).every((item) => item.result === 'match')).toBe(true);
    expect(isSound(found.ledger)).toBe(true);
    const saved = await api.call('GET', `/admin/reconciliation/${YESTERDAY}`, undefined, {
      cookie,
    });
    expect(saved.body.run).toEqual(found);
  });

  it('brings the lost payment back through the normal path, once', async () => {
    const { dropped, invented } = await breakBooks();
    await run();
    const balance = async () => (await tools.get('/balance', shop.token)).body.availableKobo;
    const before = await balance();

    const replies = await Promise.all([recover(dropped), recover(dropped)]);
    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    const after = replies[0]!.body.run as ReconcileRun;
    expect(result(after, dropped)).toBe('match');
    expect(result(after, invented)).toBe('missing_at_provider');
    expect(await balance()).toBe(before + 700_000);

    // The lost webhook turns up after all.
    const body = (await api.simulator.findPayment(dropped))!;
    const { headers } = api.simulator.paymentWebhook(JSON.parse(String(body)).data);
    await api.simulator.deliver({ body, headers });
    await tools.processAll();
    expect(await balance()).toBe(before + 700_000);
  });

  it('cannot bring back an invented payment', async () => {
    const { invented } = await breakBooks();
    expect((await recover(invented)).status).toBe(404);
  });

  it('says when a person must find whose money it was', async () => {
    await api.simulator.takePayment({
      reference: 'SIM-NOBODY',
      amountKobo: 100_000,
      accountNumber: '9000000000',
      senderName: 'Tunde Bakare',
      senderBank: 'OPay',
      paidAt: new Date(`${YESTERDAY}T12:00:00+01:00`),
    });
    expect(result((await run()).body.run, 'SIM-NOBODY')).toBe('missing_in_ours');
    expect(await recover('SIM-NOBODY')).toMatchObject({
      status: 409,
      body: { error: 'cannot_recover' },
    });
  });

  it('never turns a sale at the counter green with yesterday’s money', async () => {
    const { dropped } = await breakBooks();
    const { sale } = (
      await api.call(
        'POST',
        '/sales',
        { amountKobo: 700_000, note: '' },
        { token: shop.token, key: crypto.randomUUID() },
      )
    ).body;
    await recover(dropped);
    const now = (await tools.get(`/sales/${sale.id}`, shop.token)).body.sale;
    expect(now).toMatchObject({ status: 'waiting', possiblePayments: [] });
  });

  it('keeps who did it, and tells the shop', async () => {
    const { dropped } = await breakBooks();
    await run();
    await recover(dropped);
    const log = await sql(
      `select action, about from audit_log join admins on admins.id = admin_id order by audit_log.id`,
    );
    expect(log).toEqual([
      { action: 'admin_signed_in', about: null },
      { action: 'reconciliation_run', about: YESTERDAY },
      { action: 'payment_recovered', about: dropped },
      { action: 'reconciliation_run', about: YESTERDAY },
    ]);
    const { items } = (await tools.get('/activity', shop.token)).body;
    expect(items[0].sentence).toBe('Chakam added a payment of ₦7,000 that had been missed');
  });
});

describe('which day', () => {
  it('goes from midnight to midnight in Lagos, by when the customer paid', async () => {
    await pay('before', 100, '2026-03-04T22:59:59.999Z');
    await pay('first', 200, '2026-03-04T23:00:00.000Z');
    await pay('last', 300, '2026-03-05T22:59:59.999Z', { lost: true });
    await pay('after', 400, '2026-03-05T23:00:00.000Z');
    await tools.processAll();
    const found = (await run('2026-03-05')).body.run as ReconcileRun;
    expect(found.items.map((item) => item.reference)).toEqual(['last', 'first']);
  });

  it.each([TODAY, addDays(TODAY, 1)])('refuses %s, which is not over', async (day) => {
    expect(await run(day)).toMatchObject({ status: 400, body: { error: 'day_not_over' } });
  });

  it('says when a day was never checked', async () => {
    const reply = await api.call('GET', '/admin/reconciliation/2026-01-01', undefined, { cookie });
    expect(reply).toMatchObject({ status: 200, body: { run: null } });
  });
});

describe('the ledger’s own checks', () => {
  const checks = async () => (await reconcile(api.pool, api.books, YESTERDAY, null)).ledger;

  it('pass on a week of made-up data, with every kind of withdrawal', async () => {
    await api.call('PUT', '/me/pin', { pin: '2580' }, { token: shop.token });
    const bank = { bankCode: '044', accountNumber: '0000004321', pin: '2580' };
    await api.call('PUT', '/bank-account', bank, { token: shop.token });
    await sql(`update bank_accounts set ready_at = now() - interval '1 second'`);
    api.simulator.payoutMs = 60 * 60_000;

    const days = Array.from({ length: 7 }, (_, index) => addDays(TODAY, index - 7));
    let paid = 0;
    for (const [index, day] of days.entries()) {
      for (let n = 0; n < 12; n += 1) {
        const kobo = 100_000 + ((index * 7919 + n * 104_729) % 900_000);
        paid += kobo;
        await pay(`week-${index}-${n}`, kobo, `${day}T${String(8 + n).padStart(2, '0')}:15:00Z`);
      }
    }
    await tools.processAll();

    const { bankAccount } = (await tools.get('/withdrawals/setup', shop.token)).body;
    const outcomes = ['success', 'failed', 'reversed', 'processing', 'created'];
    for (const [index, outcome] of outcomes.entries()) {
      const { withdrawal } = (
        await api.call(
          'POST',
          '/withdrawals',
          { amountKobo: 200_000 + index * 1000, bankAccountId: bankAccount.id, pin: '2580' },
          { token: shop.token, key: crypto.randomUUID() },
        )
      ).body;
      if (outcome === 'created') continue;
      const { pool, simulator: provider, live, app } = api;
      await sendWithdrawal(
        { pool, provider, announce: live.announce, log: app.log },
        withdrawal.id,
      );
      if (outcome === 'processing') continue;
      await sql(
        `update simulator_payouts set result = $2, due_at = now() - interval '2 seconds',
                reverses_at = case when $3 then now() - interval '1 second' end
          where reference = (select reference from withdrawals where id = $1)`,
        [withdrawal.id, outcome === 'failed' ? 'failed' : 'success', outcome === 'reversed'],
      );
      const [{ reference }] = await sql('select reference from withdrawals where id = $1', [
        withdrawal.id,
      ]);
      await provider.tellPayout(reference);
    }
    await tools.processAll();
    const statuses = await sql('select status from withdrawals order by amount_kobo');
    expect(statuses.map(({ status }) => status)).toEqual(outcomes);

    let checked = 0;
    for (const day of days) {
      const found = await reconcile(api.pool, api.books, day, null);
      expect(found.counts).toMatchObject({ match: 12, missing_in_ours: 0, missing_at_provider: 0 });
      expect(isSound(found.ledger)).toBe(true);
      checked += found.ledgerKobo;
    }
    expect(checked).toBe(paid);
    const ledger = await checks();
    // One processing and one only created: 203,000 and 204,000.
    expect(ledger.inTransitKobo).toBe(407_000);
  });

  it('notice a saved balance that someone changed', async () => {
    await breakBooks();
    await sql(
      `update ledger_accounts set balance_kobo = balance_kobo + 1 where code = 'shop_available'`,
    );
    const ledger = await checks();
    expect(ledger.wrongBalances).toBe(1);
    expect(isSound(ledger)).toBe(false);
  });

  it('notice entries that do not balance', async () => {
    await breakBooks();
    // Only possible with the database's own guards switched off.
    await api.owner.query('alter table ledger_entries disable trigger all');
    await api.owner.query(
      `delete from ledger_entries where id = (select max(id) from ledger_entries)`,
    );
    const ledger = await checks();
    expect(ledger.debitsKobo).not.toBe(ledger.creditsKobo);
    expect(isSound(ledger)).toBe(false);
  });

  it('notice a payment whose money never reached the ledger', async () => {
    await pay('row-only', 500_000, `${YESTERDAY}T12:00:00Z`, { lost: true });
    await sql(
      `insert into payments (shop_id, amount_kobo, sender_name, sender_bank, provider, provider_ref, paid_at)
       values ($1, 500000, 'Tunde', 'OPay', 'simulator', 'row-only', $2)`,
      [shop.id, `${YESTERDAY}T12:00:00Z`],
    );
    expect(result((await run()).body.run, 'row-only')).toBe('different_amount');
  });
});

describe('admin sign-in', () => {
  it('refuses a wrong password and a wrong name with the same words', async () => {
    const attempt = (username: string) =>
      api.call('POST', '/admin/sign-in', { username, password: 'guess' });
    const [wrong, unknown] = [await attempt('ada'), await attempt('nobody')];
    expect(wrong.status).toBe(401);
    expect(unknown).toEqual(wrong);
  });

  it('stops guessing after 10 tries from one place', async () => {
    const tries = [];
    for (let index = 0; index < 11; index += 1) {
      tries.push(await api.call('POST', '/admin/sign-in', { username: 'ada', password: 'guess' }));
    }
    expect(tries.at(-1)!.status).toBe(429);
  });

  it('hides the cookie from the page and from other websites', async () => {
    const payload = { username: 'ada', password: await saveAdmin(api.pool, api.config, 'ada') };
    const reply = await api.app.inject({ method: 'POST', url: '/admin/sign-in', payload });
    expect(reply.headers['set-cookie']).toMatch(/HttpOnly; SameSite=Strict/);
    expect(api.logs.join('')).not.toContain(payload.password);
  });

  it('ends on sign-out, after 8 hours, and when the password is replaced', async () => {
    const works = async (c: string) =>
      (await api.call('GET', '/admin/me', undefined, { cookie: c })).status;
    expect(await works(cookie)).toBe(200);
    await api.call('POST', '/admin/sign-out', {}, { cookie });
    expect(await works(cookie)).toBe(401);

    const second = await signIn(await saveAdmin(api.pool, api.config, 'ada'));
    expect(await works(second)).toBe(200);
    await saveAdmin(api.pool, api.config, 'ada');
    expect(await works(second)).toBe(401);

    const third = await signIn(await saveAdmin(api.pool, api.config, 'ada'));
    await sql(`update admin_sessions set expires_at = now() - interval '1 second'`);
    expect(await works(third)).toBe(401);
  });

  it('does not accept a shop owner’s token as a cookie', async () => {
    const request = { headers: { cookie: `chakam_admin=${shop.token}` } };
    await expect(requireAdmin(api.pool, request as never)).rejects.toMatchObject({ status: 401 });
  });
});

describe('the nightly job', () => {
  it('checks yesterday once, however often it runs', async () => {
    await breakBooks();
    await reconcileYesterday(api.pool, api.books, api.app.log);
    await reconcileYesterday(api.pool, api.books, api.app.log);
    expect(await sql('select day, admin_id from reconciliation_runs')).toEqual([
      expect.objectContaining({ admin_id: null }),
    ]);
    expect(api.logs.join('')).toContain('The books need attention');
  });

  it('tries again later when the provider is down', async () => {
    api.simulator.available = false;
    await expect(reconcileYesterday(api.pool, api.books, api.app.log)).rejects.toThrow();
    api.simulator.available = true;
    await reconcileYesterday(api.pool, api.books, api.app.log);
    expect(await sql('select id from reconciliation_runs')).toHaveLength(1);
  });

  it('is scheduled for 2:00 AM in Lagos', async () => {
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
      expect(await sql(`select * from pgboss.schedule where name = 'reconcile'`)).toMatchObject([
        { cron: '0,20,40 2 * * *', timezone: 'Africa/Lagos' },
      ]);
      await jobs.runNow('reconcile');
      await expect
        .poll(() => sql('select id from reconciliation_runs'), { timeout: 10_000 })
        .toHaveLength(1);
    } finally {
      await jobs.stop();
    }
  }, 20_000);
});
