import { randomBytes } from 'node:crypto';

import { demoPaymentSchema } from '@chakam/shared';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Config } from '../../config';
import { ApiError, parse } from '../../errors';
import type { Simulator } from '../../providers/simulator';
import { perPhone } from '../auth/sessions';
import { requireAccess } from '../shops/members';
import { currentShop } from '../shops/shops';
import { findWithdrawal } from '../withdrawals/withdrawals';

type Options = { pool: Pool; config: Config; simulator: Simulator };

const params = z.object({ id: z.uuid() });

/**
 * Plays the customer and the bank, so one person with one phone can see everything. Unlike the
 * /dev routes these are safe online: they need a sign-in, and only touch that person's own shop.
 */
export function demoRoutes(app: FastifyInstance, { pool, config, simulator }: Options) {
  const limit = perPhone(config, 30, '10 minutes');

  app.post('/demo/pay', limit, async (request, reply) => {
    const { userId } = await requireAccess(pool, config, request, 'sell');
    const { amountKobo } = parse(demoPaymentSchema, request.body);
    const account = (await currentShop(pool, userId))?.account;
    if (!account) throw new ApiError(409, 'no_account', 'Your account number is not ready yet.');
    await customerPays(simulator, {
      accountNumber: account.number,
      amountKobo,
      senderName: 'Tunde Bakare',
      senderBank: 'OPay',
    });
    return reply.code(204).send();
  });

  app.post('/demo/withdrawals/:id/reject', limit, async (request, reply) => {
    const { shopId } = await requireAccess(pool, config, request, 'withdraw');
    const id = params.safeParse(request.params).data?.id;
    if (!id) throw new ApiError(404, 'not_found', 'We can’t find that withdrawal.');
    const { reference } = await findWithdrawal(drizzle(pool), shopId, id);
    await simulator.rejectPayout(reference);
    return reply.code(204).send();
  });
}

type Transfer = {
  accountNumber: string;
  amountKobo: number;
  senderName: string;
  senderBank: string;
  paidAt?: Date;
};

/** The provider takes the money, then tells us through the real webhook, signature and all. */
export async function customerPays(simulator: Simulator, transfer: Transfer) {
  const { paidAt = new Date() } = transfer;
  const reference = `SIM-${randomBytes(6).toString('hex').toUpperCase()}`;
  const payment = { ...transfer, reference };
  await simulator.takePayment({ ...payment, paidAt });
  await simulator.deliver(simulator.paymentWebhook({ ...payment, paidAt: paidAt.toISOString() }));
}
