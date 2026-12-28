import { createHash, randomBytes, randomUUID } from 'node:crypto';

import type { Tokens } from '@chakam/shared';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { FastifyRequest } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';
import type { Pool } from 'pg';

import type { Config } from '../../config';
import { sessions } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { ApiError } from '../../errors';

type Session = { chainId: string; userId: string; device: string | null };

const signedOut = () => new ApiError(401, 'signed_out', 'Sign in again to continue.');
const secret = (config: Config) => new TextEncoder().encode(config.JWT_SECRET);

/** The token is 256 random bits, so unlike a PIN it cannot be guessed and a plain hash is enough. */
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

async function issueTokens(db: NodePgDatabase, config: Config, session: Session): Promise<Tokens> {
  const refreshToken = randomBytes(32).toString('base64url');
  await db.insert(sessions).values({
    ...session,
    tokenHash: hashToken(refreshToken),
    expiresAt: sql`now() + interval '30 days'`,
  });
  const accessToken = await new SignJWT({ chain: session.chainId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(session.userId)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(secret(config));
  return { accessToken, refreshToken };
}

export function startSession(
  db: NodePgDatabase,
  config: Config,
  userId: string,
  device: string | null,
) {
  return issueTokens(db, config, { chainId: randomUUID(), userId, device });
}

function endChain(db: NodePgDatabase, chainId: string) {
  return db
    .update(sessions)
    .set({ endedAt: sql`now()` })
    .where(and(eq(sessions.chainId, chainId), isNull(sessions.endedAt)));
}

/**
 * Rotation: every refresh token works once and is swapped for a new one. If a thief copies a token,
 * sooner or later both the thief and the owner use the same one. We cannot tell which is which, so
 * the whole chain ends and the owner signs in again.
 */
export async function refreshSession(pool: Pool, config: Config, token: string): Promise<Tokens> {
  const tokens = await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const [current] = await db
      .update(sessions)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(sessions.tokenHash, hashToken(token)),
          isNull(sessions.usedAt),
          isNull(sessions.endedAt),
          gt(sessions.expiresAt, sql`now()`),
        ),
      )
      .returning({
        chainId: sessions.chainId,
        userId: sessions.userId,
        device: sessions.device,
      });
    if (current) return issueTokens(db, config, current);

    const [old] = await db
      .select({ chainId: sessions.chainId, usedAt: sessions.usedAt })
      .from(sessions)
      .where(eq(sessions.tokenHash, hashToken(token)));
    if (old?.usedAt) await endChain(db, old.chainId);
    return undefined;
  });
  // Thrown out here, because an error inside would undo the ending of the chain.
  if (!tokens) throw signedOut();
  return tokens;
}

export async function endSession(pool: Pool, token: string) {
  const db = drizzle(pool);
  const [session] = await db
    .select({ chainId: sessions.chainId })
    .from(sessions)
    .where(eq(sessions.tokenHash, hashToken(token)));
  if (session) await endChain(db, session.chainId);
}

/** Checks the signature and the time limit. Gives the sign-in it belongs to, which may have ended. */
export async function readToken(config: Config, token: string): Promise<string | undefined> {
  return jwtVerify<{ chain: string }>(token, secret(config), { algorithms: ['HS256'] }).then(
    ({ payload }) => payload.chain,
    () => undefined,
  );
}

const bearer = (request: FastifyRequest) =>
  /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];

/** Railway puts it in X-Real-IP, and replaces anything the caller wrote there. */
export function callerAddress(config: Config, request: FastifyRequest) {
  const real = config.ON_RAILWAY && request.headers['x-real-ip'];
  return typeof real === 'string' ? real : request.ip;
}

/**
 * A limit for each signed-in phone. By address would be unfair, because mobile networks put many
 * people behind one, and by token would be useless, because a new one is free every few minutes.
 */
export const perPhone = (config: Config, max: number, timeWindow: string) => ({
  config: {
    rateLimit: {
      max,
      timeWindow,
      keyGenerator: async (request: FastifyRequest) => {
        const token = bearer(request);
        return (token && (await readToken(config, token))) ?? callerAddress(config, request);
      },
    },
  },
});

/**
 * Who is asking? The signature alone is not enough: it stays valid for 15 minutes, and someone who
 * signs out or is removed must be stopped at once. So we also check that the session is still open.
 */
export async function requireUser(pool: Pool, config: Config, request: FastifyRequest) {
  const token = bearer(request);
  if (!token) throw signedOut();
  const chainId = await readToken(config, token);
  if (!chainId) throw signedOut();

  const [open] = await drizzle(pool)
    .select({ userId: sessions.userId })
    .from(sessions)
    .where(and(eq(sessions.chainId, chainId), isNull(sessions.endedAt)))
    .limit(1);
  if (!open) throw signedOut();
  return { userId: open.userId };
}
