import { sql } from 'drizzle-orm';

/** Midnight in Lagos at the start of a day like 2026-12-28, or of a day after it. */
export const startOfDay = (day: string, plusDays = 0) =>
  sql`(${day}::date + ${plusDays}::int)::timestamp at time zone 'Africa/Lagos'`;
