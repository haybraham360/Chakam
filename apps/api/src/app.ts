import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import type { Health } from '@chakam/shared';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Pool } from 'pg';

import { adminPage } from './adminPage';
import { hasDemoTools, isDevelopment, type Config } from './config';
import { ApiError, handleErrors } from './errors';
import { safeError } from './logging';
import { adminRoutes } from './modules/admin/routes';
import type { SendCode } from './modules/auth/codes';
import { authRoutes } from './modules/auth/routes';
import { callerAddress } from './modules/auth/sessions';
import { demoRoutes } from './modules/demo/routes';
import { devRoutes } from './modules/dev/routes';
import { LiveUpdates, liveRoutes } from './modules/payments/live';
import { paymentRoutes } from './modules/payments/routes';
import { webhookRoutes } from './modules/payments/webhooks';
import { reportRoutes } from './modules/reports/routes';
import { saleRoutes } from './modules/sales/routes';
import { shopRoutes } from './modules/shops/routes';
import { staffRoutes } from './modules/staff/routes';
import { runEveningPayouts } from './modules/withdrawals/evening';
import { withdrawalRoutes } from './modules/withdrawals/routes';
import { Simulator } from './providers/simulator';

type Options = {
  pool: Pool;
  config: Config;
  provider?: Simulator;
  live?: LiveUpdates;
  /** Without a job runner, saved events wait for the sweeper. */
  onEventSaved?: (eventId: string) => Promise<unknown>;
  /** The same for new withdrawals. */
  onWithdrawalSaved?: (id: string) => Promise<unknown>;
  sendCode?: SendCode;
  /** Lets a test see every route, so none is forgotten. */
  onRoute?: (method: string, url: string) => void;
  logger?: FastifyServerOptions['logger'];
};

export function buildApp({
  pool,
  config,
  provider = new Simulator(pool, config.SIMULATOR_WEBHOOK_SECRET),
  live = new LiveUpdates(pool),
  onEventSaved = async () => {},
  onWithdrawalSaved = async () => {},
  // Nothing is sent. In development the reply carries the code, and the demo has a fixed one.
  sendCode = () => {},
  onRoute,
  logger = false,
}: Options) {
  const isLive = config.NODE_ENV === 'production';
  const app = Fastify({
    logger: logger
      ? { ...(logger === true ? {} : logger), serializers: { err: safeError } }
      : false,
    // Online, the host's own proxy stands in front of us and says who is really calling. Only it is
    // believed. Otherwise anyone could invent an address and escape the limits. Railway's proxies
    // have no fixed addresses, but nothing from outside can reach us without passing one.
    trustProxy: isLive && (config.ON_RAILWAY || 'loopback,linklocal,uniquelocal'),
  });
  handleErrors(app);
  if (isLive) requireHttps(app);
  if (onRoute) {
    app.addHook('onRoute', ({ method, url }) =>
      [method].flat().forEach((one) => onRoute(one, url)),
    );
  }
  // Its webhooks take the real route, signature check and all.
  provider.deliver = ({ body, headers }) =>
    app.inject({
      method: 'POST',
      url: '/webhooks/simulator',
      payload: body,
      // It never leaves this server.
      headers: { ...headers, 'x-forwarded-proto': 'https' },
    });
  app.addHook('onClose', async () => provider.stop());

  // Only browsers on this computer, and the web version. Phones do not use CORS.
  app.register(cors, {
    origin: [/^http:\/\/localhost:\d+$/, ...(config.WEB_APP ? [config.WEB_APP] : [])],
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  });
  // Off by default. Routes that need a limit set their own.
  app.register(rateLimit, {
    global: false,
    keyGenerator: (request) => callerAddress(config, request),
  });
  // Phones only send one short message each.
  app.register(websocket, { options: { maxPayload: 4096 } });

  app.get('/health', async (request, reply): Promise<Health> => {
    try {
      await pool.query('select 1');
      return { status: 'ok', database: 'up' };
    } catch (error) {
      request.log.error(error, 'Database check failed');
      reply.code(503);
      return { status: 'error', database: 'down' };
    }
  });

  // Registered as a plugin, so it loads after the rate limiter it depends on.
  app.register(async (scope) => {
    authRoutes(scope, {
      pool,
      config,
      sendCode,
      onStaffJoined: (shopId) => live.announce(shopId, { type: 'staff.updated' }),
    });
    staffRoutes(scope, { pool, config, live });
    reportRoutes(scope, { pool, config });
    shopRoutes(scope, { pool, config, provider });
    paymentRoutes(scope, { pool, config });
    saleRoutes(scope, { pool, config, live });
    withdrawalRoutes(scope, { pool, config, provider, onWithdrawalSaved });
    liveRoutes(scope, { config, live });
    adminRoutes(scope, {
      pool,
      config,
      books: { name: 'simulator', provider },
      announce: live.announce,
    });
    if (hasDemoTools(config)) demoRoutes(scope, { pool, config, simulator: provider });
    if (isDevelopment(config)) {
      devRoutes(scope, {
        simulator: provider,
        eveningPayouts: () => runEveningPayouts({ pool, config, log: app.log, onWithdrawalSaved }),
      });
    }
  });

  if (config.ADMIN_PAGE) adminPage(app, config.ADMIN_PAGE);

  // On its own, because it reads request bodies differently.
  app.register(async (scope) =>
    webhookRoutes(scope, { pool, providers: { simulator: provider }, onEventSaved }),
  );

  return app;
}

/** Tokens and PINs must never cross the internet in the open. */
function requireHttps(app: FastifyInstance) {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    // The host checks our health from inside, without HTTPS.
    if (request.protocol === 'https' || request.url === '/health') return;
    throw new ApiError(403, 'https_only', 'Use https:// to reach Chakam.');
  });
}
