import { and, asc, eq, lte } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

import { bankAccounts, withdrawals } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { causeOf } from '../../errors';
import type { PayoutAnswer, PayoutProvider } from '../../providers/types';
import type { Announce } from '../payments/live';
import { isOverdue, nextCheck } from './rules';
import { settleWithdrawal } from './withdrawals';

export type Payouts = {
  pool: Pool;
  provider: PayoutProvider;
  announce: Announce;
  log: FastifyBaseLogger;
};

const PATIENCE_MS = 15_000;

/** A provider that never answers must not hold up the withdrawals behind it. */
async function inTime<Answer>(answer: Promise<Answer>): Promise<Answer> {
  let timer: NodeJS.Timeout | undefined;
  const tooSlow = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The provider did not answer')), PATIENCE_MS);
  });
  return Promise.race([answer, tooSlow]).finally(() => clearTimeout(timer));
}

/** Pending is not a result, so nothing changes and the next check will ask again. */
async function settle({ pool, announce, log }: Payouts, reference: string, answer: PayoutAnswer) {
  const { status, reason } = answer;
  if (status === 'pending') return;
  const settled = await withTransaction(pool, (tx) =>
    settleWithdrawal(tx, reference, { status, reason }),
  );
  if (settled.kind === 'conflict') log.error({ reference, status }, 'A person must look at this');
  if (settled.kind === 'changed') {
    await announce(settled.shopId, { type: 'withdrawal.updated', withdrawalId: settled.id });
  }
}

type Payout = { reference: string; amountKobo: number; recipientRef: string };

/** Always with the same reference. The provider treats a repeat as a question, not a new payment. */
async function send(payouts: Payouts, payout: Payout) {
  await settle(payouts, payout.reference, await inTime(payouts.provider.sendPayout(payout)));
}

/**
 * Sends one new withdrawal. It is marked as processing, and that is saved, before the provider is
 * called. If we crash in between, the checks find it, learn the provider never heard of it, and
 * send it again.
 */
export async function sendWithdrawal(payouts: Payouts, id: string) {
  const { pool, announce, log } = payouts;
  const now = new Date();
  const [mine] = await drizzle(pool)
    .update(withdrawals)
    .set({ status: 'processing', sentAt: now, nextCheckAt: nextCheck(now, now) })
    .from(bankAccounts)
    .where(
      and(
        eq(withdrawals.id, id),
        eq(withdrawals.status, 'created'),
        eq(bankAccounts.id, withdrawals.bankAccountId),
      ),
    )
    .returning({
      shopId: withdrawals.shopId,
      reference: withdrawals.reference,
      amountKobo: withdrawals.amountKobo,
      recipientRef: bankAccounts.recipientRef,
    });
  // Another worker has it.
  if (!mine) return;
  const { shopId, ...payout } = mine;
  await announce(shopId, { type: 'withdrawal.updated', withdrawalId: id });
  try {
    await send(payouts, payout);
  } catch (error) {
    // Silence is not a no. It may have been paid, so leave it as it is and ask in a minute.
    log.warn({ err: causeOf(error), withdrawalId: id }, 'No clear answer yet, will check');
  }
}

/** Runs every minute. Sends anything a crash left behind, and asks about anything still silent. */
export async function checkWithdrawals(payouts: Payouts) {
  const { pool, log } = payouts;
  const db = drizzle(pool);

  const unsent = await db
    .select({ id: withdrawals.id })
    .from(withdrawals)
    .where(eq(withdrawals.status, 'created'))
    .orderBy(asc(withdrawals.createdAt))
    .limit(100);
  for (const { id } of unsent) await sendWithdrawal(payouts, id);

  const due = await db
    .select({ id: withdrawals.id })
    .from(withdrawals)
    .where(and(eq(withdrawals.status, 'processing'), lte(withdrawals.nextCheckAt, new Date())))
    .orderBy(asc(withdrawals.nextCheckAt))
    .limit(100);
  for (const { id } of due) {
    await checkOne(payouts, id).catch((error) =>
      log.warn({ err: causeOf(error), withdrawalId: id }, 'Still no clear answer'),
    );
  }
}

async function checkOne(payouts: Payouts, id: string) {
  const { pool, provider, log } = payouts;
  const now = new Date();
  // Take it by moving its next check, so two servers never ask about the same one together.
  const found = await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const [row] = await db
      .select()
      .from(withdrawals)
      .innerJoin(bankAccounts, eq(bankAccounts.id, withdrawals.bankAccountId))
      .where(
        and(
          eq(withdrawals.id, id),
          eq(withdrawals.status, 'processing'),
          lte(withdrawals.nextCheckAt, now),
        ),
      )
      .for('update', { of: withdrawals, skipLocked: true });
    if (!row) return undefined;
    const { withdrawals: withdrawal, bank_accounts: account } = row;
    const sentAt = withdrawal.sentAt ?? withdrawal.createdAt;
    const overdue = isOverdue(sentAt, now);
    await db
      .update(withdrawals)
      .set({
        nextCheckAt: nextCheck(sentAt, now),
        // Cleared if this check, or a later one, brings an answer.
        ...(overdue && { reviewNote: 'no_answer' as const }),
      })
      .where(eq(withdrawals.id, id));
    return { ...withdrawal, recipientRef: account.recipientRef, overdue };
  });
  if (!found) return;

  const { reference, amountKobo, recipientRef, overdue } = found;
  if (overdue) log.error({ withdrawalId: id }, 'No answer for a day. A person must look at this');
  const answer = await inTime(provider.checkPayout(reference));
  if (answer.status !== 'not_found') return settle(payouts, reference, answer);
  // It never reached them, so sending it is safe. After a day, a person decides.
  if (!overdue) await send(payouts, { reference, amountKobo, recipientRef });
}
