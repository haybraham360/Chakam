import type { LedgerChecks } from '@chakam/shared';

import type { Tx } from '../db/transaction';

/** What the ledger recorded for each of these payment references. */
export async function receivedInLedger(tx: Tx, references: string[]): Promise<Map<string, number>> {
  const { rows } = await tx.query<{ reference: string; kobo: string }>(
    `select t.reference, sum(e.amount_kobo) as kobo
       from ledger_transactions t
       join ledger_entries e on e.transaction_id = t.id and e.side = 'credit'
      where t.kind = 'payment_received' and t.reference = any($1::text[])
      group by t.reference`,
    [references],
  );
  return new Map(rows.map(({ reference, kobo }) => [reference, Number(kobo)]));
}

/**
 * Looks at the ledger as a whole. It only reads. If something is wrong, a person finds out why and
 * posts a new, correcting transaction. Nothing here can change a balance.
 */
export async function checkLedger(tx: Tx): Promise<Omit<LedgerChecks, 'unfinishedKobo'>> {
  const { rows } = await tx.query<Record<string, string>>(
    `with sums as (
       select a.id, a.code, a.balance_kobo,
              coalesce(sum(case when e.side = a.normal_side then e.amount_kobo
                                else -e.amount_kobo end), 0) as from_entries
         from ledger_accounts a left join ledger_entries e on e.account_id = a.id
        group by a.id
     )
     select (select coalesce(sum(amount_kobo), 0) from ledger_entries where side = 'debit') as debits,
            (select coalesce(sum(amount_kobo), 0) from ledger_entries where side = 'credit') as credits,
            (select count(*) from sums where balance_kobo <> from_entries) as wrong,
            (select balance_kobo from ledger_accounts where code = 'payouts_in_transit') as transit`,
  );
  const [row] = rows;
  return {
    debitsKobo: Number(row?.debits),
    creditsKobo: Number(row?.credits),
    wrongBalances: Number(row?.wrong),
    inTransitKobo: Number(row?.transit),
  };
}
