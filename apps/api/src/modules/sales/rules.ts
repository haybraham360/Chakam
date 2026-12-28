import { leftToPay, PAID_EARLY_MINUTES, type SaleStatus } from '@chakam/shared';

/** How long a new sale can be matched without anyone choosing it. */
const WINDOW = 60 * 60 * 1000;

export type OpenSale = {
  id: string;
  status: 'waiting' | 'part_paid';
  amountKobo: number;
  receivedKobo: number;
  createdAt: Date;
};

export type Choice =
  | { kind: 'match'; saleId: string }
  /** Two or more need this amount. Only a person can tell which. */
  | { kind: 'ask'; saleIds: string[] }
  | { kind: 'none' };

/**
 * Which sale is this money for? Everyone pays into one account number, so the amount is all we
 * have to go on. The sender's name proves nothing: people often pay from someone else's account.
 */
export function chooseSale(amountKobo: number, sales: OpenSale[], paidAt: Date, now: Date): Choice {
  const fits = sales.filter(
    (sale) =>
      leftToPay(sale) === amountKobo &&
      // A payment recovered days later must not turn a sale at the counter green.
      sale.createdAt.getTime() - paidAt.getTime() <= PAID_EARLY_MINUTES * 60_000 &&
      (sale.status === 'part_paid' || now.getTime() - sale.createdAt.getTime() <= WINDOW),
  );
  const [first, second] = fits;
  if (!first) return { kind: 'none' };
  if (second) return { kind: 'ask', saleIds: fits.map(({ id }) => id) };
  return { kind: 'match', saleId: first.id };
}

/** Too much still counts as paid. The shop gives the change itself. */
export function statusAfter(amountKobo: number, receivedKobo: number): SaleStatus {
  return receivedKobo >= amountKobo ? 'paid' : 'part_paid';
}

const changes: Record<SaleStatus, readonly SaleStatus[]> = {
  waiting: ['part_paid', 'paid', 'cancelled', 'expired'],
  // Part paid to part paid is another part arriving.
  part_paid: ['part_paid', 'paid', 'accepted_short', 'expired'],
  paid: [],
  accepted_short: [],
  cancelled: [],
  expired: [],
};

export const canChange = (from: SaleStatus, to: SaleStatus) => changes[from].includes(to);
