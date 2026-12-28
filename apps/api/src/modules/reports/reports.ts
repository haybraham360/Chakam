import { firstName, formatNaira, type Activity, type DailyReport } from '@chakam/shared';
import { and, count, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import { startOfDay } from '../../db/days';
import { auditLog, payments, sales, users } from '../../db/schema';

const PAGE = 30;

/**
 * One query, so every number comes from the same moment. With several, a payment landing between
 * them would make the parts disagree with the total.
 */
export async function dailyReport(pool: Pool, shopId: string, day: string): Promise<DailyReport> {
  const rows = await drizzle(pool)
    .select({
      status: payments.status,
      personId: users.id,
      name: users.name,
      kobo: sql`sum(${payments.amountKobo})`.mapWith(Number),
      count: count(),
    })
    .from(payments)
    .leftJoin(sales, eq(sales.id, payments.saleId))
    .leftJoin(users, eq(users.id, sales.startedBy))
    .where(
      and(
        eq(payments.shopId, shopId),
        gte(payments.createdAt, startOfDay(day)),
        lt(payments.createdAt, startOfDay(day, 1)),
      ),
    )
    .groupBy(payments.status, users.id, users.name);

  const sum = (some: typeof rows) => some.reduce((total, row) => total + row.kobo, 0);
  const withStatus = (status: string) => sum(rows.filter((row) => row.status === status));

  const people = new Map<string, DailyReport['people'][number]>();
  for (const { personId: id, name, kobo } of rows) {
    if (!id) continue;
    const before = people.get(id)?.totalKobo ?? 0;
    people.set(id, { id, name: name ?? 'Staff', totalKobo: before + kobo });
  }
  return {
    day,
    totalKobo: sum(rows),
    count: rows.reduce((total, row) => total + row.count, 0),
    matchedKobo: withStatus('paid'),
    partPaidKobo: withStatus('part_paid'),
    notMatchedKobo: withStatus('not_matched'),
    people: [...people.values()].sort((a, b) => b.totalKobo - a.totalKobo),
  };
}

type Entry = {
  action: (typeof auditLog.$inferSelect)['action'];
  who: string | null;
  about: string | null;
  sale: number | null;
  amountKobo: number | null;
};

/** The audit log in plain words. */
export function describe({ action, who, about, sale, amountKobo }: Entry): string {
  const person = who ? firstName(who) : 'Someone';
  const money = formatNaira(amountKobo ?? 0);
  switch (action) {
    case 'shop_created':
      return `${person} opened the shop`;
    case 'account_opened':
      return 'Your account number was created';
    case 'sale_cancelled':
      return `${person} cancelled sale #${sale} for ${money}`;
    case 'sale_part_accepted':
      return `${person} accepted ${money} for sale #${sale}`;
    case 'payment_matched':
      return `${person} matched ${money} to sale #${sale}`;
    case 'bank_account_changed':
      return `${person} changed the bank account to ${about ?? 'a new one'}`;
    case 'withdrawal_requested':
      return `${person} withdrew ${money}`;
    case 'evening_payout_sent':
      return `${money} was sent by the evening payout`;
    case 'evening_payout_on':
      return `${person} turned on the evening payout`;
    case 'evening_payout_off':
      return `${person} turned off the evening payout`;
    case 'staff_invited':
      return `${person} invited ${about}`;
    case 'invite_cancelled':
      return `${person} cancelled the invite for ${about}`;
    case 'staff_joined':
      return `${person} joined the shop`;
    case 'payment_recovered':
      return `Chakam added a payment of ${money} that had been missed`;
    // These are saved without a shop, so no shop sees them.
    case 'admin_signed_in':
      return 'An admin signed in';
    case 'reconciliation_run':
      return `The books for ${about} were checked`;
    case 'flag_reviewed':
      return 'An admin reviewed a flag';
    case 'staff_removed':
      return `${person} removed ${about ?? 'someone'} from the shop`;
  }
}

export async function listActivity(
  pool: Pool,
  shopId: string,
  before: number | undefined,
): Promise<Activity> {
  const rows = await drizzle(pool)
    .select({
      id: auditLog.id,
      at: auditLog.createdAt,
      action: auditLog.action,
      about: auditLog.about,
      amountKobo: auditLog.amountKobo,
      who: users.name,
      sale: sales.number,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.userId))
    .leftJoin(sales, eq(sales.id, auditLog.saleId))
    .where(and(eq(auditLog.shopId, shopId), before ? lt(auditLog.id, before) : undefined))
    .orderBy(desc(auditLog.id))
    .limit(PAGE + 1);
  const page = rows.slice(0, PAGE);
  return {
    items: page.map(({ id, at, ...entry }) => ({
      id,
      sentence: describe(entry),
      at: at.toISOString(),
    })),
    nextCursor: rows.length > PAGE ? (page.at(-1)?.id ?? null) : null,
  };
}
