import { z } from 'zod';

/** One Lagos day. The three parts add up to the total, and so do the people plus notMatchedKobo. */
export const dailyReportSchema = z.object({
  day: z.string(),
  totalKobo: z.int(),
  count: z.int(),
  matchedKobo: z.int(),
  partPaidKobo: z.int(),
  notMatchedKobo: z.int(),
  /** Whose sales the money was for, most first. */
  people: z.array(z.object({ id: z.string(), name: z.string(), totalKobo: z.int() })),
});
export type DailyReport = z.infer<typeof dailyReportSchema>;

/** The audit log, already written as sentences. */
export const activitySchema = z.object({
  items: z.array(z.object({ id: z.int(), sentence: z.string(), at: z.string() })),
  /** Send this back to get older ones. Null means there are no more. */
  nextCursor: z.int().nullable(),
});
export type Activity = z.infer<typeof activitySchema>;
