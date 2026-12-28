import { randomUUID } from 'node:crypto';

import {
  formatNaira,
  LARGEST_DAILY_WITHDRAWAL,
  mostToWithdraw,
  SMALLEST_WITHDRAWAL,
  type Withdrawal,
  type WithdrawalSetup,
} from '@chakam/shared';
import { and, desc, eq, gte, notInArray, sql, type SQL } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import type { Config } from '../../config';
import { once } from '../../db/idempotency';
import { auditLog, bankAccounts, shops, withdrawals } from '../../db/schema';
import { withTransaction, type Tx } from '../../db/transaction';
import { ApiError } from '../../errors';
import { getAccounts, getShopBalance } from '../../ledger/accounts';
import {
  withdrawalArrived,
  withdrawalFailed,
  withdrawalReversed,
  withdrawalSent,
} from '../../ledger/movements';
import { postTransaction } from '../../ledger/postTransaction';
import { currentBankAccount, toBankAccount } from './bankAccounts';
import { stepsTo, type PayoutResult } from './rules';

type Owner = { userId: string; shopId: string };

// ---- Reading

const iso = (time: Date | null) => time?.toISOString() ?? null;

async function select(db: NodePgDatabase, where: SQL | undefined): Promise<Withdrawal[]> {
  const rows = await db
    .select()
    .from(withdrawals)
    .innerJoin(bankAccounts, eq(bankAccounts.id, withdrawals.bankAccountId))
    .where(where)
    .orderBy(desc(withdrawals.createdAt), desc(withdrawals.id))
    .limit(20);
  return rows.map(({ withdrawals: row, bank_accounts: account }) => ({
    id: row.id,
    reference: row.reference,
    amountKobo: row.amountKobo,
    feeKobo: row.feeKobo,
    status: row.status,
    bank: account.bankName,
    last4: account.last4,
    createdAt: row.createdAt.toISOString(),
    sentAt: iso(row.sentAt),
    arrivedAt: iso(row.arrivedAt),
    returnedAt: iso(row.returnedAt),
    reason: row.reason,
  }));
}

export async function findWithdrawal(
  db: NodePgDatabase,
  shopId: string,
  id: string,
): Promise<Withdrawal> {
  const [found] = await select(db, and(eq(withdrawals.id, id), eq(withdrawals.shopId, shopId)));
  if (!found) throw new ApiError(404, 'not_found', 'We can’t find that withdrawal.');
  return found;
}

export const listWithdrawals = (pool: Pool, shopId: string) =>
  select(drizzle(pool), eq(withdrawals.shopId, shopId));

/** Money that came back does not count towards the limit. */
async function leftToday(db: NodePgDatabase, shopId: string) {
  const [today] = await db
    .select({ kobo: sql`coalesce(sum(${withdrawals.amountKobo}), 0)`.mapWith(Number) })
    .from(withdrawals)
    .where(
      and(
        eq(withdrawals.shopId, shopId),
        notInArray(withdrawals.status, ['failed', 'reversed']),
        gte(
          withdrawals.createdAt,
          sql`(now() at time zone 'Africa/Lagos')::date::timestamp at time zone 'Africa/Lagos'`,
        ),
      ),
    );
  return Math.max(0, LARGEST_DAILY_WITHDRAWAL - (today?.kobo ?? 0));
}

/** Give it a transaction that holds the shop's lock when money is about to move. */
export async function readSetup(client: Pool | Tx, config: Config, shopId: string) {
  const db = drizzle(client);
  const account = await currentBankAccount(db, shopId);
  return {
    account,
    availableKobo: await getShopBalance(client, shopId),
    feeKobo: config.WITHDRAWAL_FEE_KOBO,
    leftTodayKobo: await leftToday(db, shopId),
  };
}

export async function withdrawalSetup(
  pool: Pool,
  config: Config,
  shopId: string,
): Promise<WithdrawalSetup> {
  const { account, ...money } = await readSetup(pool, config, shopId);
  const [shop] = await drizzle(pool)
    .select({ eveningPayout: shops.eveningPayout })
    .from(shops)
    .where(eq(shops.id, shopId));
  return {
    ...money,
    bankAccount: account ? toBankAccount(account) : null,
    eveningPayout: shop?.eveningPayout ?? false,
  };
}

// ---- Asking

/**
 * Takes the money from the balance and writes down what to send. The provider is only called after
 * this has committed. If we called first and then crashed, money would be gone with no record.
 */
