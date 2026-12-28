import type { WithdrawalStatus } from '@chakam/shared';
import { describe, expect, it } from 'vitest';

import { waitMs } from '../src/modules/withdrawals/bankAccounts';
import { isOverdue, nextCheck, stepsTo, type PayoutResult } from '../src/modules/withdrawals/rules';

describe('what a result does', () => {
  it.each<[WithdrawalStatus, PayoutResult, ReturnType<typeof stepsTo>]>([
    ['created', 'success', ['processing', 'success']],
    ['processing', 'success', ['success']],
    ['processing', 'failed', ['failed']],
    ['processing', 'reversed', ['success', 'reversed']],
    ['success', 'success', []],
    ['success', 'reversed', ['reversed']],
    ['success', 'failed', 'conflict'],
    ['failed', 'failed', []],
    ['failed', 'reversed', []],
    ['failed', 'success', 'conflict'],
    ['reversed', 'reversed', []],
    ['reversed', 'success', []],
    ['reversed', 'failed', []],
  ])('%s, then %s', (from, result, steps) => {
    expect(stepsTo(from, result)).toEqual(steps);
  });
});

describe('when to ask again', () => {
  const sent = new Date('2026-12-28T12:00:00Z');
  const after = (minutes: number) => new Date(sent.getTime() + minutes * 60_000);

  it.each([
    [0, 1],
    [1, 5],
    [5, 15],
    [15, 75],
    [75, 135],
  ])('%i minutes in, the next is at %i', (now, next) => {
    expect(nextCheck(sent, after(now))).toEqual(after(next));
  });

  it('calls a person after 24 hours', () => {
    expect(isOverdue(sent, after(24 * 60 - 1))).toBe(false);
    expect(isOverdue(sent, after(24 * 60))).toBe(true);
  });
});

it('makes a new bank account wait a day, or a minute in the demo and in development', () => {
  const day = 24 * 60 * 60_000;
  expect(waitMs({ NODE_ENV: 'production', DEMO_MODE: false })).toBe(day);
  expect(waitMs({ NODE_ENV: 'production', DEMO_MODE: true })).toBe(60_000);
  expect(waitMs({ NODE_ENV: undefined, DEMO_MODE: false })).toBe(60_000);
});
