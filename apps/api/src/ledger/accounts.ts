import type { Pool } from 'pg';

import type { Tx } from '../db/transaction';

/** Account ids. A shop has its own shopAvailable. The other three are ours. */
export type ShopAccounts = {
  providerCash: number;
  shopAvailable: number;
  payoutsInTransit: number;
  feeIncome: number;
};

export async function createShopAccount(tx: Tx, shopId: string): Promise<void> {
  // Credit, because it is a liability: the money belongs to the shop and we owe it to them.
  await tx.query(
    `insert into ledger_accounts (code, shop_id, normal_side)
     values ('shop_available', $1, 'credit')`,
    [shopId],
  );
}

/** What we owe the shop right now, in kobo. */
export async function getShopBalance(db: Pool | Tx, shopId: string): Promise<number> {
  const { rows } = await db.query<{ balance_kobo: string }>(
    `select balance_kobo from ledger_accounts where code = 'shop_available' and shop_id = $1`,
    [shopId],
  );
  if (!rows[0]) throw new Error(`No shop_available ledger account for shop ${shopId}`);
  return Number(rows[0].balance_kobo);
}

export async function getAccounts(tx: Tx, shopId: string): Promise<ShopAccounts> {
  const { rows } = await tx.query<{ code: string; id: string }>(
    'select code, id from ledger_accounts where shop_id is null or shop_id = $1',
    [shopId],
  );
  const id = (code: string) => {
    const account = rows.find((row) => row.code === code);
    if (!account) throw new Error(`No ${code} ledger account for shop ${shopId}`);
    return Number(account.id);
  };
  return {
    providerCash: id('provider_cash'),
    shopAvailable: id('shop_available'),
    payoutsInTransit: id('payouts_in_transit'),
    feeIncome: id('fee_income'),
  };
}
