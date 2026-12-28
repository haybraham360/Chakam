import type { Balance, Payment, PaymentFilter, PaymentPage } from '@chakam/shared';
import { lagosDay } from '@chakam/shared';
import { and, count, desc, eq, gte, sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import { payments } from '../../db/schema';

const PAGE = 20;

const columns = {
  id: payments.id,
  amountKobo: payments.amountKobo,
  senderName: payments.senderName,
  senderBank: payments.senderBank,
  status: payments.status,
  reference: payments.providerRef,
  landedAt: payments.createdAt,
};

type Row = Omit<Payment, 'landedAt'> & { landedAt: Date };
const toPayment = (row: Row): Payment => ({ ...row, landedAt: row.landedAt.toISOString() });

const total = sql<number>`coalesce(sum(${payments.amountKobo}), 0)`.mapWith(Number);
/** Midnight in Lagos at the start of a date there, as a moment in time. */
const startOf = (day: SQL) => sql`((${day})::timestamp at time zone 'Africa/Lagos')`;

/**
 * Newest first. The cursor is the last payment the phone has, and the next page is everything
 * older than it. New payments go on top, so they never move that line.
 */
export async function listPayments(
  pool: Pool,
  shopId: string,
  { filter, cursor }: { filter: PaymentFilter; cursor?: string },
): Promise<PaymentPage> {
  const db = drizzle(pool);
  const wanted = and(
    eq(payments.shopId, shopId),
    filter === 'all' ? undefined : eq(payments.status, filter),
  );
  // Looked up inside the database, because its times are finer than JavaScript's. Another shop's
  // payment is not found, which gives an empty page.
  const older =
    cursor &&
    sql`(${payments.createdAt}, ${payments.id}) < (
      select created_at, id from payments where id = ${cursor} and shop_id = ${shopId})`;

  // One more than we need, to learn if there is another page.
  const rows = await db
    .select(columns)
    .from(payments)
    .where(and(wanted, older || undefined))
    .orderBy(desc(payments.createdAt), desc(payments.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE).map(toPayment);
  const newest = page[0];
  const oldest = page.at(-1);
  if (!newest || !oldest) return { payments: [], days: [], nextCursor: null };

  const day = sql<string>`(${payments.createdAt} at time zone 'Africa/Lagos')::date::text`;
  const days = await db
    .select({ day, totalKobo: total })
    .from(payments)
    .where(
      and(
        wanted,
        sql`${payments.createdAt} >= ${startOf(sql`${lagosDay(oldest.landedAt)}::date`)}`,
        sql`${payments.createdAt} < ${startOf(sql`${lagosDay(newest.landedAt)}::date + 1`)}`,
      ),
    )
    // By position: the day is the first column.
    .groupBy(sql`1`)
    .orderBy(sql`1 desc`);

  return { payments: page, days, nextCursor: rows.length > PAGE ? oldest.id : null };
}

export async function findPayment(
  pool: Pool,
  shopId: string,
  id: string,
): Promise<Payment | undefined> {
  const [row] = await drizzle(pool)
    .select(columns)
    .from(payments)
    .where(and(eq(payments.id, id), eq(payments.shopId, shopId)));
  return row && toPayment(row);
}

export async function receivedToday(pool: Pool, shopId: string): Promise<Balance['today']> {
  const today = startOf(sql`(now() at time zone 'Africa/Lagos')::date`);
  const [row] = await drizzle(pool)
    .select({ totalKobo: total, count: count() })
    .from(payments)
    .where(and(eq(payments.shopId, shopId), gte(payments.createdAt, today)));
  return row ?? { totalKobo: 0, count: 0 };
}
