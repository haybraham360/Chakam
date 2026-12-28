import { describe, expect, it } from 'vitest';

import { assertKobo, formatNaira, speakNaira } from './money';

describe('formatNaira', () => {
  it.each([
    [0, '₦0'],
    [5, '₦0.05'],
    [100, '₦1'],
    [500000, '₦5,000'],
    [3600050, '₦36,000.50'],
  ])('formats %i kobo as %s', (kobo, expected) => {
    expect(formatNaira(kobo)).toBe(expected);
  });
});

describe('assertKobo', () => {
  it.each([10.5, -1, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('refuses %s', (value) => {
    expect(() => assertKobo(value)).toThrow('whole number of kobo');
    expect(() => formatNaira(value)).toThrow('whole number of kobo');
  });
});

describe('speakNaira', () => {
  it.each([
    [500000, '5,000 naira'],
    [3600050, '36,000 naira 50 kobo'],
    [5, '0 naira 5 kobo'],
  ])('reads %i kobo as %s', (kobo, expected) => {
    expect(speakNaira(kobo)).toBe(expected);
  });
});
