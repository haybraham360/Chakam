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
