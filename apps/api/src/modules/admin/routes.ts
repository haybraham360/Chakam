import { adminSignInSchema, reviewFlagSchema } from '@chakam/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Config } from '../../config';
import { parse } from '../../errors';
import type { Announce } from '../payments/live';
import { COOKIE, requireAdmin, SESSION_HOURS, signInAdmin, signOutAdmin } from './admins';
import { listFlags, reviewFlag } from './flags';
import { latestRun, reconcile, recoverPayment, type Books } from './reconcile';

type Options = { pool: Pool; config: Config; books: Books; announce: Announce };

const readDay = (request: FastifyRequest) =>
  parse(z.object({ date: z.iso.date() }), request.params).date;
const flagQuery = z.object({ show: z.enum(['waiting', 'reviewed']).default('waiting') });
const flagParams = z.object({ id: z.uuid() });
const recoverBody = z.object({ reference: z.string().min(1).max(200) });

/** There is no route that edits a payment or a balance, on purpose. */
export function adminRoutes(app: FastifyInstance, { pool, config, books, announce }: Options) {
  // The page's own code cannot read the cookie, and other websites cannot make a browser send it.
  const cookie = (value: string, seconds: number) =>
    `${COOKIE}=${value}; Path=/admin; Max-Age=${seconds}; HttpOnly; SameSite=Strict` +
    (config.NODE_ENV === 'production' ? '; Secure' : '');

  app.post(
    '/admin/sign-in',
    { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const token = await signInAdmin(pool, config, parse(adminSignInSchema, request.body));
      return reply
        .header('set-cookie', cookie(token, SESSION_HOURS * 3600))
        .code(204)
        .send();
    },
  );

  app.post('/admin/sign-out', async (request, reply) => {
    await signOutAdmin(pool, request);
    return reply.header('set-cookie', cookie('', 0)).code(204).send();
  });

  app.get('/admin/me', async (request) => {
    const { username } = await requireAdmin(pool, request);
    return { username };
  });

  app.get('/admin/reconciliation/:date', async (request) => {
    await requireAdmin(pool, request);
    return { run: await latestRun(pool, readDay(request)) };
  });

  app.post('/admin/reconciliation/:date/run', async (request) => {
    const { id } = await requireAdmin(pool, request);
    return { run: await reconcile(pool, books, readDay(request), id) };
  });

  app.post('/admin/reconciliation/:date/recover', async (request) => {
    const { id } = await requireAdmin(pool, request);
    const { reference } = parse(recoverBody, request.body);
    return {
      run: await recoverPayment({ pool, books, announce }, readDay(request), reference, id),
    };
  });

  app.get('/admin/flags', async (request) => {
    await requireAdmin(pool, request);
    return listFlags(pool, parse(flagQuery, request.query).show);
  });

  app.post('/admin/flags/:id/review', async (request, reply) => {
    const { id: adminId } = await requireAdmin(pool, request);
    const { id } = parse(flagParams, request.params);
    await reviewFlag(pool, id, adminId, parse(reviewFlagSchema, request.body));
    return reply.code(204).send();
  });
}
