import { BANKS, isTestAccount, type BankAccount, type newBankAccountSchema } from '@chakam/shared';
import { desc, eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import type { z } from 'zod';

import type { Config } from '../../config';
import { auditLog, bankAccounts, shops, users } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { ApiError } from '../../errors';
import type { PayoutProvider } from '../../providers/types';

/** 24 hours for real shops. One minute in the demo and in development, so it can be shown. */
export const waitMs = (config: Pick<Config, 'NODE_ENV' | 'DEMO_MODE'>) =>
  config.NODE_ENV === 'production' && !config.DEMO_MODE ? 24 * 60 * 60_000 : 60_000;

/** The newest one. Older ones are kept, because old withdrawals went to them. */
export async function currentBankAccount(db: NodePgDatabase, shopId: string) {
  const [account] = await db
    .select()
    .from(bankAccounts)
    .where(eq(bankAccounts.shopId, shopId))
    .orderBy(desc(bankAccounts.createdAt), desc(bankAccounts.id))
    .limit(1);
  return account;
}

export const toBankAccount = (row: typeof bankAccounts.$inferSelect): BankAccount => ({
  id: row.id,
  bank: row.bankName,
  last4: row.last4,
  ready: row.readyAt <= new Date(),
  readyAt: row.readyAt.toISOString(),
});

export async function saveBankAccount(
  pool: Pool,
  config: Config,
  provider: PayoutProvider,
  { userId, shopId }: { userId: string; shopId: string },
  { bankCode, accountNumber }: Omit<z.output<typeof newBankAccountSchema>, 'pin'>,
): Promise<BankAccount> {
  if (!isTestAccount(accountNumber)) {
    throw new ApiError(
      400,
      'real_account',
      'This is a demo. Use a test number that starts with 000 000, never your real one.',
    );
  }
  const bankName = BANKS.find(({ code }) => code === bankCode)?.name ?? bankCode;
  const last4 = accountNumber.slice(-4);
  const [owner] = await drizzle(pool)
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, userId));
  const { recipientRef } = await provider.createRecipient({
    bankCode,
    accountNumber,
    name: owner?.name ?? 'Shop owner',
  });

  return withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    // A withdrawal being made right now finishes first, so it goes where the owner saw it would.
    await db.select({ id: shops.id }).from(shops).where(eq(shops.id, shopId)).for('update');
    const [saved] = await db
      .insert(bankAccounts)
      .values({
        shopId,
        bankName,
        // The provider keeps the full number. We only need its name for the account.
        last4,
        recipientRef,
        readyAt: new Date(Date.now() + waitMs(config)),
      })
      .returning();
    if (!saved) throw new Error('The bank account was not saved');
    await db.insert(auditLog).values({
      shopId,
      userId,
      action: 'bank_account_changed',
      about: `${bankName}, ending ${last4}`,
    });
    return toBankAccount(saved);
  });
}
