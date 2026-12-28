import { newSaleSchema, type Sale } from '@chakam/shared';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Config } from '../../config';
import { readKey } from '../../db/idempotency';
import { ApiError, parse } from '../../errors';
import type { LiveUpdates } from '../payments/live';
import { requireAccess } from '../shops/members';
import { closeSale, findSale, listOpenSales, matchPayment, startSale } from './sales';

type Options = { pool: Pool; config: Config; live: LiveUpdates };

const params = z.object({ id: z.uuid() });

/** An id that could not exist gets the same reply as one that does not. */
function readId(request: FastifyRequest): string {
  const result = params.safeParse(request.params);
  if (!result.success) throw new ApiError(404, 'not_found', 'We can’t find that.');
  return result.data.id;
}

export function saleRoutes(app: FastifyInstance, { pool, config, live }: Options) {
  /** Called once the change is saved, so the other phones find it when they look. */
  async function tellPhones(request: FastifyRequest, shopId: string, sale: Sale) {
    await live
      .announce(shopId, { type: 'sale.updated', saleId: sale.id })
      // The sale is saved. Failing to mention it must not look like a failed sale.
      .catch((error: unknown) => request.log.error({ err: error }, 'Could not tell the phones'));
    return { sale };
  }

  app.post('/sales', async (request, reply) => {
    const member = await requireAccess(pool, config, request, 'sell');
    const input = parse(newSaleSchema, request.body);
    const sale = await startSale(pool, member, readKey(request), input);
    reply.code(201);
    return tellPhones(request, member.shopId, sale);
  });

  app.get('/sales', async (request) => {
    const { shopId } = await requireAccess(pool, config, request, 'sell');
    return { sales: await listOpenSales(pool, shopId) };
  });

  app.get('/sales/:id', async (request) => {
    const { shopId } = await requireAccess(pool, config, request, 'sell');
    return { sale: await findSale(drizzle(pool), shopId, readId(request)) };
  });

  app.post('/sales/:id/cancel', async (request) => {
    const member = await requireAccess(pool, config, request, 'sell');
    const sale = await closeSale(pool, member, readId(request), 'cancelled');
    return tellPhones(request, member.shopId, sale);
  });

  app.post('/sales/:id/accept-part', async (request) => {
    const member = await requireAccess(pool, config, request, 'sell');
    const sale = await closeSale(pool, member, readId(request), 'accepted_short');
    return tellPhones(request, member.shopId, sale);
  });

  app.post('/payments/:id/match', async (request) => {
    const member = await requireAccess(pool, config, request, 'sell');
    const { saleId } = parse(z.object({ saleId: z.uuid() }), request.body);
    const sale = await matchPayment(pool, member, { paymentId: readId(request), saleId });
    return tellPhones(request, member.shopId, sale);
  });
}
