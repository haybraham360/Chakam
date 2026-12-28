import { lagosDay, mostToWithdraw } from '@chakam/shared';
import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

import type { Config } from '../../config';
import { auditLog, shops, withdrawals } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { ApiError, causeOf } from '../../errors';
import { readSetup, takeMoney } from './withdrawals';

/** Below ₦1,000 the fee is not worth it. It waits for tomorrow. */
const SMALLEST_EVENING = 100_000;

export async function setEveningPayout(
  pool: Pool,
  config: Config,
  { userId, shopId }: { userId: string; shopId: string },
  on: boolean,
) {
  await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const [shop] = await db
      .select({ on: shops.eveningPayout })
      .from(shops)
      .where(eq(shops.id, shopId))
      .for('update');
    if (!shop || shop.on === on) return;
    if (on && !(await readSetup(tx, config, shopId)).account) {
      throw new ApiError(409, 'no_bank_account', 'Add your bank account first.');
    }
    await db.update(shops).set({ eveningPayout: on }).where(eq(shops.id, shopId));
    await db
      .insert(auditLog)
      .values({ shopId, userId, action: on ? 'evening_payout_on' : 'evening_payout_off' });
  });
}

type Options = {
  pool: Pool;
  config: Config;
  log: FastifyBaseLogger;
  /** Asks the job runner to send a withdrawal now. Without it, the sweeper does. */
  onWithdrawalSaved: (id: string) => Promise<unknown>;
};

/**
 * Runs at 8:00 PM in Lagos, and a few more times soon after in case the server was down. Each shop
 * has one reference for each day, so however often it runs, a shop is paid once.
 */
export async function runEveningPayouts({ pool, config, log, onWithdrawalSaved }: Options) {
  const day = lagosDay(Date.now());
  const wanting = await drizzle(pool)
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.eveningPayout, true));
  for (const { id: shopId } of wanting) {
    try {
      const withdrawalId = await payOneShop(pool, config, shopId, day);
      if (withdrawalId) await onWithdrawalSaved(withdrawalId);
    } catch (error) {
      // One shop's trouble must not stop the others.
      log.error({ err: causeOf(error), shopId }, 'Evening payout failed for a shop');
    }
  }
}

async function payOneShop(pool: Pool, config: Config, shopId: string, day: string) {
  const reference = `evening_${shopId}_${day}`;
  return withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    // The same lock as a withdrawal by hand, so the two cannot both spend this balance. A second
    // run of this job waits here too, and then finds the reference already used.
    const [shop] = await db
      .select({ id: shops.id })
      .from(shops)
      .where(and(eq(shops.id, shopId), eq(shops.eveningPayout, true)))
      .for('update');
    const [paid] = await db
      .select({ id: withdrawals.id })
      .from(withdrawals)
      .where(eq(withdrawals.reference, reference));
    if (!shop || paid) return undefined;

    const { account, ...money } = await readSetup(tx, config, shopId);
    if (!account || account.readyAt > new Date()) return undefined;
    const amountKobo = mostToWithdraw(money);
    if (amountKobo < SMALLEST_EVENING) return undefined;
    const { feeKobo } = money;
    return takeMoney(tx, {
      shopId,
      userId: null,
      bankAccountId: account.id,
      amountKobo,
      feeKobo,
      reference,
    });
  });
}
