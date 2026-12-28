import {
  newBankAccountSchema,
  newWithdrawalSchema,
  type BankAccount,
  type Withdrawal,
  type WithdrawalSetup,
} from '@chakam/shared';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Config } from '../../config';
import { readKey } from '../../db/idempotency';
import { ApiError, parse } from '../../errors';
import type { PayoutProvider } from '../../providers/types';
import { checkPin } from '../auth/pin';
import { requireOwner } from '../shops/members';
import { saveBankAccount } from './bankAccounts';
import { createWithdrawal, findWithdrawal, listWithdrawals, withdrawalSetup } from './withdrawals';

type Options = {
  pool: Pool;
  config: Config;
  provider: PayoutProvider;
  /** Asks the job runner to send a withdrawal now. */
  onWithdrawalSaved: (id: string) => Promise<unknown>;
};

const params = z.object({ id: z.uuid() });

export function withdrawalRoutes(
  app: FastifyInstance,
  { pool, config, provider, onWithdrawalSaved }: Options,
) {
  app.put('/bank-account', async (request): Promise<{ bankAccount: BankAccount }> => {
    const owner = await requireOwner(pool, config, request);
    const { pin, ...account } = parse(newBankAccountSchema, request.body);
    await checkPin(pool, config, owner.userId, pin);
    return { bankAccount: await saveBankAccount(pool, config, provider, owner, account) };
  });

  app.get('/withdrawals/setup', async (request): Promise<WithdrawalSetup> => {
    const { shopId } = await requireOwner(pool, config, request);
    return withdrawalSetup(pool, config, shopId);
  });

  app.get('/withdrawals', async (request): Promise<{ withdrawals: Withdrawal[] }> => {
    const { shopId } = await requireOwner(pool, config, request);
    return { withdrawals: await listWithdrawals(pool, shopId) };
  });

  app.get('/withdrawals/:id', async (request): Promise<{ withdrawal: Withdrawal }> => {
    const { shopId } = await requireOwner(pool, config, request);
    const id = params.safeParse(request.params).data?.id;
    if (!id) throw new ApiError(404, 'not_found', 'We can’t find that withdrawal.');
    return { withdrawal: await findWithdrawal(drizzle(pool), shopId, id) };
  });

  app.post('/withdrawals', async (request, reply): Promise<{ withdrawal: Withdrawal }> => {
    const owner = await requireOwner(pool, config, request);
    const key = readKey(request);
    const { pin, ...input } = parse(newWithdrawalSchema, request.body);
    await checkPin(pool, config, owner.userId, pin);

    const withdrawal = await createWithdrawal(pool, config, owner, key, input);
    // Not awaited: it is safely saved, so the phone can have its answer. If this fails, the
    // sweeper sends it within a minute.
    onWithdrawalSaved(withdrawal.id).catch((error) =>
      request.log.warn({ err: error, withdrawalId: withdrawal.id }, 'Left for the sweeper'),
    );
    reply.code(201);
    return { withdrawal };
  });
}
