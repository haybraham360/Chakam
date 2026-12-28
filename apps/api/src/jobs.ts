import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { PgBoss } from 'pg-boss';

import type { Config } from './config';
import { causeOf } from './errors';
import { checkForFraud } from './modules/admin/flags';
import { reconcileYesterday, type Books } from './modules/admin/reconcile';
import { ensureDemo, resetDemo } from './modules/demo/reset';
import type { Announce } from './modules/payments/live';
import { processEvent, processWaitingEvents } from './modules/payments/process';
import { expireSales } from './modules/sales/sales';
import { finishPendingShops } from './modules/shops/shops';
import { runEveningPayouts } from './modules/withdrawals/evening';
import { checkWithdrawals, sendWithdrawal } from './modules/withdrawals/payouts';
import type { Simulator } from './providers/simulator';
import type { AccountProvider, PayoutProvider, WebhookProviders } from './providers/types';

type Options = {
  pool: Pool;
  config: Config;
  providers: WebhookProviders;
  accounts: AccountProvider;
  payouts: PayoutProvider;
  books: Books;
  announce: Announce;
  /** Only the online demo. Its data starts again every night. */
  demo?: { simulator: Simulator; disconnect: (userId: string) => void };
  log: FastifyBaseLogger;
};

const EVERY_MINUTE = '* * * * *';
/** 8:00 PM, then twice more in case the server was down. Each shop is still paid once. */
const EVENING = '0,10,20 20 * * *';
const EVENING_PAYOUTS = 'evening-payouts';
/** 2:00 AM, then twice more in case the provider was down. A finished day is not checked again. */
const NIGHT = '0,20,40 2 * * *';
const RECONCILE = 'reconcile';
/** 3:00 AM, after the day before has been reconciled. */
const DEMO_NIGHT = '0 3 * * *';
const RESET_DEMO = 'reset-demo';
const PROCESS_EVENT = 'process-event';
const SEND_WITHDRAWAL = 'send-withdrawal';

/**
 * Background work. pg-boss keeps its queue in our PostgreSQL, so jobs survive a restart, and with
 * several servers each job still runs on only one of them.
 */
export async function startJobs({
  pool,
  config,
  providers,
  accounts,
  payouts: provider,
  books,
  announce,
  demo,
  log,
}: Options) {
  const payouts = { pool, provider, announce, log };
  const sweepers = {
    'finish-pending-shops': () => finishPendingShops(pool, accounts, log),
    'process-waiting-events': () => processWaitingEvents(pool, providers, log, announce),
    'expire-sales': () => expireSales(pool, announce),
    'check-withdrawals': () => checkWithdrawals(payouts),
    'check-for-fraud': () => checkForFraud(pool, log),
  };

  // db:migrate makes the schema, because the API's own user may not.
  const boss = new PgBoss({
    createSchema: false,
    db: { executeSql: (text, values) => pool.query(text, values) },
  });
  boss.on('error', (error) => log.error({ err: error }, 'Job runner failed'));
  await boss.start();

  for (const [name, run] of Object.entries(sweepers)) {
    await boss.createQueue(name);
    await boss.work(name, run);
    await boss.schedule(name, EVERY_MINUTE);
  }

  await boss.createQueue(PROCESS_EVENT);
  await boss.work<{ eventId: string }>(
    PROCESS_EVENT,
    // Someone is standing at the counter, so look for new payments twice a second.
    { pollingIntervalSeconds: 0.5, batchSize: 20 },
    async (jobs) => {
      for (const { data } of jobs) {
        await processEvent(pool, providers, data.eventId, announce).catch((error) =>
          log.error({ err: causeOf(error), eventId: data.eventId }, 'Left for the sweeper'),
        );
      }
    },
  );

  await boss.createQueue(SEND_WITHDRAWAL);
  await boss.work<{ id: string }>(
    SEND_WITHDRAWAL,
    { pollingIntervalSeconds: 0.5 },
    async (jobs) => {
      for (const { data } of jobs) await sendWithdrawal(payouts, data.id);
    },
  );

  const send = (id: string) => boss.send(SEND_WITHDRAWAL, { id });
  await boss.createQueue(EVENING_PAYOUTS);
  await boss.work(EVENING_PAYOUTS, () =>
    runEveningPayouts({ pool, config, log, onWithdrawalSaved: send }),
  );
  await boss.schedule(EVENING_PAYOUTS, EVENING, null, { tz: 'Africa/Lagos' });

  await boss.createQueue(RECONCILE);
  await boss.work(RECONCILE, () => reconcileYesterday(pool, books, log));
  await boss.schedule(RECONCILE, NIGHT, null, { tz: 'Africa/Lagos' });

  if (demo) {
    const options = { pool, config, log, ...demo };
    await boss.createQueue(RESET_DEMO);
    // Only the nightly one always starts again. A restart of the server keeps today's data.
    await boss.work<{ start?: boolean }>(RESET_DEMO, async ([job]) =>
      job?.data?.start ? ensureDemo(options) : resetDemo(options),
    );
    await boss.schedule(RESET_DEMO, DEMO_NIGHT, null, { tz: 'Africa/Lagos' });
    await boss.send(RESET_DEMO, { start: true });
  }

  return {
    sendWithdrawal: send,
    processEvent: (eventId: string) => boss.send(PROCESS_EVENT, { eventId }),
    runNow: (name: keyof typeof sweepers | typeof EVENING_PAYOUTS | typeof RECONCILE) =>
      boss.send(name),
    stop: () => boss.stop({ graceful: true, timeout: 5000 }),
  };
}
