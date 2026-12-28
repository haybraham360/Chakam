import { describe, expect, it } from 'vitest';

import { formatDay, formatTime, lagosDay } from './time';

describe('Lagos time', () => {
  it('starts a new day at midnight in Lagos, which is 11 PM UTC', () => {
    expect(lagosDay('2026-12-28T22:59:59.999Z')).toBe('2026-12-28');
    expect(lagosDay('2026-12-28T23:00:00.000Z')).toBe('2026-12-29');
  });

  it.each([
    ['2026-12-28T13:14:00Z', '2:14 PM'],
    ['2026-12-28T23:05:00Z', '12:05 AM'],
    ['2026-12-28T11:00:00Z', '12:00 PM'],
    ['2026-12-28T08:12:00Z', '9:12 AM'],
  ])('shows %s as %s', (time, expected) => expect(formatTime(time)).toBe(expected));

  it('names today and yesterday, and dates the rest', () => {
    const now = Date.parse('2026-12-31T23:30:00Z'); // 1 January in Lagos
    expect(formatDay('2027-01-01', now)).toBe('Today');
    expect(formatDay('2026-12-31', now)).toBe('Yesterday');
    expect(formatDay('2026-12-05', now)).toBe('5 Dec 2026');
  });
});
