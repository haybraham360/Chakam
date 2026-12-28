import cors from '@fastify/cors';
import type { Health } from '@chakam/shared';
import Fastify, { type FastifyServerOptions } from 'fastify';
import type { Pool } from 'pg';

export function buildApp({
  pool,
  logger = false,
}: {
  pool: Pool;
  logger?: FastifyServerOptions['logger'];
}) {
  const app = Fastify({ logger });

  // Only browsers on this computer. Phones do not use CORS.
  app.register(cors, { origin: /^http:\/\/localhost:\d+$/ });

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

  return app;
}
