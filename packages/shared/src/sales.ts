import { z } from 'zod';

import { paymentSchema } from './payments';

/** Some customers pay just before the sale is typed in. Anything older is not for this sale. */
export const PAID_EARLY_MINUTES = 10;

/** ₦50 to ₦5,000,000 */
export const SMALLEST_SALE = 5_000;
export const LARGEST_SALE = 500_000_000;

export const newSaleSchema = z.object({
  amountKobo: z.int().min(SMALLEST_SALE).max(LARGEST_SALE),
  note: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((note) => note || null),
});

export const saleStatusSchema = z.enum([
  'waiting',
  'part_paid',
  'paid',
  'accepted_short',
  'cancelled',
  'expired',
]);
export type SaleStatus = z.infer<typeof saleStatusSchema>;

export const openSaleSchema = z.object({
  id: z.string(),
  /** Counts up from 1 in each shop. */
  number: z.int(),
  amountKobo: z.int(),
  receivedKobo: z.int(),
  note: z.string().nullable(),
  status: saleStatusSchema,
  startedBy: z.string().nullable(),
  startedAt: z.string(),
});
export type OpenSale = z.infer<typeof openSaleSchema>;

export const saleSchema = openSaleSchema.extend({
  /** Newest first. */
  payments: z.array(paymentSchema),
  /** Landed since this sale started, for exactly what it needs, but another sale needs it too. */
  possiblePayments: z.array(paymentSchema),
});
export type Sale = z.infer<typeof saleSchema>;

export const saleReplySchema = z.object({ sale: saleSchema });
export const openSalesSchema = z.object({ sales: z.array(openSaleSchema) });

/** Never below zero. A customer may send too much. */
export const leftToPay = (sale: Pick<OpenSale, 'amountKobo' | 'receivedKobo'>) =>
  Math.max(0, sale.amountKobo - sale.receivedKobo);
