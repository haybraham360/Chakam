import { isWeakPin } from '@chakam/shared';
import { hash, verify } from '@node-rs/argon2';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import type { Config } from '../../config';
import { users } from '../../db/schema';
import { ApiError } from '../../errors';

const MAX_TRIES = 5;

/**
 * Argon2id is slow on purpose, and the pepper is a secret kept outside the database. With only
 * 10,000 possible PINs, a stolen database could still be guessed without the pepper.
 */
const options = (config: Config) => ({ secret: new TextEncoder().encode(config.PIN_PEPPER) });

export async function checkPin(pool: Pool, config: Config, userId: string, pin: string) {
  const db = drizzle(pool);

  // Count the try first, and lock on the fifth, before the slow check. If we counted afterwards,
  // hundreds of guesses sent together would all be checked before the count caught up.
  const tries = sql`case when ${users.pinLockedUntil} is null then ${users.pinTries} + 1 else 1 end`;
  const [user] = await db
    .update(users)
    .set({
      pinTries: tries,
      pinLockedUntil: sql`case when ${tries} >= ${MAX_TRIES} then now() + interval '15 minutes' end`,
    })
    .where(
      and(
        eq(users.id, userId),
        sql`${users.pinHash} is not null`,
        sql`(${users.pinLockedUntil} is null or ${users.pinLockedUntil} <= now())`,
      ),
    )
    .returning({ pinHash: users.pinHash, pinTries: users.pinTries });

  if (!user?.pinHash) {
    const [current] = await db
      .select({ pinHash: users.pinHash })
      .from(users)
      .where(eq(users.id, userId));
    if (!current?.pinHash) throw new ApiError(409, 'no_pin', 'Create a PIN first.');
    throw locked();
  }

  if (!(await verify(user.pinHash, pin, options(config)))) {
    const triesLeft = MAX_TRIES - user.pinTries;
    if (triesLeft <= 0) throw locked();
    const words = triesLeft === 1 ? '1 try left' : `${triesLeft} tries left`;
    throw new ApiError(403, 'wrong_pin', `Wrong PIN. ${words}.`, { triesLeft });
  }

  await db.update(users).set({ pinTries: 0, pinLockedUntil: null }).where(eq(users.id, userId));
}

const locked = () =>
  new ApiError(429, 'pin_locked', 'Too many wrong tries. Try again in 15 minutes.');

export async function savePin(
  pool: Pool,
  config: Config,
  userId: string,
  { pin, currentPin }: { pin: string; currentPin?: string },
) {
  if (isWeakPin(pin)) {
    throw new ApiError(400, 'weak_pin', 'That PIN is too easy to guess. Choose another.');
  }
  if (currentPin !== undefined) await checkPin(pool, config, userId, currentPin);

  const pinHash = await hash(pin, options(config));
  const saved = await drizzle(pool)
    .update(users)
    .set({ pinHash })
    .where(and(eq(users.id, userId), currentPin === undefined ? isNull(users.pinHash) : undefined))
    .returning({ id: users.id });
  if (saved.length === 0) {
    throw new ApiError(409, 'pin_exists', 'You already have a PIN. Enter it to change it.');
  }
}
