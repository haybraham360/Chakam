import { randomUUID } from 'node:crypto';

import type { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { withTransaction } from '../src/db/transaction';
import { createShopAccount, getAccounts, type ShopAccounts } from '../src/ledger/accounts';
import {
  paymentReceived,
  withdrawalArrived,
  withdrawalFailed,
  withdrawalReversed,
  withdrawalSent,
} from '../src/ledger/movements';
import {
  InsufficientBalanceError,
  postTransaction,
  type Movement,
} from '../src/ledger/postTransaction';
import { createTestDatabase } from './database';

const FEE = 2_500;

let pool: Pool;
let owner: Pool;
let drop: () => Promise<void>;

beforeEach(async () => {
  ({ pool, owner, drop } = await createTestDatabase());
});
afterEach(() => drop());

async function newShop(): Promise<ShopAccounts> {
  const shopId = randomUUID();
  return withTransaction(pool, async (tx) => {
    await createShopAccount(tx, shopId);
    return getAccounts(tx, shopId);
  });
}

function post(movement: Movement, reference: string = randomUUID()) {
  return withTransaction(pool, (tx) => postTransaction(tx, { ...movement, reference }));
}

async function balances(shop: ShopAccounts) {
  const { rows } = await pool.query<{ id: string; balance_kobo: string }>(
    'select id, balance_kobo from ledger_accounts',
  );
  const of = (id: number) => Number(rows.find((row) => Number(row.id) === id)?.balance_kobo);
  return {
    providerCash: of(shop.providerCash),
    shopAvailable: of(shop.shopAvailable),
    payoutsInTransit: of(shop.payoutsInTransit),
    feeIncome: of(shop.feeIncome),
  };
}

async function count(table: 'ledger_transactions' | 'ledger_entries') {
  const { rows } = await pool.query<{ total: number }>(
    `select count(*)::int as total from ${table}`,
  );
  return rows[0]?.total;
}

describe('the five movements', () => {
  it('receiving ₦5,000 raises the shop balance by 500000 kobo', async () => {
    const shop = await newShop();
    await expect(post(paymentReceived(shop, 500_000))).resolves.toEqual({ alreadyPosted: false });
    expect((await balances(shop)).shopAvailable).toBe(500_000);
  });

  it('leaves the right balances after each one', async () => {
    const shop = await newShop();

    await post(paymentReceived(shop, 20_000_000));
    expect(await balances(shop)).toEqual({
      providerCash: 20_000_000,
      shopAvailable: 20_000_000,
      payoutsInTransit: 0,
      feeIncome: 0,
    });

    await post(withdrawalSent(shop, 5_000_000, FEE));
    expect(await balances(shop)).toEqual({
      providerCash: 20_000_000,
      shopAvailable: 14_997_500,
      payoutsInTransit: 5_000_000,
      feeIncome: 2_500,
    });

    await post(withdrawalArrived(shop, 5_000_000));
    expect(await balances(shop)).toEqual({
      providerCash: 15_000_000,
      shopAvailable: 14_997_500,
      payoutsInTransit: 0,
      feeIncome: 2_500,
    });

    await post(withdrawalReversed(shop, 5_000_000, FEE));
    expect(await balances(shop)).toEqual({
      providerCash: 20_000_000,
      shopAvailable: 20_000_000,
      payoutsInTransit: 0,
      feeIncome: 0,
    });

    await post(withdrawalSent(shop, 5_000_000, FEE));
    await post(withdrawalFailed(shop, 5_000_000, FEE));
    expect(await balances(shop)).toEqual({
      providerCash: 20_000_000,
      shopAvailable: 20_000_000,
      payoutsInTransit: 0,
      feeIncome: 0,
    });
  });

  it('works when the fee is zero', async () => {
    const shop = await newShop();
    await post(paymentReceived(shop, 100_000));
    await post(withdrawalSent(shop, 100_000, 0));
    expect(await balances(shop)).toMatchObject({ shopAvailable: 0, payoutsInTransit: 100_000 });
  });

  it('keeps two shops apart', async () => {
    const [first, second] = [await newShop(), await newShop()];
    await post(paymentReceived(first, 500_000));
    expect((await balances(second)).shopAvailable).toBe(0);
  });
});

describe('unequal entries', () => {
  it.each([
    ['debits and credits differ', [500_000, 499_999]],
    ['there is only one entry', [500_000]],
    ['an amount is not whole kobo', [10.5, 10.5]],
    ['an amount is zero', [0, 0]],
  ])('are refused by the code when %s', async (_reason, [debit = 0, credit]) => {
    const shop = await newShop();
    const entries: Movement['entries'] = [
      { account: shop.providerCash, side: 'debit', amountKobo: debit },
    ];
    if (credit !== undefined) {
      entries.push({ account: shop.shopAvailable, side: 'credit', amountKobo: credit });
    }
    await expect(post({ kind: 'test', entries })).rejects.toThrow(/Ledger refused/);
    expect(await count('ledger_transactions')).toBe(0);
  });

  it('are refused by the database when the code is skipped', async () => {
    const shop = await newShop();
    const skipTheCode = withTransaction(pool, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `insert into ledger_transactions (kind, reference) values ('test', 'skip') returning id`,
      );
      await tx.query(
        `insert into ledger_entries (transaction_id, account_id, side, amount_kobo)
         values ($1, $2, 'debit', 500000), ($1, $3, 'credit', 499999)`,
        [rows[0]?.id, shop.providerCash, shop.shopAvailable],
      );
    });
    await expect(skipTheCode).rejects.toThrow(/is not balanced/);
    expect(await count('ledger_entries')).toBe(0);
  });
});

