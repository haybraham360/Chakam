/** Account and phone numbers. Money in kobo is shorter, and ids have letters in them. */
export const hideNumbers = (text: string) => text.replace(/\+?\d{10,}/g, '[number]');
