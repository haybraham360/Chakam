import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyRequest } from 'fastify';
import type { Pool } from 'pg';

import type { Config } from '../../config';
import { memberships } from '../../db/schema';
import { ApiError } from '../../errors';
import { isAllowed, type Action } from '../../permissions';
import { requireUser } from '../auth/sessions';

/** The shop always comes from the person's membership, never from the request. */
async function findMember(pool: Pool, config: Config, request: FastifyRequest) {
  const { userId } = await requireUser(pool, config, request);
  const [member] = await drizzle(pool)
    .select({ shopId: memberships.shopId, role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.status, 'active')))
    .limit(1);
  if (!member) throw new ApiError(403, 'no_shop', 'You are not part of a shop.');
  return { userId, ...member };
}

/** Checked on every request, against the table in permissions.ts. */
export async function requireAccess(
  pool: Pool,
  config: Config,
  request: FastifyRequest,
  action: Action,
) {
  const member = await findMember(pool, config, request);
  if (!isAllowed(member.role, action)) {
    throw new ApiError(403, 'owner_only', 'Only the shop owner can do this.');
  }
  return member;
}
