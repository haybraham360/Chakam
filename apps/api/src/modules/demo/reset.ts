import { DEMO_OWNER, DEMO_PIN, DEMO_STAFF } from '@chakam/shared';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

import type { Config } from '../../config';
import { bankAccounts, memberships, sessions, shops, staffInvites, users } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import type { Simulator } from '../../providers/simulator';
import { savePin } from '../auth/pin';
import { createShop, currentShop } from '../shops/shops';
import { saveBankAccount } from '../withdrawals/bankAccounts';
import { customerPays } from './routes';

type Options = {
  pool: Pool;
  config: Config;
  simulator: Simulator;
  /** Hangs up on phones that were signed in to yesterday's shop. */
  disconnect: (userId: string) => void;
  log: FastifyBaseLogger;
};

const phones = [DEMO_OWNER.phone, DEMO_STAFF.phone];

/** So Home is not empty when a visitor arrives. */
const customers = [
  { senderName: 'Ngozi Eze', senderBank: 'GTBank', amountKobo: 1_250_000 },
  { senderName: 'Musa Ibrahim', senderBank: 'Kuda', amountKobo: 380_000 },
  { senderName: 'Kemi Adeyemi', senderBank: 'OPay', amountKobo: 720_000 },
];

/** When the server starts. Leaves a demo that works alone. */
export async function ensureDemo(options: Options) {
  const working = await drizzle(options.pool)
    .select({ role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(shops, eq(shops.id, memberships.shopId))
    .where(
      and(
        inArray(users.phone, phones),
        eq(memberships.status, 'active'),
        eq(shops.status, 'active'),
      ),
    );
  if (working.length < phones.length) await resetDemo(options);
}

/**
 * Starts the demo again without deleting anything, because the books must never be rewritten, not
 * even here. The two numbers move to new people with a new shop. Yesterday's stay as they were, and
 * nobody can sign in to them.
 */
export async function resetDemo(options: Options) {
  const { pool, config, simulator, disconnect, log } = options;
  const { ownerId, staffId, before } = await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const old = await db
      .update(users)
      .set({ phone: sql`'retired-' || ${users.id}` })
      .where(inArray(users.phone, phones))
      .returning({ id: users.id });
    const ids = old.map(({ id }) => id);
    if (ids.length > 0) {
      await db
        .update(sessions)
        .set({ endedAt: sql`now()` })
        .where(and(inArray(sessions.userId, ids), isNull(sessions.endedAt)));
      await db.update(shops).set({ eveningPayout: false }).where(inArray(shops.ownerId, ids));
    }
    // An old invite would pull the new staff login into yesterday's shop.
    await db
      .update(staffInvites)
      .set({ cancelledAt: sql`now()` })
      .where(
        and(
          inArray(staffInvites.phone, phones),
          isNull(staffInvites.acceptedAt),
          isNull(staffInvites.cancelledAt),
        ),
      );
    const added = await db
      .insert(users)
      .values([DEMO_OWNER, DEMO_STAFF])
      .returning({ id: users.id, phone: users.phone });
    const idOf = (phone: string) => added.find((user) => user.phone === phone)!.id;
    return { ownerId: idOf(DEMO_OWNER.phone), staffId: idOf(DEMO_STAFF.phone), before: ids };
  });
  before.forEach(disconnect);

  await savePin(pool, config, ownerId, { pin: DEMO_PIN });
  await savePin(pool, config, staffId, { pin: DEMO_PIN });
  const shop = await createShop(pool, simulator, log, ownerId, {
    shopName: 'Mama Chidi Provisions',
    ownerName: DEMO_OWNER.name,
    bvn: '22200000001',
  });
  const db = drizzle(pool);
  await db.insert(memberships).values({ userId: staffId, shopId: shop.id, role: 'staff' });
  const bank = await saveBankAccount(
    pool,
    config,
    simulator,
    { userId: ownerId, shopId: shop.id },
    { bankCode: '058', accountNumber: '0000004321' },
  );
  // It was added long before the visitor came, so they need not wait.
  await db
    .update(bankAccounts)
    .set({ readyAt: sql`now()` })
    .where(eq(bankAccounts.id, bank.id));

  const account = (await currentShop(pool, ownerId))?.account;
  if (!account) throw new Error('The demo shop has no account number');
  for (const customer of customers) {
    await customerPays(simulator, { accountNumber: account.number, ...customer });
  }
  log.info('The demo has started again');
}
