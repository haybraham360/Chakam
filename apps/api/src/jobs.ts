import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { PgBoss } from 'pg-boss';

import { causeOf } from './errors';
import type { Announce } from './modules/payments/live';
import { processEvent, processWaitingEvents } from './modules/payments/process';
import { expireSales } from './modules/sales/sales';
import { finishPendingShops } from './modules/shops/shops';
import type { AccountProvider, WebhookProviders } from './providers/types';

type Options = {
  pool: Pool;
  providers: WebhookProviders;
  accounts: AccountProvider;
  announce: Announce;
  log: FastifyBaseLogger;
};

const EVERY_MINUTE = '* * * * *';
const PROCESS_EVENT = 'process-event';

/**
 * Background work. pg-boss keeps its queue in our PostgreSQL, so jobs survive a restart, and with
 * several servers each job still runs on only one of them.
 */
export async function startJobs({ pool, providers, accounts, announce, log }: Options) {
  const sweepers = {
    'finish-pending-shops': () => finishPendingShops(pool, accounts, log),
    'process-waiting-events': () => processWaitingEvents(pool, providers, log, announce),
    'expire-sales': () => expireSales(pool, announce),
  };

  const boss = new PgBoss({ db: { executeSql: (text, values) => pool.query(text, values) } });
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

  return {
    processEvent: (eventId: string) => boss.send(PROCESS_EVENT, { eventId }),
    runNow: (name: keyof typeof sweepers) => boss.send(name),
    stop: () => boss.stop({ graceful: true, timeout: 5000 }),
  };
}
