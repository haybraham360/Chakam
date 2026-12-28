import {
  codeSchema,
  DEMO_PIN,
  phoneSchema,
  pinSchema,
  type CodeSent,
  type SignIn,
} from '@chakam/shared';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

import { isDevelopment, type Config } from '../../config';
import { users } from '../../db/schema';
import { ApiError, parse } from '../../errors';
import { acceptInvite } from '../staff/staff';
import { requestCode, useCode, type SendCode } from './codes';
import { checkPin, savePin } from './pin';
import { endSession, perPhone, refreshSession, requireUser, startSession } from './sessions';

const codeBody = z.object({ phone: phoneSchema });
const verifyBody = z.object({
  phone: phoneSchema,
  code: codeSchema,
  device: z.string().max(100).optional(),
});
const refreshBody = z.object({ refreshToken: z.string().max(200) });
const pinBody = z.object({ pin: pinSchema, currentPin: pinSchema.optional() });
const pinCheckBody = z.object({ pin: pinSchema });

/**
 * Limits for one IP address. Generous, because mobile networks put many people behind one address.
 * The tight limits are per phone number and per person, in codes.ts and pin.ts.
 */
const perHour = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 hour' } } });

type Options = {
  pool: Pool;
  config: Config;
  sendCode: SendCode;
  /** Someone joined a shop by signing in. */
  onStaffJoined: (shopId: string) => Promise<unknown>;
};

export function authRoutes(
  app: FastifyInstance,
  { pool, config, sendCode, onStaffJoined }: Options,
) {
  app.post('/auth/code', perHour(30), async (request, reply): Promise<CodeSent> => {
    const { phone } = parse(codeBody, request.body);
    const code = await requestCode(pool, config, sendCode, phone);
    // The same reply for everyone, so nobody can find out which numbers have an account.
    reply.code(202);
    // No text is sent in development, so the app gets the code and fills it in.
    return isDevelopment(config) ? { sent: true, code } : { sent: true };
  });

  app.post('/auth/verify', perHour(100), async (request): Promise<SignIn> => {
    const { phone, code, device } = parse(verifyBody, request.body);
    await useCode(pool, config, phone, code);

    const db = drizzle(pool);
    await db.insert(users).values({ phone }).onConflictDoNothing();
    const [user] = await db
      .select({ id: users.id, hasPin: sql<boolean>`${users.pinHash} is not null` })
      .from(users)
      .where(eq(users.phone, phone));
    if (!user) throw new Error('The user disappeared during sign-in');

    const joined = await acceptInvite(pool, { userId: user.id, phone });
    if (joined) {
      onStaffJoined(joined).catch((error) =>
        request.log.error({ err: error }, 'Could not tell the owner'),
      );
    }

    const tokens = await startSession(db, config, user.id, device ?? null);
    return { ...tokens, user: { phone, hasPin: user.hasPin } };
  });

  app.post('/auth/refresh', perHour(600), async (request) => {
    const { refreshToken } = parse(refreshBody, request.body);
    return refreshSession(pool, config, refreshToken);
  });

  // Takes the refresh token, so signing out works even after the access token has run out.
  app.post('/auth/logout', perHour(600), async (request, reply) => {
    const { refreshToken } = parse(refreshBody, request.body);
    await endSession(pool, refreshToken);
    return reply.code(204).send();
  });

  app.put('/me/pin', perPhone(config, 30, '1 hour'), async (request, reply) => {
    const { userId } = await requireUser(pool, config, request);
    // Visitors share these logins, so one of them must not lock out the rest.
    if (config.DEMO_MODE) {
      throw new ApiError(403, 'demo', `Everyone shares this demo, so its PIN stays ${DEMO_PIN}.`);
    }
    await savePin(pool, config, userId, parse(pinBody, request.body));
    return reply.code(204).send();
  });

  app.post('/me/pin/check', perPhone(config, 100, '1 hour'), async (request, reply) => {
    const { userId } = await requireUser(pool, config, request);
    await checkPin(pool, config, userId, parse(pinCheckBody, request.body).pin);
    return reply.code(204).send();
  });
}
