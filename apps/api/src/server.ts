import { Pool } from 'pg';

import { buildApp } from './app';
import { loadConfig } from './config';
import { refuseOwner } from './db/access';
import { startJobs } from './jobs';
import { LiveUpdates } from './modules/payments/live';
import { Simulator } from './providers/simulator';
import { finishReports, startReports } from './reports';

const config = loadConfig(process.env);
const pool = new Pool({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 3000 });
await refuseOwner(pool);
const provider = new Simulator(pool, config.SIMULATOR_WEBHOOK_SECRET);
const live = new LiveUpdates(pool);
const app = buildApp({
  pool,
  live,
  config,
  provider,
  onEventSaved: (eventId) => jobs.processEvent(eventId),
  onWithdrawalSaved: (id) => jobs.sendWithdrawal(id),
  logger: config.SENTRY_DSN
    ? startReports(config.SENTRY_DSN, config.NODE_ENV ?? 'development')
    : true,
});

// Without this, losing the database would crash the server.
pool.on('error', (error) => app.log.error(error, 'Idle database connection failed'));

const jobs = await startJobs({
  pool,
  config,
  providers: { simulator: provider },
  accounts: provider,
  payouts: provider,
  books: { name: 'simulator', provider },
  announce: live.announce,
  demo: config.DEMO_MODE
    ? { simulator: provider, disconnect: (userId) => live.disconnect(userId) }
    : undefined,
  log: app.log,
});

async function stop() {
  await app.close();
  await jobs.stop();
  await pool.end();
  if (config.SENTRY_DSN) await finishReports();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

// 0.0.0.0 lets a phone on the same Wi-Fi reach the API.
await app.listen({ host: '0.0.0.0', port: config.PORT });
