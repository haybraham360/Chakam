import { randomInt } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import { simulatorAccounts } from '../db/schema';
import type { AccountProvider } from './types';

/** A pretend payment provider. It keeps its own records, as a real one would. */
export class Simulator implements AccountProvider {
  /** Set to false to act like a provider that is down. */
  available = true;

  constructor(private readonly pool: Pool) {}

  async createAccount({ shopId }: { shopId: string }) {
    if (!this.available) throw new Error('The simulator is turned off');
    const db = drizzle(this.pool);

    // Two unique columns do the work: one account for each shop, and no number used twice.
    // If the random number is taken, nothing is inserted and we try another.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const accountNumber = `90${String(randomInt(100_000_000)).padStart(8, '0')}`;
      await db.insert(simulatorAccounts).values({ shopId, accountNumber }).onConflictDoNothing();
      const [account] = await db
        .select()
        .from(simulatorAccounts)
        .where(eq(simulatorAccounts.shopId, shopId));
      if (account) {
        return {
          accountNumber: account.accountNumber,
          bankName: 'Test Bank',
          providerRef: `sim_${shopId}`,
        };
      }
    }
    throw new Error('The simulator could not find a free account number');
  }
}