describe('the same reference', () => {
  it('posted twice changes the balance once', async () => {
    const shop = await newShop();
    await post(paymentReceived(shop, 500_000), 'sim_8f2c');
    await expect(post(paymentReceived(shop, 500_000), 'sim_8f2c')).resolves.toEqual({
      alreadyPosted: true,
    });
    expect((await balances(shop)).shopAvailable).toBe(500_000);
  });

  it('posted ten times at the same moment changes the balance once', async () => {
    const shop = await newShop();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => post(paymentReceived(shop, 500_000), 'sim_8f2c')),
    );
    expect(results.filter((result) => !result.alreadyPosted)).toHaveLength(1);
    expect((await balances(shop)).shopAvailable).toBe(500_000);
  });
});

describe('at the same time', () => {
  it('twenty withdrawals of ₦10,000 from ₦50,125: exactly five succeed', async () => {
    const shop = await newShop();
    await post(paymentReceived(shop, 5_012_500));

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => post(withdrawalSent(shop, 1_000_000, FEE))),
    );

    const refused = results.filter((result) => result.status === 'rejected');
    expect(refused).toHaveLength(15);
    for (const { reason } of refused) expect(reason).toBeInstanceOf(InsufficientBalanceError);
    expect(await balances(shop)).toEqual({
      providerCash: 5_012_500,
      shopAvailable: 0,
      payoutsInTransit: 5_000_000,
      feeIncome: 12_500,
    });
    // The payment and five withdrawals. Refused ones leave nothing behind.
    expect(await count('ledger_transactions')).toBe(6);
  });

  it('entries listed in opposite orders do not block each other forever', async () => {
    const shop = await newShop();
    const forward = paymentReceived(shop, 100);
    const backward = { ...forward, entries: forward.entries.toReversed() };
    await Promise.all(
      Array.from({ length: 100 }, (_, index) => post(index % 2 ? forward : backward)),
    );
    expect((await balances(shop)).shopAvailable).toBe(10_000);
  });
});

describe('history', () => {
  it.each([
    'update ledger_entries set amount_kobo = 1',
    'delete from ledger_entries',
    'truncate ledger_entries',
    `update ledger_transactions set reference = 'changed'`,
    'delete from ledger_transactions',
    'truncate ledger_transactions cascade',
  ])('cannot be changed, even by the owner of the database: %s', async (sql) => {
    const shop = await newShop();
    await post(paymentReceived(shop, 500_000));
    await expect(owner.query(sql)).rejects.toThrow('Ledger records cannot be changed');
    expect(await count('ledger_entries')).toBe(2);
  });
});

describe('after 1,000 random movements', () => {
  /** Random, but the same every run, so a failure can be repeated. */
  function seededRandom(seed: number) {
    let state = seed;
    return (max: number) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
      return Math.floor((state / 0x80000000) * max);
    };
  }

  /** Posts 200 movements for one shop, in an order that could really happen. */
  async function trade(seed: number) {
    const shop = await newShop();
    const random = seededRandom(seed);
    const inTransit: number[] = [];
    const arrived: number[] = [];
    const seen = new Set<string>();

    for (let posted = 0; posted < 200;) {
      const amount = 1 + random(1_000_000);
      const choice = random(6);
      let movement: Movement;
      if (choice === 2 || choice === 3) {
        movement = withdrawalSent(shop, amount, FEE);
      } else if (choice === 4 && inTransit.length > 0) {
        const sent = inTransit.shift()!;
        if (random(2)) {
          movement = withdrawalArrived(shop, sent);
          arrived.push(sent);
        } else {
          movement = withdrawalFailed(shop, sent, FEE);
        }
      } else if (choice === 5 && arrived.length > 0) {
        movement = withdrawalReversed(shop, arrived.shift()!, FEE);
      } else {
        movement = paymentReceived(shop, amount);
      }

      try {
        await post(movement);
      } catch (error) {
        if (error instanceof InsufficientBalanceError) continue;
        throw error;
      }
      if (movement.kind === 'withdrawal_sent') inTransit.push(amount);
      seen.add(movement.kind);
      posted += 1;
    }
    return seen;
  }

  it('each saved balance equals the sum of its entries', async () => {
    // Five shops trade at once, and all share our own three accounts.
    const kinds = await Promise.all([1, 2, 3, 4, 5].map(trade));
    for (const seen of kinds) expect(seen.size).toBe(5);
    expect(await count('ledger_transactions')).toBe(1_000);

    const { rows } = await pool.query(`
      select a.code, a.balance_kobo as saved,
             coalesce(sum(case when e.side = a.normal_side then e.amount_kobo
                               else -e.amount_kobo end), 0)::bigint as real
        from ledger_accounts a
        left join ledger_entries e on e.account_id = a.id
       group by a.id`);
    expect(rows).toHaveLength(8);
    for (const row of rows) expect(row.saved, row.code).toBe(row.real);

    // What the provider holds is exactly what we owe, plus what we earned.
    const { rows: totals } = await pool.query(`
      select sum(case when normal_side = 'debit' then balance_kobo
                      else -balance_kobo end)::text as difference
        from ledger_accounts`);
    expect(totals[0].difference).toBe('0');
  }, 60_000);
});
