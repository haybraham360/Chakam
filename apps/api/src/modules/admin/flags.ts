import type { Flag, FlagReason, FlagResult } from '@chakam/shared';
import { and, asc, count, desc, eq, gte, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

import {
  admins,
  auditLog,
  bankAccounts,
  flags,
  payments,
  shops,
  withdrawals,
} from '../../db/schema';
import { withTransaction, type Tx } from '../../db/transaction';
import { ApiError, causeOf } from '../../errors';
import { crowdAround, isLarge, isSoonAfter, lastChange, usualAmount, WINDOW } from './fraudRules';

const AT_ONCE = 500;
const HISTORY = 100;
const SHOWN = 200;
/** Any number, as long as nothing else locks on it. */
const LOCK = 731_104;

type Payment = typeof payments.$inferSelect;
type Withdrawal = typeof withdrawals.$inferSelect;

/**
 * Runs every minute, apart from the code that moves money, so a slow or broken check can never hold
 * up a payment. Each payment and withdrawal is looked at once.
 */
export async function checkForFraud(pool: Pool, log: FastifyBaseLogger) {
  for (const [table, check] of [
    [payments, checkPayment],
    [withdrawals, checkWithdrawal],
  ] as const) {
    const unchecked = await drizzle(pool)
      .select({ id: table.id })
      .from(table)
      .where(isNull(table.checkedAt))
      .orderBy(asc(table.createdAt))
      .limit(AT_ONCE);
    for (const { id } of unchecked) {
      try {
        await oneAtATime(pool, (tx) => check(tx, id));
      } catch (error) {
        log.error({ err: causeOf(error), id }, 'Could not check for fraud yet');
      }
    }
  }
}

/** Across every server, so two of them cannot flag the same crowd of payments twice. */
export const oneAtATime = (pool: Pool, work: (tx: Tx) => Promise<void>) =>
  withTransaction(pool, async (tx) => {
    await tx.query('select pg_advisory_xact_lock($1)', [LOCK]);
    await work(tx);
  });

export async function checkPayment(tx: Tx, id: string) {
  const db = drizzle(tx);
  // Marked first, so the row is ours. If anything below fails, the mark is undone with it.
  const [payment] = await db
    .update(payments)
    .set({ checkedAt: sql`now()` })
    .where(and(eq(payments.id, id), isNull(payments.checkedAt)))
    .returning();
  if (!payment) return;
  await checkSize(db, payment);
  await checkSender(db, payment);
}

async function checkSize(db: NodePgDatabase, payment: Payment) {
  const { id: paymentId, shopId, amountKobo, senderName, paidAt } = payment;
  const earlier = await db
    .select({ kobo: payments.amountKobo })
    .from(payments)
    .where(and(eq(payments.shopId, shopId), lt(payments.paidAt, paidAt)))
    .orderBy(desc(payments.paidAt))
    .limit(HISTORY);
  const usualKobo = usualAmount(earlier.map(({ kobo }) => kobo));
  if (usualKobo === undefined || !isLarge(amountKobo, usualKobo)) return;
  await raise(db, {
    shopId,
    paymentId,
    reason: {
      kind: 'large_payment',
      amountKobo,
      usualKobo,
      senderName,
      paidAt: paidAt.toISOString(),
    },
  });
}

/** The bank only gives us a name, so this looks inside one shop. Many people share a name. */
async function checkSender(db: NodePgDatabase, payment: Payment) {
  const { id: paymentId, shopId, senderName, senderBank } = payment;
  const at = payment.paidAt.getTime();
  const fromSender = (start: number, end: number) =>
    and(
      eq(payments.shopId, shopId),
      eq(payments.senderName, senderName),
      eq(payments.senderBank, senderBank),
      gte(payments.paidAt, new Date(start)),
      lte(payments.paidAt, new Date(end)),
    );
  const near = await db
    .select({ paidAt: payments.paidAt })
    .from(payments)
    .where(fromSender(at - WINDOW, at + WINDOW))
    .orderBy(asc(payments.paidAt));
  const crowd = crowdAround(
    near.map(({ paidAt }) => paidAt.getTime()),
    at,
  );
  if (!crowd) return;

  // While a person has not looked yet, more of the same joins the first flag instead of filling
  // the page with one flag for each payment.
  const waiting = await db
    .select({ id: flags.id, reason: flags.reason })
    .from(flags)
    .where(
      and(eq(flags.shopId, shopId), eq(flags.kind, 'many_payments'), isNull(flags.reviewedAt)),
    );
  let { from, to } = crowd;
  let same: string | undefined;
  for (const { id, reason } of waiting) {
    if (reason.kind !== 'many_payments') continue;
    if (reason.senderName !== senderName || reason.senderBank !== senderBank) continue;
    const [first, last] = [Date.parse(reason.from), Date.parse(reason.to)];
    if (to < first || from > last) continue;
    same = id;
    from = Math.min(from, first);
    to = Math.max(to, last);
  }
  const [total] = await db
    .select({
      count: count(),
      kobo: sql`coalesce(sum(${payments.amountKobo}), 0)`.mapWith(Number),
    })
    .from(payments)
    .where(fromSender(from, to));
  const reason: FlagReason = {
    kind: 'many_payments',
    senderName,
    senderBank,
    count: total?.count ?? 0,
    totalKobo: total?.kobo ?? 0,
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
  };
  if (same) await db.update(flags).set({ reason }).where(eq(flags.id, same));
  else await raise(db, { shopId, paymentId, reason });
}

async function checkWithdrawal(tx: Tx, id: string) {
  const db = drizzle(tx);
  const [withdrawal]: Withdrawal[] = await db
    .update(withdrawals)
    .set({ checkedAt: sql`now()` })
    .where(and(eq(withdrawals.id, id), isNull(withdrawals.checkedAt)))
    .returning();
  if (!withdrawal) return;
  const { shopId, amountKobo, bankAccountId, createdAt } = withdrawal;

  // Only the account it went to and older ones. The owner may have changed it again since.
  const all = await db
    .select()
    .from(bankAccounts)
    .where(eq(bankAccounts.shopId, shopId))
    .orderBy(desc(bankAccounts.createdAt), desc(bankAccounts.id));
  const change = lastChange(all.slice(all.findIndex((account) => account.id === bankAccountId)));
  if (!change || !isSoonAfter(createdAt, change.now.readyAt)) return;
  const name = ({ bankName, last4 }: typeof change.now) => `${bankName}, ending ${last4}`;
  await raise(db, {
    shopId,
    withdrawalId: id,
    reason: {
      kind: 'new_bank_account',
      amountKobo,
      account: name(change.now),
      before: name(change.before),
      changedAt: change.now.createdAt.toISOString(),
      withdrawnAt: createdAt.toISOString(),
    },
  });
}

type NewFlag = { shopId: string; paymentId?: string; withdrawalId?: string; reason: FlagReason };

const raise = (db: NodePgDatabase, flag: NewFlag) =>
  db
    .insert(flags)
    .values({ ...flag, kind: flag.reason.kind })
    .onConflictDoNothing();

// ---- For the admin page

export async function listFlags(pool: Pool, show: 'waiting' | 'reviewed') {
  const db = drizzle(pool);
  const waiting = show === 'waiting';
  const rows = await db
    .select({ flag: flags, shop: shops.name, by: admins.username })
    .from(flags)
    .innerJoin(shops, eq(shops.id, flags.shopId))
    .leftJoin(admins, eq(admins.id, flags.reviewedBy))
    .where(waiting ? isNull(flags.reviewedAt) : isNotNull(flags.reviewedAt))
    // The oldest has waited longest, so it comes first. The latest review comes first.
    .orderBy(waiting ? asc(flags.createdAt) : desc(flags.reviewedAt))
    .limit(SHOWN);
  const [total] = await db.select({ count: count() }).from(flags).where(isNull(flags.reviewedAt));
  return {
    waiting: total?.count ?? 0,
    flags: rows.map(({ flag, shop, by }): Flag => ({
      id: flag.id,
      shop,
      reason: flag.reason,
      createdAt: flag.createdAt.toISOString(),
      review:
        flag.reviewedAt && flag.result
          ? {
              result: flag.result,
              note: flag.note,
              by: by ?? 'an admin',
              at: flag.reviewedAt.toISOString(),
            }
          : null,
    })),
  };
}

/** Writes down what a person decided. It does nothing to the shop or its money. */
export async function reviewFlag(
  pool: Pool,
  id: string,
  adminId: string,
  { result, note }: { result: FlagResult; note: string },
) {
  await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const [flag] = await db
      .update(flags)
      .set({ reviewedAt: sql`now()`, reviewedBy: adminId, result, note: note || null })
      .where(and(eq(flags.id, id), isNull(flags.reviewedAt)))
      .returning({ kind: flags.kind });
    if (!flag) {
      const [found] = await db.select({ id: flags.id }).from(flags).where(eq(flags.id, id));
      if (!found) throw new ApiError(404, 'not_found', 'We can’t find that flag.');
      throw new ApiError(409, 'already_reviewed', 'Someone else has already looked at this one.');
    }
    // Without the shop, because owners can read what happened in theirs. Someone who is being
    // looked into must not be told.
    await db
      .insert(auditLog)
      .values({ adminId, action: 'flag_reviewed', about: `${flag.kind} ${id}: ${result}` });
  });
}
