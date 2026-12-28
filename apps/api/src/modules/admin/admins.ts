import { createHash, randomBytes } from 'node:crypto';

import { hash, verify } from '@node-rs/argon2';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyRequest } from 'fastify';
import type { Pool } from 'pg';

import type { Config } from '../../config';
import { admins, adminSessions, auditLog } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { ApiError } from '../../errors';

/**
 * Admins are not users. They have their own table, password and session, so no phone sign-in can
 * ever become an admin, and an admin session opens nothing in the app.
 */
export const COOKIE = 'chakam_admin';
export const SESSION_HOURS = 8;

const options = (config: Config) => ({ secret: new TextEncoder().encode(config.PIN_PEPPER) });
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Makes the password itself, so it is never a weak one. Running it again replaces the old one. */
export async function saveAdmin(pool: Pool, config: Config, username: string): Promise<string> {
  const password = randomBytes(18).toString('base64url');
  const passwordHash = await hash(password, options(config));
  await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const [admin] = await db
      .insert(admins)
      .values({ username, passwordHash })
      .onConflictDoUpdate({ target: admins.username, set: { passwordHash } })
      .returning({ id: admins.id });
    if (!admin) throw new Error('The admin was not saved');
    await db
      .update(adminSessions)
      .set({ endedAt: sql`now()` })
      .where(and(eq(adminSessions.adminId, admin.id), isNull(adminSessions.endedAt)));
  });
  return password;
}

let dummy: Promise<string> | undefined;

/** Gives a token for the cookie. */
export async function signInAdmin(
  pool: Pool,
  config: Config,
  { username, password }: { username: string; password: string },
): Promise<string> {
  const db = drizzle(pool);
  const [admin] = await db.select().from(admins).where(eq(admins.username, username));
  // Do the slow check even for a name we do not have, so the time it takes gives nothing away.
  dummy ??= hash('nobody', options(config));
  const right = await verify(admin?.passwordHash ?? (await dummy), password, options(config));
  if (!admin || !right) {
    throw new ApiError(401, 'wrong_password', 'That name or password is wrong.');
  }
  const token = randomBytes(32).toString('base64url');
  await db.insert(adminSessions).values({
    adminId: admin.id,
    tokenHash: hashToken(token),
    expiresAt: sql`now() + make_interval(hours => ${SESSION_HOURS}::int)`,
  });
  await db.insert(auditLog).values({ adminId: admin.id, action: 'admin_signed_in' });
  return token;
}

const readCookie = (request: FastifyRequest) =>
  new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`).exec(request.headers.cookie ?? '')?.[1];

export async function requireAdmin(pool: Pool, request: FastifyRequest) {
  const token = readCookie(request);
  const [admin] = token
    ? await drizzle(pool)
        .select({ id: admins.id, username: admins.username })
        .from(adminSessions)
        .innerJoin(admins, eq(admins.id, adminSessions.adminId))
        .where(
          and(
            eq(adminSessions.tokenHash, hashToken(token)),
            isNull(adminSessions.endedAt),
            gt(adminSessions.expiresAt, sql`now()`),
          ),
        )
    : [];
  if (!admin) throw new ApiError(401, 'signed_out', 'Sign in as an admin to continue.');
  return admin;
}

export async function signOutAdmin(pool: Pool, request: FastifyRequest) {
  const token = readCookie(request);
  if (!token) return;
  await drizzle(pool)
    .update(adminSessions)
    .set({ endedAt: sql`now()` })
    .where(eq(adminSessions.tokenHash, hashToken(token)));
}
