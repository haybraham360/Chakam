import { paymentFilterSchema, type Balance, type Payment, type PaymentPage } from '@chakam/shared';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Config } from '../../config';
import { ApiError, parse } from '../../errors';
import { getShopBalance } from '../../ledger/accounts';
import { requireAccess } from '../shops/members';
import { findPayment, listPayments, receivedToday } from './payments';

const listQuery = z.object({
  filter: paymentFilterSchema.default('all'),
  cursor: z.uuid().optional(),
});
const idParams = z.object({ id: z.uuid() });

export function paymentRoutes(
  app: FastifyInstance,
  { pool, config }: { pool: Pool; config: Config },
) {
  app.get('/payments', async (request): Promise<PaymentPage> => {
    const { shopId } = await requireAccess(pool, config, request, 'see_payments');
    return listPayments(pool, shopId, parse(listQuery, request.query));
  });

  app.get('/payments/:id', async (request): Promise<{ payment: Payment }> => {
    const { shopId } = await requireAccess(pool, config, request, 'see_payments');
    const params = idParams.safeParse(request.params);
    const payment = params.success && (await findPayment(pool, shopId, params.data.id));
    // The same reply for another shop's payment, so nobody can learn that it exists.
    if (!payment) throw new ApiError(404, 'not_found', 'We can’t find that payment.');
    return { payment };
  });

  app.get('/balance', async (request): Promise<Balance> => {
    const { shopId } = await requireAccess(pool, config, request, 'see_balance');
    const [availableKobo, today] = await Promise.all([
      getShopBalance(pool, shopId),
      receivedToday(pool, shopId),
    ]);
    return { availableKobo, today };
  });
}
