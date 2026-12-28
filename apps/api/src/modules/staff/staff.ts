import type { Invite, newInviteSchema, StaffList } from '@chakam/shared';
import { and, asc, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import type { z } from 'zod';

import type { Config } from '../../config';
import { auditLog, memberships, sessions, shops, staffInvites, users } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { ApiError } from '../../errors';

type Owner = { userId: string; shopId: string };

const notAnswered = and(isNull(staffInvites.acceptedAt), isNull(staffInvites.cancelledAt));
const isOpen = and(notAnswered, gt(staffInvites.expiresAt, sql`now()`));
const gone = () => new ApiError(404, 'not_found', 'They are no longer on this list.');

const toInvite = (row: typeof staffInvites.$inferSelect): Invite => ({
  id: row.id,
  name: row.name,
  phone: row.phone,
  expiresAt: row.expiresAt.toISOString(),
});

export async function listStaff(
  pool: Pool,
  shopId: string,
  connected: ReadonlySet<string>,
): Promise<StaffList> {
  const db = drizzle(pool);
  const people = await db
    .select({
      id: memberships.id,
      userId: users.id,
      name: users.name,
      phone: users.phone,
      lastSeenAt: users.lastSeenAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(memberships.shopId, shopId),
        eq(memberships.role, 'staff'),
        eq(memberships.status, 'active'),
      ),
    )
    .orderBy(asc(memberships.createdAt));
  const invites = await db
    .select()
    .from(staffInvites)
    .where(and(eq(staffInvites.shopId, shopId), isOpen))
    .orderBy(desc(staffInvites.createdAt));
  return {
    staff: people.map(({ userId, lastSeenAt, ...person }) => ({
      ...person,
      activeNow: connected.has(userId),
      lastSeenAt: lastSeenAt?.toISOString() ?? null,
    })),
    invites: invites.map(toInvite),
  };
}

/** Inviting the same number again replaces the first invite, so the 48 hours start again. */
export async function inviteStaff(
  pool: Pool,
  { userId, shopId }: Owner,
  { name, phone }: z.output<typeof newInviteSchema>,
): Promise<Invite> {
  return withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    // One change to the shop's people at a time, so two taps cannot leave two invites.
    await db.select({ id: shops.id }).from(shops).where(eq(shops.id, shopId)).for('update');

    const [already] = await db
      .select({ role: memberships.role })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.shopId, shopId),
          eq(memberships.status, 'active'),
          eq(users.phone, phone),
        ),
      );
    if (already) {
      throw new ApiError(
        409,
        'already_in_shop',
        already.role === 'owner'
          ? 'That is your own number.'
          : 'This person is already on your staff.',
      );
    }

    await db
      .update(staffInvites)
      .set({ cancelledAt: sql`now()` })
      .where(and(eq(staffInvites.shopId, shopId), eq(staffInvites.phone, phone), notAnswered));
    const [invite] = await db
      .insert(staffInvites)
      .values({
        shopId,
        name,
        phone,
        invitedBy: userId,
        expiresAt: sql`now() + interval '48 hours'`,
      })
      .returning();
    if (!invite) throw new Error('The invite was not saved');
    await db.insert(auditLog).values({ shopId, userId, action: 'staff_invited', about: name });
    return toInvite(invite);
  });
}

export async function cancelInvite(pool: Pool, { userId, shopId }: Owner, id: string) {
  await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const [invite] = await db
      .update(staffInvites)
      .set({ cancelledAt: sql`now()` })
      .where(and(eq(staffInvites.id, id), eq(staffInvites.shopId, shopId), notAnswered))
      .returning({ name: staffInvites.name });
    // They may have joined a moment ago, and then the owner must remove them instead.
    if (!invite) throw gone();
    await db
      .insert(auditLog)
      .values({ shopId, userId, action: 'invite_cancelled', about: invite.name });
  });
}

/**
 * Called each time someone signs in. An open invite for their number makes them staff. We know the
 * number is theirs, because they have just entered the code we sent to it. Gives the shop they
 * joined.
 */
export async function acceptInvite(
  pool: Pool,
  { userId, phone }: { userId: string; phone: string },
): Promise<string | undefined> {
  return withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    // Setting up a shop locks this row too, so nobody can end up in two shops.
    await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');
    if (await isInAShop(db, userId)) return undefined;

    const [invite] = await db
      .select()
      .from(staffInvites)
      .where(and(eq(staffInvites.phone, phone), isOpen))
      .orderBy(desc(staffInvites.createdAt))
      .limit(1)
      .for('update');
    if (!invite) return undefined;
    const { shopId, name } = invite;

    await db
      .update(staffInvites)
      .set({ acceptedAt: sql`now()` })
      .where(eq(staffInvites.id, invite.id));
    // They may have worked here before.
    await db
      .insert(memberships)
      .values({ userId, shopId, role: 'staff' })
      .onConflictDoUpdate({
        target: [memberships.userId, memberships.shopId],
        set: { role: 'staff', status: 'active' },
      });
    await db.update(users).set({ name }).where(eq(users.id, userId));
    await db.insert(auditLog).values({ shopId, userId, action: 'staff_joined' });
    return shopId;
  });
}

export async function isInAShop(db: NodePgDatabase, userId: string) {
  const [member] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.status, 'active')));
  return member !== undefined;
}

/**
 * Ends their membership and every sign-in they have, together. Every request checks both, so the
 * next one is refused even though their token has minutes left. Gives the person's id, so their
 * live connection can be closed too.
 */
export async function removeStaff(
  pool: Pool,
  config: Config,
  { userId, shopId }: Owner,
  id: string,
) {
  if (config.DEMO_MODE) {
    throw new ApiError(
      403,
      'demo',
      'Everyone shares this demo, so its staff login has to stay. In a real shop, they would be signed out at once.',
    );
  }
  return withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const [removed] = await db
      .update(memberships)
      .set({ status: 'removed' })
      .where(
        and(
          eq(memberships.id, id),
          eq(memberships.shopId, shopId),
          eq(memberships.role, 'staff'),
          eq(memberships.status, 'active'),
        ),
      )
      .returning({ userId: memberships.userId });
    if (!removed) throw gone();
    await db
      .update(sessions)
      .set({ endedAt: sql`now()` })
      .where(and(eq(sessions.userId, removed.userId), isNull(sessions.endedAt)));
    const [person] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, removed.userId));
    await db
      .insert(auditLog)
      .values({ shopId, userId, action: 'staff_removed', about: person?.name });
    return removed.userId;
  });
}
