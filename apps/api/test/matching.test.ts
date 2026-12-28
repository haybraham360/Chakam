import type { SaleStatus } from '@chakam/shared';
import { describe, expect, it } from 'vitest';

import { canChange, chooseSale, statusAfter, type OpenSale } from '../src/modules/sales/rules';

const now = new Date('2026-12-28T13:00:00Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

const sale = (id: string, changes: Partial<OpenSale> = {}): OpenSale => ({
  id,
  status: 'waiting',
  amountKobo: 500_000,
  receivedKobo: 0,
  createdAt: minutesAgo(5),
  ...changes,
});
const partPaid = (id: string, receivedKobo: number, changes: Partial<OpenSale> = {}) =>
  sale(id, { status: 'part_paid', receivedKobo, ...changes });

describe('chooseSale', () => {
  it('matches when exactly one sale needs this exact amount', () => {
    const sales = [sale('a'), sale('b', { amountKobo: 230_000 })];
    expect(chooseSale(500_000, sales, now, now)).toEqual({ kind: 'match', saleId: 'a' });
  });

  it('does not guess when two sales need this exact amount', () => {
    expect(chooseSale(500_000, [sale('a'), sale('b')], now, now)).toEqual({
      kind: 'ask',
      saleIds: ['a', 'b'],
    });
  });

  it.each([
    ['there are no sales', []],
    ['the payment is less than the sale', [sale('a', { amountKobo: 500_001 })]],
    ['the payment is more than the sale', [sale('a', { amountKobo: 499_999 })]],
  ])('leaves it when %s', (_, sales) => {
    expect(chooseSale(500_000, sales, now, now)).toEqual({ kind: 'none' });
  });

  it('looks at what is still needed, not at the full price', () => {
    const sales = [partPaid('a', 300_000)];
    expect(chooseSale(200_000, sales, now, now)).toEqual({ kind: 'match', saleId: 'a' });
    expect(chooseSale(500_000, sales, now, now)).toEqual({ kind: 'none' });
  });

  it('asks when a new sale and the rest of a part-paid one need the same amount', () => {
    const sales = [sale('new', { amountKobo: 200_000 }), partPaid('old', 300_000)];
    expect(chooseSale(200_000, sales, now, now)).toEqual({ kind: 'ask', saleIds: ['new', 'old'] });
  });

  it('ignores a waiting sale older than 60 minutes', () => {
    expect(chooseSale(500_000, [sale('a', { createdAt: minutesAgo(60) })], now, now).kind).toBe(
      'match',
    );
    expect(chooseSale(500_000, [sale('a', { createdAt: minutesAgo(61) })], now, now).kind).toBe(
      'none',
    );
    // So an old forgotten sale does not get in the way of a new one.
    const both = [sale('old', { createdAt: minutesAgo(90) }), sale('new')];
    expect(chooseSale(500_000, both, now, now)).toEqual({ kind: 'match', saleId: 'new' });
  });

  it('keeps a part-paid sale however old it is', () => {
    const sales = [partPaid('a', 300_000, { createdAt: minutesAgo(600) })];
    expect(chooseSale(200_000, sales, now, now)).toEqual({ kind: 'match', saleId: 'a' });
  });
});

describe('a payment that is much older than the sale', () => {
  it('is never matched to it, so a recovered payment cannot turn it green', () => {
    const yesterday = minutesAgo(24 * 60);
    expect(chooseSale(500_000, [sale('a')], yesterday, now)).toEqual({ kind: 'none' });
    const rest = [partPaid('a', 300_000)];
    expect(chooseSale(200_000, rest, yesterday, now)).toEqual({ kind: 'none' });
  });

  it('may be up to 10 minutes older, for a customer who pays first', () => {
    // The sale was started 5 minutes ago.
    expect(chooseSale(500_000, [sale('a')], minutesAgo(15), now).kind).toBe('match');
    expect(chooseSale(500_000, [sale('a')], minutesAgo(16), now).kind).toBe('none');
  });
});

describe('statusAfter', () => {
  it.each<[number, SaleStatus]>([
    [1, 'part_paid'],
    [499_999, 'part_paid'],
    [500_000, 'paid'],
    [550_000, 'paid'],
  ])('%i kobo towards 500000 makes it %s', (received, expected) => {
    expect(statusAfter(500_000, received)).toBe(expected);
  });
});

describe('canChange', () => {
  const statuses: SaleStatus[] = [
    'waiting',
    'part_paid',
    'paid',
    'accepted_short',
    'cancelled',
    'expired',
  ];
  const allowed = new Set([
    'waiting > part_paid',
    'waiting > paid',
    'waiting > cancelled',
    'waiting > expired',
    'part_paid > part_paid',
    'part_paid > paid',
    'part_paid > accepted_short',
    'part_paid > expired',
  ]);
  const every = statuses.flatMap((from) => statuses.map((to) => [from, to] as const));
  it.each(every)('%s to %s', (from, to) => {
    expect(canChange(from, to)).toBe(allowed.has(`${from} > ${to}`));
  });
});
