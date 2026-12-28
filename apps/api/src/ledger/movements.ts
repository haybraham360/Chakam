import type { Kobo } from '@chakam/shared';

import type { ShopAccounts } from './accounts';
import type { Entry, Movement } from './postTransaction';

const debit = (account: number, amountKobo: Kobo): Entry => ({
  account,
  side: 'debit',
  amountKobo,
});
const credit = (account: number, amountKobo: Kobo): Entry => ({
  account,
  side: 'credit',
  amountKobo,
});

/** The ledger does not record zero amounts, so a zero fee has no entry. */
const fee = (entry: Entry) => (entry.amountKobo === 0 ? [] : [entry]);

/** The provider holds more money, and we owe it to the shop. */
export function paymentReceived(to: ShopAccounts, amount: Kobo): Movement {
  return {
    kind: 'payment_received',
    entries: [debit(to.providerCash, amount), credit(to.shopAvailable, amount)],
  };
}

/** The shop pays the amount and our fee. The money has left the shop but not yet arrived. */
export function withdrawalSent(from: ShopAccounts, amount: Kobo, feeKobo: Kobo): Movement {
  return {
    kind: 'withdrawal_sent',
    entries: [
      debit(from.shopAvailable, amount + feeKobo),
      credit(from.payoutsInTransit, amount),
      ...fee(credit(from.feeIncome, feeKobo)),
    ],
  };
}

/** The provider paid it out, so it holds less. */
export function withdrawalArrived(from: ShopAccounts, amount: Kobo): Movement {
  return {
    kind: 'withdrawal_arrived',
    entries: [debit(from.payoutsInTransit, amount), credit(from.providerCash, amount)],
  };
}

/** It never arrived. The shop gets back the amount and the fee. */
export function withdrawalFailed(from: ShopAccounts, amount: Kobo, feeKobo: Kobo): Movement {
  return {
    kind: 'withdrawal_failed',
    entries: [
      debit(from.payoutsInTransit, amount),
      ...fee(debit(from.feeIncome, feeKobo)),
      credit(from.shopAvailable, amount + feeKobo),
    ],
  };
}

/** It arrived, then the bank sent it back. The provider holds the money again. */
export function withdrawalReversed(from: ShopAccounts, amount: Kobo, feeKobo: Kobo): Movement {
  return {
    kind: 'withdrawal_reversed',
    entries: [
      debit(from.providerCash, amount),
      ...fee(debit(from.feeIncome, feeKobo)),
      credit(from.shopAvailable, amount + feeKobo),
    ],
  };
}
