import { createHash } from 'node:crypto';

import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import { ApiError, parse } from '../errors';
import { idempotencyKeys } from './schema';
import type { Tx } from './transaction';

type Request = { userId: string; key: string; action: string; input: object };

/** The phone makes one key for each thing it wants done, and sends it again with every retry. */
export const readKey = (request: FastifyRequest) =>
  parse(z.uuid(), request.headers['idempotency-key']);

/**
 * Does the work once for each key, and gives every repeat the first answer. The key is saved in the
 * same transaction as the work, so there is never one without the other. A repeat that arrives
 * while the first is still running waits for it on the insert.
 */
export async function once<Result extends object>(
  tx: Tx,
  { userId, key, action, input }: Request,
  work: () => Promise<Result>,
): Promise<Result> {
  const db = drizzle(tx);
  const requestHash = createHash('sha256')
    .update(JSON.stringify([action, input]))
    .digest('hex');
  const thisKey = and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key));

  const [mine] = await db
    .insert(idempotencyKeys)
    .values({ userId, key, requestHash })
    .onConflictDoNothing()
    .returning({ key: idempotencyKeys.key });
  if (mine) {
    const response = await work();
    await db.update(idempotencyKeys).set({ response }).where(thisKey);
    return response;
  }

  const [first] = await db.select().from(idempotencyKeys).where(thisKey);
  if (first?.requestHash !== requestHash) {
    throw new ApiError(409, 'key_reused', 'Something went wrong. Go back and try again.');
  }
  return first.response as Result;
}
