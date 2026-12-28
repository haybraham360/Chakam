import { createShopSchema } from '@chakam/shared';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

import type { Config } from '../../config';
import { parse } from '../../errors';
import type { AccountProvider } from '../../providers/types';
import { requireUser } from '../auth/sessions';
import { createShop, currentShop } from './shops';

type Options = { pool: Pool; config: Config; provider: AccountProvider };

export function shopRoutes(app: FastifyInstance, { pool, config, provider }: Options) {
  app.post('/shops', async (request, reply) => {
    const { userId } = await requireUser(pool, config, request);
    const input = parse(createShopSchema, request.body);
    const shop = await createShop(pool, provider, request.log, userId, input);
    return reply.code(201).send({ shop });
  });

  app.get('/shops/current', async (request) => {
    const { userId } = await requireUser(pool, config, request);
    return { shop: await currentShop(pool, userId) };
  });
}
