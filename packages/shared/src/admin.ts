import { z } from 'zod';

export const adminSignInSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(40),
  password: z.string().min(1).max(200),
});
export const adminSchema = z.object({ username: z.string() });

/** How one payment compares: what the provider says beside what our ledger says. */
export const reconcileResults = [
  'match',
  'missing_in_ours',
  'missing_at_provider',
  'different_amount',
] as const;
export const reconcileResultSchema = z.enum(reconcileResults);
export type ReconcileResult = z.infer<typeof reconcileResultSchema>;

export const reconcileItemSchema = z.object({
  reference: z.string(),
  /** Null means they do not have it. */
  providerKobo: z.int().nullable(),
  ledgerKobo: z.int().nullable(),
  result: reconcileResultSchema,
  shop: z.string().nullable(),
});
export type ReconcileItem = z.infer<typeof reconcileItemSchema>;

export const ledgerChecksSchema = z.object({
  debitsKobo: z.int(),
  creditsKobo: z.int(),
  /** Accounts whose saved balance is not the sum of their entries. */
  wrongBalances: z.int(),
  inTransitKobo: z.int(),
  /** Withdrawals that have not ended. Must equal inTransitKobo. */
  unfinishedKobo: z.int(),
});
export type LedgerChecks = z.infer<typeof ledgerChecksSchema>;

export const reconcileRunSchema = z.object({
  id: z.string(),
  day: z.string(),
  ranAt: z.string(),
  /** Null means the nightly job. */
  ranBy: z.string().nullable(),
  counts: z.record(reconcileResultSchema, z.int()),
  providerKobo: z.int(),
  ledgerKobo: z.int(),
  /** Paid at the provider but never recorded by us, then the other way round. */
  missingInOursKobo: z.int(),
  missingAtProviderKobo: z.int(),
  ledger: ledgerChecksSchema,
  /** Problems first. A long day is cut short, but never its problems. */
  items: z.array(reconcileItemSchema),
});
export type ReconcileRun = z.infer<typeof reconcileRunSchema>;

/** Null when that day has not been checked yet. */
export const reconcileReplySchema = z.object({ run: reconcileRunSchema.nullable() });

// ---- Flags

/**
 * Why something was flagged, with the numbers as they were then. A flag asks a person to look. It
 * never stops or slows the money.
 */
export const flagReasonSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('large_payment'),
    amountKobo: z.int(),
    usualKobo: z.int(),
    senderName: z.string(),
    paidAt: z.string(),
  }),
  z.object({
    kind: z.literal('many_payments'),
    senderName: z.string(),
    senderBank: z.string(),
    count: z.int(),
    totalKobo: z.int(),
    /** The first and last of them. */
    from: z.string(),
    to: z.string(),
  }),
  z.object({
    kind: z.literal('new_bank_account'),
    amountKobo: z.int(),
    /** The new account, then the one before it. */
    account: z.string(),
    before: z.string(),
    changedAt: z.string(),
    withdrawnAt: z.string(),
  }),
]);
export type FlagReason = z.infer<typeof flagReasonSchema>;

export const flagResultSchema = z.enum(['fine', 'suspicious']);
export type FlagResult = z.infer<typeof flagResultSchema>;

export const flagSchema = z.object({
  id: z.string(),
  shop: z.string(),
  reason: flagReasonSchema,
  createdAt: z.string(),
  /** Null until a person has looked. */
  review: z
    .object({
      result: flagResultSchema,
      note: z.string().nullable(),
      by: z.string(),
      at: z.string(),
    })
    .nullable(),
});
export type Flag = z.infer<typeof flagSchema>;

export const flagListSchema = z.object({
  /** How many still wait for a person, even if the list is cut short. */
  waiting: z.int(),
  flags: z.array(flagSchema),
});

export const reviewFlagSchema = z.object({
  result: flagResultSchema,
  note: z.string().trim().max(500).default(''),
});
