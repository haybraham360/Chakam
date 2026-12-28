import { newInviteSchema, type Invite, type StaffList } from '@chakam/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Config } from '../../config';
import { ApiError, parse } from '../../errors';
import type { LiveUpdates } from '../payments/live';
import { requireAccess } from '../shops/members';
import { cancelInvite, inviteStaff, listStaff, removeStaff } from './staff';

type Options = { pool: Pool; config: Config; live: LiveUpdates };

const params = z.object({ id: z.uuid() });

function readId(request: FastifyRequest): string {
  const id = params.safeParse(request.params).data?.id;
  if (!id) throw new ApiError(404, 'not_found', 'They are no longer on this list.');
  return id;
}

export function staffRoutes(app: FastifyInstance, { pool, config, live }: Options) {
  app.get('/staff', async (request): Promise<StaffList> => {
    const { shopId } = await requireAccess(pool, config, request, 'manage_staff');
    return listStaff(pool, shopId, live.connectedUsers());
  });

  app.post('/staff/invites', async (request, reply): Promise<{ invite: Invite }> => {
    const owner = await requireAccess(pool, config, request, 'manage_staff');
    const invite = await inviteStaff(pool, owner, parse(newInviteSchema, request.body));
    reply.code(201);
    return { invite };
  });

  app.delete('/staff/invites/:id', async (request, reply) => {
    const owner = await requireAccess(pool, config, request, 'manage_staff');
    await cancelInvite(pool, owner, readId(request));
    return reply.code(204).send();
  });

  app.delete('/staff/:id', async (request, reply) => {
    const owner = await requireAccess(pool, config, request, 'manage_staff');
    const userId = await removeStaff(pool, config, owner, readId(request));
    // Only after it is saved, so a phone that reconnects at once is refused.
    live.disconnect(userId);
    return reply.code(204).send();
  });
}
