import { z } from 'zod';

import { LARGEST_SALE, SMALLEST_SALE } from './sales';

/**
 * The public demo's two logins. Everyone may know them, because the money is not real. No text is
 * ever sent to these numbers.
 */
export const DEMO_OWNER = { name: 'Chidinma Okafor', phone: '+2348000000001' };
export const DEMO_STAFF = { name: 'Blessing Ade', phone: '+2348000000002' };
export const DEMO_CODE = '000000';
export const DEMO_PIN = '2580';

export const isDemoPhone = (phone: string) =>
  phone === DEMO_OWNER.phone || phone === DEMO_STAFF.phone;

/** A pretend customer pays the shop of whoever asks. */
export const demoPaymentSchema = z.object({
  amountKobo: z.int().min(SMALLEST_SALE).max(LARGEST_SALE),
});
