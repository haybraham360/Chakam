import type { Kobo } from '@chakam/shared';
import { DatabaseError } from 'pg';

import type { Tx } from '../db/transaction';

export type Side = 'debit' | 'credit';
export type Entry = { account: number; side: Side; amountKobo: Kobo };
export type Movement = { kind: string; entries: Entry[] };

/** The shop does not have enough money. Nothing was saved. */
export class InsufficientBalanceError extends Error {
  constructor() {
    super('The shop does not have enough money for this');
    this.name = 'InsufficientBalanceError';
  }
}

/**
 * The only way money moves. No other file may write to the ledger tables.
 *
 * Needs an open database transaction, so the caller can save its own rows (a payment, a withdrawal)
 * together with the money. If this throws, everything in that transaction is undone.
 */
export async function postTransaction(
  tx: Tx,
  { kind, reference, entries }: Movement & { reference: string },
): Promise<{ alreadyPosted: boolean }> {
  // 1. Refuse anything that does not balance.
  checkEntries(entries);

  // 2. Record the transaction. If another request is saving the same reference right now, this
  //    waits for it to finish, then finds the reference taken.
  const inserted = await tx.query<{ id: string }>(
    `insert into ledger_transactions (kind, reference) values ($1, $2)
     on conflict (kind, reference) do nothing
     returning id`,
    [kind, reference],
  );
  const transactionId = inserted.rows[0]?.id;
  if (transactionId === undefined) return { alreadyPosted: true };

  // 3. Lock the accounts, always lowest id first. Everyone queues in the same order, so two
  //    requests can never each hold what the other is waiting for.
  const accountIds = [...new Set(entries.map((entry) => entry.account))];
  const locked = await tx.query<{ id: string; normal_side: Side }>(
    `select id, normal_side from ledger_accounts
      where id = any($1::bigint[])
      order by id
        for update`,
    [accountIds],
  );
  if (locked.rows.length !== accountIds.length) {
    throw new Error('Ledger refused: unknown account');
  }

  // 4. Write the entries.
  await tx.query(
    `insert into ledger_entries (transaction_id, account_id, side, amount_kobo)
     select $1, * from unnest($2::bigint[], $3::entry_side[], $4::bigint[])`,
    [
      transactionId,
      entries.map((entry) => entry.account),
      entries.map((entry) => entry.side),
      entries.map((entry) => entry.amountKobo),
    ],
  );

  // 5. Update each saved balance. An entry on the account's normal side adds, the other subtracts.
  for (const { id, normal_side } of locked.rows) {
    const change = entries
      .filter((entry) => entry.account === Number(id))
      .reduce((sum, { side, amountKobo }) => sum + (side === normal_side ? 1 : -1) * amountKobo, 0);
    try {
      // The database adds, not us, so the total never passes through a JavaScript number.
      await tx.query('update ledger_accounts set balance_kobo = balance_kobo + $1 where id = $2', [
        change,
        id,
      ]);
    } catch (error) {
      if (error instanceof DatabaseError && error.constraint === 'shop_money_never_negative') {
        throw new InsufficientBalanceError();
      }
      throw error;
    }
  }

  return { alreadyPosted: false };
}

function checkEntries(entries: Entry[]) {
  if (entries.length < 2) throw new Error('Ledger refused: it needs at least two entries');

  let difference = 0;
  for (const { side, amountKobo } of entries) {
    if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
      throw new Error('Ledger refused: every amount must be a whole number of kobo above zero');
    }
    difference += side === 'debit' ? amountKobo : -amountKobo;
  }
  if (difference !== 0) throw new Error('Ledger refused: debits and credits are not equal');
}
