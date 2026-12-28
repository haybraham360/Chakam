/** Typing 5 after ₦500 gives ₦5,005. Amounts are typed in naira and kept in kobo. */
export const typeAmount = (kobo: number, digits: string) =>
  Number(`${Math.floor(kobo / 100)}${digits}`) * 100;

export const deleteDigit = (kobo: number) => Math.floor(kobo / 1000) * 100;
