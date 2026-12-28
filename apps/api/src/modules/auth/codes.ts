import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

import { and, count, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import type { Config } from '../../config';
import { loginCodes } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { ApiError } from '../../errors';

const CODES_PER_HOUR = 5;
const MAX_TRIES = 5;

export type SendCode = (phone: string, code: string) => void;

/** Development only. In production the config insists on demo mode, which sends nothing. */
export const printCode: SendCode = (phone, code) => {
  console.log(`\n  Sign-in code for ${phone}: ${code}\n`);
};

/**
 * A plain hash of six digits can be undone by trying all million. Mixing in a secret that is not in
 * the database stops that. The phone is included, so a code only works for the number it went to.
 */
function hashCode(config: Config, phone: string, code: string) {
  return createHmac('sha256', config.PIN_PEPPER).update(`login-code:${phone}:${code}`).digest();
}

/** Gives back the code, so the route can show it in development. */
export async function requestCode(pool: Pool, config: Config, send: SendCode, phone: string) {
  const isDemo = config.DEMO_MODE && config.DEMO_PHONES.includes(phone);
  const code = isDemo ? '000000' : String(randomInt(1_000_000)).padStart(6, '0');

  await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    // One request at a time for each number. Otherwise several could count four codes and all pass.
    await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${phone}, 0))`);
    const [recent] = await db
      .select({ total: count() })
      .from(loginCodes)
      .where(
        and(eq(loginCodes.phone, phone), gt(loginCodes.createdAt, sql`now() - interval '1 hour'`)),
      );
    if ((recent?.total ?? 0) >= CODES_PER_HOUR) {
      throw new ApiError(
        429,
        'too_many_requests',
        'Too many codes for this number. Try again in an hour.',
      );
    }
    await db.insert(loginCodes).values({
      phone,
      codeHash: hashCode(config, phone, code).toString('hex'),
      expiresAt: sql`now() + interval '5 minutes'`,
      // On the public demo, other numbers get the same reply but a code that never works.
      usedAt: config.DEMO_MODE && !isDemo ? sql`now()` : null,
    });
  });

  if (!config.DEMO_MODE) send(phone, code);
  return code;
}

/** Throws unless this is the newest code for the number, still fresh, unused and under 5 tries. */
export async function useCode(pool: Pool, config: Config, phone: string, code: string) {
  const db = drizzle(pool);
  const refuse = () =>
    new ApiError(
      400,
      'wrong_code',
      'That code is wrong or has expired. Check it, or get a new one.',
    );

  const newest = db
    .select({ id: loginCodes.id })
    .from(loginCodes)
    .where(eq(loginCodes.phone, phone))
    .orderBy(desc(loginCodes.createdAt))
    .limit(1);
  const stillGood = and(isNull(loginCodes.usedAt), gt(loginCodes.expiresAt, sql`now()`));

  // Count the try before looking at the code, in one statement, so requests sent together cannot
  // share a try.
  const [row] = await db
    .update(loginCodes)
    .set({ tries: sql`${loginCodes.tries} + 1` })
    .where(and(eq(loginCodes.id, newest), stillGood, lt(loginCodes.tries, MAX_TRIES)))
    .returning({ id: loginCodes.id, codeHash: loginCodes.codeHash });
  if (!row) throw refuse();
  if (!timingSafeEqual(Buffer.from(row.codeHash, 'hex'), hashCode(config, phone, code))) {
    throw refuse();
  }

  // Only one request can mark it used.
  const used = await db
    .update(loginCodes)
    .set({ usedAt: sql`now()` })
    .where(and(eq(loginCodes.id, row.id), isNull(loginCodes.usedAt)))
    .returning({ id: loginCodes.id });
  if (used.length === 0) throw refuse();
}
