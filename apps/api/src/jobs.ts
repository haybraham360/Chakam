import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { PgBoss } from 'pg-boss';

import { finishPendingShops } from './modules/shops/shops';
import type { AccountProvider } from './providers/types';

type Options = { pool: Pool; provider: AccountProvider; log: FastifyBaseLogger };

/**
 * Background work. pg-boss keeps its queue in our PostgreSQL, so jobs survive a restart, and with
 * several servers each job still runs on only one of them.
 */
export async function startJobs({ pool, provider, log }: Options) {
  const jobs = {
    'finish-pending-shops': {
      cron: '* * * * *',
      run: () => finishPendingShops(pool, provider, log),
    },
  };

  const boss = new PgBoss({ db: { executeSql: (text, values) => pool.query(text, values) } });
  boss.on('error', (error) => log.error({ err: error }, 'Job runner failed'));
  await boss.start();
  for (const [name, { cron, run }] of Object.entries(jobs)) {
    await boss.createQueue(name);
    await boss.work(name, run);
    await boss.schedule(name, cron);
  }

  return {
    runNow: (name: keyof typeof jobs) => boss.send(name),
    stop: () => boss.stop({ graceful: true, timeout: 5000 }),
  };
}
