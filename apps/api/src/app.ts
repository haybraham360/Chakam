import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import type { Health } from '@chakam/shared';
import Fastify, { type FastifyServerOptions } from 'fastify';
import type { Pool } from 'pg';

import type { Config } from './config';
import { handleErrors } from './errors';
import { printCode, type SendCode } from './modules/auth/codes';
import { authRoutes } from './modules/auth/routes';
import { devRoutes } from './modules/dev/routes';
import { shopRoutes } from './modules/shops/routes';
import { Simulator } from './providers/simulator';

type Options = {
  pool: Pool;
  config: Config;
  provider?: Simulator;
  sendCode?: SendCode;
  logger?: FastifyServerOptions['logger'];
};

export function buildApp({
  pool,
  config,
  provider = new Simulator(pool),
  sendCode = printCode,
  logger = false,
}: Options) {
  const app = Fastify({ logger });
  handleErrors(app);

  // Only browsers on this computer. Phones do not use CORS.
  app.register(cors, {
    origin: /^http:\/\/localhost:\d+$/,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  });
  // Off by default. Routes that need a limit set their own.
  app.register(rateLimit, { global: false });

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
    authRoutes(scope, { pool, config, sendCode });
    shopRoutes(scope, { pool, config, provider });
    if (config.NODE_ENV !== 'production' && !config.DEMO_MODE) {
      devRoutes(scope, { simulator: provider });
    }
  });

  return app;
}
