import type { createShopSchema, Shop } from '@chakam/shared';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import type { z } from 'zod';

import { auditLog, memberships, shops, users, virtualAccounts } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { ApiError, causeOf } from '../../errors';
import { createShopAccount } from '../../ledger/accounts';
import type { AccountProvider } from '../../providers/types';
import { checkIdentity } from './identity';

export async function currentShop(pool: Pool, userId: string): Promise<Shop | null> {
  const [row] = await drizzle(pool)
    .select({
      id: shops.id,
      name: shops.name,
      role: memberships.role,
      status: shops.status,
      userName: users.name,
      number: virtualAccounts.accountNumber,
      bank: virtualAccounts.bankName,
    })
    .from(memberships)
    .innerJoin(shops, eq(shops.id, memberships.shopId))
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(virtualAccounts, eq(virtualAccounts.shopId, shops.id))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, 'active')))
    .limit(1);
  if (!row) return null;
  const { number, bank, ...shop } = row;
  return { ...shop, account: number && bank ? { number, bank } : null };
}

export async function createShop(
  pool: Pool,
  provider: AccountProvider,
  log: FastifyBaseLogger,
  userId: string,
  { shopName, ownerName, bvn }: z.output<typeof createShopSchema>,
): Promise<Shop> {
  const identity = await checkIdentity(bvn);

  const shopId = await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    // Joining as staff locks this row too, so nobody can end up in two shops. The weaker lock lets
    // other rows point at this person meanwhile. A full one deadlocks with openAccount below.
    await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');
    const [staff] = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, userId),
          eq(memberships.role, 'staff'),
          eq(memberships.status, 'active'),
        ),
      );
    if (staff) {
      throw new ApiError(
        409,
        'already_staff',
        'You are on another shop’s staff. Ask its owner to remove you first.',
      );
    }
    const [shop] = await db
      .insert(shops)
      .values({
        name: shopName,
        ownerId: userId,
        kycStatus: identity.status,
        bvnLast4: identity.bvnLast4,
      })
      .onConflictDoNothing({ target: shops.ownerId })
      .returning({ id: shops.id });
    // A double tap, or a retry after a lost reply. They already have this shop.
    if (!shop) return undefined;

    await db.update(users).set({ name: ownerName }).where(eq(users.id, userId));
    await db.insert(memberships).values({ userId, shopId: shop.id, role: 'owner' });
    await createShopAccount(tx, shop.id);
    await db.insert(auditLog).values({ shopId: shop.id, userId, action: 'shop_created' });
    return shop.id;
  });

  if (shopId) {
    // Outside the transaction, so a slow provider never holds database locks. If this fails, the
    // shop is safely saved as pending, and finishPendingShops tries again.
    await openAccount(pool, provider, { shopId, shopName, ownerName }, userId).catch((error) =>
      log.warn({ err: causeOf(error), shopId }, 'No account number yet. The job will try again'),
    );
  }

  const shop = await currentShop(pool, userId);
  if (!shop) throw new Error('The shop disappeared during setup');
  return shop;
}

/** Safe to run twice, or twice at once: the second finds the account already there. */
async function openAccount(
  pool: Pool,
  provider: AccountProvider,
  input: { shopId: string; shopName: string; ownerName: string },
  userId: string | null,
) {
  const { shopId } = input;
  const account = await provider.createAccount(input);
  await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const opened = await db
      .update(shops)
      .set({ status: 'active' })
      .where(and(eq(shops.id, shopId), eq(shops.status, 'pending')))
      .returning({ id: shops.id });
    if (opened.length === 0) return;
    await db.insert(virtualAccounts).values({ shopId, ...account });
    await db.insert(auditLog).values({ shopId, userId, action: 'account_opened' });
  });
}

/** Runs every minute. Finishes shops whose provider failed, or whose server stopped, halfway. */
export async function finishPendingShops(
  pool: Pool,
  provider: AccountProvider,
  log: FastifyBaseLogger,
) {
  const pending = await drizzle(pool)
    .select({ shopId: shops.id, shopName: shops.name, ownerName: users.name })
    .from(shops)
    .innerJoin(users, eq(users.id, shops.ownerId))
    .where(eq(shops.status, 'pending'));

  for (const { ownerName, ...shop } of pending) {
    try {
      await openAccount(pool, provider, { ...shop, ownerName: ownerName ?? '' }, null);
    } catch (error) {
      log.warn(
        { err: causeOf(error), shopId: shop.shopId },
        'Still no account number for this shop',
      );
    }
  }
}
