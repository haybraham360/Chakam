import { formatNaira, type ReconcileRun } from '@chakam/shared';

/** Explains the gap between the two totals as a sum: what makes it bigger, less what hides it. */
export function explainGap(run: ReconcileRun): string {
  const { providerKobo, ledgerKobo, missingInOursKobo, missingAtProviderKobo } = run;
  const totals = `Provider total ${formatNaira(providerKobo)}. Our ledger ${formatNaira(ledgerKobo)}.`;
  const gap = providerKobo - ledgerKobo;
  // Above zero when the provider has more.
  const causes = [
    { kobo: missingInOursKobo, words: 'we never recorded' },
    { kobo: -missingAtProviderKobo, words: 'the provider doesn’t show' },
    // Whatever missing payments do not explain.
    { kobo: gap - missingInOursKobo + missingAtProviderKobo, words: 'from amounts that differ' },
  ].filter(({ kobo }) => kobo !== 0);
  if (causes.length === 0) return `${totals} They agree.`;

  const list = (sign: number) =>
    causes
      .filter(({ kobo }) => Math.sign(kobo) === sign)
      .map(({ kobo, words }) => `${formatNaira(Math.abs(kobo))} ${words}`)
      .join(' and ');
  const direction = gap < 0 ? -1 : 1;
  const sum = [list(direction), list(-direction)].filter(Boolean).join(', less ');
  return gap === 0
    ? `${totals} They only agree by chance: ${sum}.`
    : `${totals} The ${formatNaira(Math.abs(gap))} gap is ${sum}.`;
}
