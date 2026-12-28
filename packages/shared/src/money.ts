export type Kobo = number; // always a whole number

export function assertKobo(value: number): Kobo {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('Amount must be a whole number of kobo');
  }
  return value;
}

export function formatNaira(kobo: Kobo): string {
  assertKobo(kobo);
  const naira = Math.floor(kobo / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const rest = kobo % 100;
  return rest === 0 ? `₦${naira}` : `₦${naira}.${rest.toString().padStart(2, '0')}`;
}
