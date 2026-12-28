import { z } from 'zod';

export const paymentSchema = z.object({
  id: z.string(),
  amountKobo: z.int().positive(),
  senderName: z.string(),
  senderBank: z.string(),
  status: z.enum(['not_matched', 'part_paid', 'paid']),
  reference: z.string(),
  /** When Chakam confirmed the money. Lists and daily totals both use this time. */
  landedAt: z.string(),
  /** When the customer sent it. Long before landedAt if its webhook was lost and recovered. */
  paidAt: z.string(),
  /** Empty until it is matched. The person who started the sale is who it was confirmed to. */
  sale: z.object({ id: z.string(), number: z.int(), startedBy: z.string().nullable() }).nullable(),
});
export type Payment = z.infer<typeof paymentSchema>;

export const paymentReplySchema = z.object({ payment: paymentSchema });

export const paymentFilterSchema = z.enum(['all', 'not_matched', 'part_paid']);
export type PaymentFilter = z.infer<typeof paymentFilterSchema>;

export const paymentPageSchema = z.object({
  payments: z.array(paymentSchema),
  /** Full totals for each Lagos day on this page, even when the day runs onto the next page. */
  days: z.array(z.object({ day: z.string(), totalKobo: z.int() })),
  /** Send this back to get the next page. Null means there are no more. */
  nextCursor: z.string().nullable(),
});
export type PaymentPage = z.infer<typeof paymentPageSchema>;

export const balanceSchema = z.object({
  availableKobo: z.int(),
  /** Midnight to midnight in Lagos. */
  today: z.object({ totalKobo: z.int(), count: z.int() }),
});
export type Balance = z.infer<typeof balanceSchema>;

/** What the server sends on the live connection. It means "go and check", never "this is paid". */
export const liveMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('ping') }),
  z.object({
    type: z.literal('payment.received'),
    paymentId: z.string(),
    amountKobo: z.int().positive(),
  }),
  z.object({ type: z.literal('sale.updated'), saleId: z.string() }),
  /** Only owners get these two. */
  z.object({ type: z.literal('withdrawal.updated'), withdrawalId: z.string() }),
  z.object({ type: z.literal('staff.updated') }),
]);
export type LiveMessage = z.infer<typeof liveMessageSchema>;

/** The first message from the phone. Not in the web address, because addresses end up in logs. */
export const liveHelloSchema = z.object({ type: z.literal('hello'), token: z.string().max(2000) });

/** Why the server closed a live connection: the token is no longer good. */
export const LIVE_SIGNED_OUT = 4401;
/** The server pings this often. A phone that hears nothing for twice as long starts again. */
export const LIVE_PING_SECONDS = 20;
