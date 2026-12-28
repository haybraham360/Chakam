import type { ReconcileItem, ReconcileResult } from '@chakam/shared';

type Side = { reference: string; amountKobo: number; shop: string | null };

/** Puts the two lists side by side, by reference. */
export function compare(provider: Side[], ours: Side[]): ReconcileItem[] {
  const theirs = new Map(provider.map((payment) => [payment.reference, payment]));
  const mine = new Map(ours.map((payment) => [payment.reference, payment]));
  return [...new Set([...theirs.keys(), ...mine.keys()])].map((reference) => {
    const providerKobo = theirs.get(reference)?.amountKobo ?? null;
    const ledgerKobo = mine.get(reference)?.amountKobo ?? null;
    return {
      reference,
      providerKobo,
      ledgerKobo,
      result: resultOf(providerKobo, ledgerKobo),
      shop: mine.get(reference)?.shop ?? theirs.get(reference)?.shop ?? null,
    };
  });
}

function resultOf(providerKobo: number | null, ledgerKobo: number | null): ReconcileResult {
  if (ledgerKobo === null) return 'missing_in_ours';
  if (providerKobo === null) return 'missing_at_provider';
  return providerKobo === ledgerKobo ? 'match' : 'different_amount';
}
