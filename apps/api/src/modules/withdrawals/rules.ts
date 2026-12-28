import type { WithdrawalStatus } from '@chakam/shared';

/** What a provider can say has happened to a payout. "I don't know" is not a result. */
export type PayoutResult = 'success' | 'failed' | 'reversed';

/**
 * The statuses to go through, in order, when we learn a result. An empty list means we already knew.
 * A conflict means the provider has contradicted itself, and only a person may decide.
 */
export function stepsTo(
  from: WithdrawalStatus,
  result: PayoutResult,
): WithdrawalStatus[] | 'conflict' {
  switch (from) {
    case 'created':
      return ['processing', ...afterSending[result]];
    case 'processing':
      return afterSending[result];
    case 'success':
      if (result === 'failed') return 'conflict';
      return result === 'reversed' ? ['reversed'] : [];
    case 'failed':
      // The shop already has its money back, so paying it out as well would lose ours.
      return result === 'success' ? 'conflict' : [];
    case 'reversed':
      // The end. Messages can arrive late and out of order.
      return [];
  }
}

const afterSending: Record<PayoutResult, WithdrawalStatus[]> = {
  success: ['success'],
  failed: ['failed'],
  // We missed the success. Both steps are recorded, so the books show what really happened.
  reversed: ['success', 'reversed'],
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** 1, 5 and 15 minutes after sending, then every hour. */
export function nextCheck(sentAt: Date, now: Date): Date {
  const early = [1, 5, 15]
    .map((minutes) => sentAt.getTime() + minutes * MINUTE)
    .find((time) => time > now.getTime());
  return new Date(early ?? now.getTime() + HOUR);
}

/** Silent for a day. A person must look, and we never send it again. */
export const isOverdue = (sentAt: Date, now: Date) => now.getTime() - sentAt.getTime() >= 24 * HOUR;
