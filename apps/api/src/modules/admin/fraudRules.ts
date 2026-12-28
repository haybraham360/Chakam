const MINUTE = 60_000;

/** One payment more than this many times the usual amount. */
const TIMES_USUAL = 10;
/** With fewer payments than this, a shop has no usual amount yet. */
export const ENOUGH_HISTORY = 5;
/** More than this many from one sender within the window. */
const MOST_FROM_ONE = 5;
export const WINDOW = 10 * MINUTE;
/** Counted from when the new account could first be used, because nothing can go to it before. */
const SOON = 24 * 60 * MINUTE;

/**
 * The middle amount, not the average. One huge payment would pull an average up, and the next huge
 * one would then look normal.
 */
export function usualAmount(amounts: number[]): number | undefined {
  if (amounts.length < ENOUGH_HISTORY) return undefined;
  const sorted = amounts.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle]!;
  return sorted.length % 2 ? upper : Math.round((sorted[middle - 1]! + upper) / 2);
}

export const isLarge = (amountKobo: number, usualKobo: number) =>
  amountKobo > TIMES_USUAL * usualKobo;

/**
 * The payments crowded around this one, or none. Looks both ways, because webhooks can arrive late
 * and out of order. `times` are this sender's payments, in order.
 */
export function crowdAround(times: number[], at: number): { from: number; to: number } | undefined {
  let crowd: { from: number; to: number } | undefined;
  for (let first = 0; first + MOST_FROM_ONE < times.length; first += 1) {
    const from = times[first]!;
    const to = times[first + MOST_FROM_ONE]!;
    if (to - from > WINDOW || at < from || at > to) continue;
    crowd = { from: crowd?.from ?? from, to };
  }
  return crowd;
}

type Account = { bankName: string; last4: string; readyAt: Date; createdAt: Date };

/**
 * When the money last started going somewhere else, and where it went before. Accounts are newest
 * first. Saving the same account again is not a change, and neither is adding the first one.
 */
export function lastChange<T extends Account>(accounts: T[]): { now: T; before: T } | undefined {
  const [newest] = accounts;
  const changed = accounts.findIndex(
    ({ bankName, last4 }) => bankName !== newest?.bankName || last4 !== newest.last4,
  );
  const now = accounts[changed - 1];
  const before = accounts[changed];
  return now && before && { now, before };
}

export const isSoonAfter = (withdrawnAt: Date, readyAt: Date) =>
  withdrawnAt.getTime() - readyAt.getTime() < SOON;