export async function createWithdrawal(
  pool: Pool,
  config: Config,
  { userId, shopId }: Owner,
  key: string,
  input: { amountKobo: number; bankAccountId: string },
): Promise<Withdrawal> {
  const { amountKobo, bankAccountId } = input;
  return withTransaction(pool, (tx) =>
    once(tx, { userId, key, action: 'withdraw', input }, async () => {
      const db = drizzle(tx);
      // One withdrawal at a time for each shop. Two phones could otherwise both see the same
      // balance, or both fit under today's limit.
      await db.select({ id: shops.id }).from(shops).where(eq(shops.id, shopId)).for('update');

      const { account, ...money } = await readSetup(tx, config, shopId);
      if (!account) {
        throw new ApiError(409, 'no_bank_account', 'Add your bank account first.');
      }
      if (account.id !== bankAccountId) {
        throw new ApiError(
          409,
          'bank_account_changed',
          'Your bank account was changed. Go back and check it.',
        );
      }
      if (account.readyAt > new Date()) {
        throw new ApiError(
          409,
          'bank_account_new',
          'This bank account is new, so it can’t be used yet. This keeps your money safe.',
        );
      }
      refuseAmount(amountKobo, money);

      const id = await takeMoney(tx, {
        shopId,
        userId,
        bankAccountId,
        amountKobo,
        feeKobo: money.feeKobo,
        reference: `chakam-${randomUUID()}`,
      });
      return findWithdrawal(db, shopId, id);
    }),
  );
}

type NewWithdrawal = {
  shopId: string;
  /** Empty for the evening payout. */
  userId: string | null;
  bankAccountId: string;
  amountKobo: number;
  feeKobo: number;
  /** Ours, and never changed. Every retry carries it, so the provider pays once. */
  reference: string;
};

/** Saves a withdrawal and moves its money, together. The caller must hold the shop's lock. */
export async function takeMoney(tx: Tx, { userId, ...withdrawal }: NewWithdrawal) {
  const { shopId, amountKobo, feeKobo, reference } = withdrawal;
  const db = drizzle(tx);
  const [saved] = await db
    .insert(withdrawals)
    .values({ ...withdrawal, requestedBy: userId })
    .returning({ id: withdrawals.id });
  if (!saved) throw new Error('The withdrawal was not saved');
  await postTransaction(tx, {
    ...withdrawalSent(await getAccounts(tx, shopId), amountKobo, feeKobo),
    reference,
  });
  await db.insert(auditLog).values({
    shopId,
    userId,
    action: userId ? 'withdrawal_requested' : 'evening_payout_sent',
    amountKobo,
  });
  return saved.id;
}

function refuseAmount(amountKobo: number, money: Parameters<typeof mostToWithdraw>[0]) {
  if (amountKobo < SMALLEST_WITHDRAWAL) {
    throw new ApiError(
      400,
      'too_small',
      `The smallest withdrawal is ${formatNaira(SMALLEST_WITHDRAWAL)}.`,
    );
  }
  if (amountKobo > money.leftTodayKobo) {
    throw new ApiError(
      409,
      'over_daily_limit',
      `You can withdraw ${formatNaira(money.leftTodayKobo)} more today.`,
    );
  }
  if (amountKobo + money.feeKobo > money.availableKobo) {
    throw new ApiError(
      409,
      'not_enough_money',
      `You can withdraw up to ${formatNaira(mostToWithdraw(money))} after the ${formatNaira(money.feeKobo)} fee.`,
    );
  }
}

// ---- Learning what happened

export type Settled =
  { kind: 'unknown' | 'conflict' | 'unchanged' } | { kind: 'changed'; id: string; shopId: string };

/**
 * The only way a withdrawal ends. Webhooks, status checks and direct replies all come here, and
 * the lock makes them take turns, so whichever is first settles it and the next finds it done.
 */
export async function settleWithdrawal(
  tx: Tx,
  reference: string,
  { status, reason }: { status: PayoutResult; reason?: string },
): Promise<Settled> {
  const db = drizzle(tx);
  const [withdrawal] = await db
    .select()
    .from(withdrawals)
    .where(eq(withdrawals.reference, reference))
    .for('update');
  if (!withdrawal) return { kind: 'unknown' };
  const { id, shopId, amountKobo, feeKobo } = withdrawal;
  const thisOne = eq(withdrawals.id, id);

  const steps = stepsTo(withdrawal.status, status);
  if (steps === 'conflict') {
    await db.update(withdrawals).set({ reviewNote: 'conflicting_result' }).where(thisOne);
    return { kind: 'conflict' };
  }
  if (steps.length === 0) return { kind: 'unchanged' };

  const accounts = await getAccounts(tx, shopId);
  const now = new Date();
  for (const step of steps) {
    if (step === 'success') {
      await postTransaction(tx, { ...withdrawalArrived(accounts, amountKobo), reference });
      await db.update(withdrawals).set({ arrivedAt: now }).where(thisOne);
    }
    if (step === 'failed' || step === 'reversed') {
      const giveBack = step === 'failed' ? withdrawalFailed : withdrawalReversed;
      await postTransaction(tx, { ...giveBack(accounts, amountKobo, feeKobo), reference });
      await db
        .update(withdrawals)
        .set({ returnedAt: now, reason: reason ?? 'Your bank did not say why' })
        .where(thisOne);
    }
  }
  // A clear answer ends the checks, and any worry about the silence before it.
  await db
    .update(withdrawals)
    .set({ status: steps.at(-1), nextCheckAt: null, reviewNote: null })
    .where(thisOne);
  return { kind: 'changed', id, shopId };
}
