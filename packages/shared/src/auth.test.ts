import { describe, expect, it } from 'vitest';

import { isWeakPin, phoneSchema } from './auth';

describe('phoneSchema', () => {
  it.each(['08035550142', '+2348035550142', '2348035550142', '0803 555 0142', '+234 803-555-0142'])(
    'reads %s as +2348035550142',
    (input) => expect(phoneSchema.parse(input)).toBe('+2348035550142'),
  );

  it.each(['', '0803555014', '080355501420', '+447700900123', '02012345678', '0803555o142'])(
    'refuses "%s"',
    (input) => expect(phoneSchema.safeParse(input).success).toBe(false),
  );
});

describe('isWeakPin', () => {
  it.each(['0000', '7777', '1234', '0123', '6789', '4321', '9876'])('refuses %s', (pin) =>
    expect(isWeakPin(pin)).toBe(true),
  );
  it.each(['2580', '1357', '1235', '9012', '4820'])('allows %s', (pin) =>
    expect(isWeakPin(pin)).toBe(false),
  );
});
