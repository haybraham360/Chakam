import {
  PAID_EARLY_MINUTES,
  firstName,
  type newSaleSchema,
  type Sale,
  type SaleStatus,
} from '@chakam/shared';
import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import type { z } from 'zod';

import { once } from '../../db/idempotency';
import { auditLog, payments, sales, shops, users } from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { ApiError } from '../../errors';
import type { Announce } from '../payments/live';
import { paymentsWhere } from '../payments/payments';
import { canChange, statusAfter, type OpenSale } from './rules';

/** Who is asking, and for which shop. */
type Member = { userId: string; shopId: string };

const OPEN = ['waiting', 'part_paid'] as const;
const isOpen = inArray(sales.status, OPEN);

/** Added up from the payments each time, so it can never disagree with them. */
const receivedKobo = sql<number>`(
  select coalesce(sum(p.amount_kobo), 0) from payments p where p.sale_id = sales.id
)`.mapWith(Number);

const notFound = () => new ApiError(404, 'not_found', 'We can’t find that.');

// ---- Reading

function selectSales(db: NodePgDatabase, where: SQL | undefined) {
  return db
    .select({
      id: sales.id,
      number: sales.number,
      amountKobo: sales.amountKobo,
      receivedKobo,
      note: sales.note,
      status: sales.status,
      startedBy: users.name,
      startedAt: sales.createdAt,
    })
    .from(sales)
    .innerJoin(users, eq(users.id, sales.startedBy))
    .where(where)
    .orderBy(desc(sales.number))
    .limit(100);
}

const toSale = <Row extends { startedAt: Date }>(row: Row) => ({
  ...row,
  startedAt: row.startedAt.toISOString(),
});

export async function listOpenSales(pool: Pool, shopId: string) {
  const rows = await selectSales(drizzle(pool), and(eq(sales.shopId, shopId), isOpen));
  return rows.map(toSale);
}

export async function findSale(db: NodePgDatabase, shopId: string, id: string): Promise<Sale> {
  const [row] = await selectSales(db, and(eq(sales.id, id), eq(sales.shopId, shopId)));
  if (!row) throw notFound();
  const stillOpen = row.status === 'waiting' || row.status === 'part_paid';
  return {
    ...toSale(row),
    payments: await paymentsWhere(db, eq(payments.saleId, id)),
    possiblePayments: stillOpen
      ? await paymentsWhere(
          db,
          and(
            eq(payments.shopId, shopId),
            eq(payments.status, 'not_matched'),
            eq(payments.amountKobo, row.amountKobo - row.receivedKobo),
            gte(payments.createdAt, sql`(select created_at from sales where id = ${id})`),
            gte(
              payments.paidAt,
              sql`(select created_at - make_interval(mins => ${PAID_EARLY_MINUTES}::int) from sales where id = ${id})`,
            ),
          ),
        )
      : [],
  };
}

// ---- Starting

export async function startSale(
  pool: Pool,
  { userId, shopId }: Member,
  key: string,
  input: z.output<typeof newSaleSchema>,
): Promise<Sale> {
  return withTransaction(pool, (tx) =>
    once(tx, { userId, key, action: 'start_sale', input }, async () => {
      const db = drizzle(tx);
      // Updating the shop's row makes sales started together queue here, so no number is used
      // twice. If this fails, the count goes back too, so none is skipped.
      const [shop] = await db
        .update(shops)
        .set({ lastSaleNumber: sql`${shops.lastSaleNumber} + 1` })
        .where(eq(shops.id, shopId))
        .returning({ number: shops.lastSaleNumber });
      if (!shop) throw notFound();
      const [sale] = await db
        .insert(sales)
        .values({ ...input, shopId, number: shop.number, startedBy: userId })
        .returning({ id: sales.id });
      if (!sale) throw new Error('The sale was not saved');
      return findSale(db, shopId, sale.id);
    }),
  );
}

// ---- Money arriving
//
// Everything that changes a sale locks the sale first and the payment second. Always in that order,
// so two requests can never each hold what the other is waiting for.

async function received(db: NodePgDatabase, saleIds: string[]) {
  // Its own statement, after the lock. It must see payments saved by whoever held the lock before.
  const rows = await db
    .select({ id: sales.id, receivedKobo })
    .from(sales)
    .where(inArray(sales.id, saleIds));
  return new Map(rows.map((row) => [row.id, row.receivedKobo]));
}

/** Two payments landing together wait for each other here, so they cannot take the same sale. */
export async function lockOpenSales(db: NodePgDatabase, shopId: string): Promise<OpenSale[]> {
  const rows = await db
    .select({
      id: sales.id,
      status: sales.status,
      amountKobo: sales.amountKobo,
      createdAt: sales.createdAt,
    })
    .from(sales)
    .where(and(eq(sales.shopId, shopId), isOpen))
    .orderBy(asc(sales.id))
    .for('update');
  if (rows.length === 0) return [];
  const totals = await received(
    db,
    rows.map(({ id }) => id),
  );
  return rows.map((row) => ({
    ...row,
    status: row.status as OpenSale['status'],
    receivedKobo: totals.get(row.id) ?? 0,
  }));
}

async function lockSale(db: NodePgDatabase, shopId: string, id: string) {
  const [sale] = await db
    .select()
    .from(sales)
    .where(and(eq(sales.id, id), eq(sales.shopId, shopId)))
    .for('update');
  if (!sale) throw notFound();
  const totals = await received(db, [id]);
  return { ...sale, receivedKobo: totals.get(id) ?? 0 };
}

const closedMessages: Record<SaleStatus, string> = {
  waiting: 'Nothing has been paid for this sale yet.',
  part_paid: 'Money has already come in for this sale.',
  paid: 'This sale is already paid.',
  accepted_short: 'This sale is already closed.',
  cancelled: 'This sale was cancelled.',
  expired: 'This sale has expired.',
};

/** Its payments always follow the sale, so the two never tell different stories. */
async function changeStatus(
  db: NodePgDatabase,
  sale: { id: string; status: SaleStatus },
  to: SaleStatus,
) {
  if (!canChange(sale.status, to)) {
    throw new ApiError(409, 'sale_closed', closedMessages[sale.status]);
  }
  await db.update(sales).set({ status: to }).where(eq(sales.id, sale.id));
  await db
    .update(payments)
    .set(
      to === 'cancelled' || to === 'expired'
        ? { status: 'not_matched', saleId: null, matchedBy: null }
        : { status: to === 'part_paid' ? 'part_paid' : 'paid' },
    )
    .where(eq(payments.saleId, sale.id));
}

/** Both must be locked already. `matchedBy` is empty when Chakam matched it by itself. */
export async function addPayment(
  db: NodePgDatabase,
  sale: { id: string; status: SaleStatus; amountKobo: number; receivedKobo: number },
  payment: { id: string; amountKobo: number },
  matchedBy: string | null,
) {
  await db.update(payments).set({ saleId: sale.id, matchedBy }).where(eq(payments.id, payment.id));
  await changeStatus(
    db,
    sale,
    statusAfter(sale.amountKobo, sale.receivedKobo + payment.amountKobo),
  );
}

export async function matchPayment(
  pool: Pool,
  { userId, shopId }: Member,
  { paymentId, saleId }: { paymentId: string; saleId: string },
): Promise<Sale> {
  return withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const sale = await lockSale(db, shopId, saleId);
    const [payment] = await db
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.shopId, shopId)))
      .for('update');
    if (!payment) throw notFound();

    // A repeat of a request that already worked is fine.
    if (payment.saleId !== saleId) {
      if (payment.saleId) throw await alreadyMatched(db, payment.saleId, payment.matchedBy);
      await addPayment(db, sale, payment, userId);
      await db.insert(auditLog).values({
        shopId,
        userId,
        action: 'payment_matched',
        saleId,
        amountKobo: payment.amountKobo,
      });
    }
    return findSale(db, shopId, saleId);
  });
}

async function alreadyMatched(db: NodePgDatabase, saleId: string, matchedBy: string | null) {
  const [sale] = await db.select({ number: sales.number }).from(sales).where(eq(sales.id, saleId));
  const [person] = matchedBy
    ? await db.select({ name: users.name }).from(users).where(eq(users.id, matchedBy))
    : [];
  return new ApiError(
    409,
    'already_matched',
    person?.name
      ? `${firstName(person.name)} already matched this.`
      : `This payment is already matched to sale #${sale?.number}.`,
  );
}

// ---- Closing

const closings = {
  cancelled: 'sale_cancelled',
  accepted_short: 'sale_part_accepted',
} as const;

export async function closeSale(
  pool: Pool,
  { userId, shopId }: Member,
  id: string,
  to: keyof typeof closings,
): Promise<Sale> {
  return withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const sale = await lockSale(db, shopId, id);
    // A repeat of a request that already worked is fine.
    if (sale.status !== to) {
      await changeStatus(db, sale, to);
      await db.insert(auditLog).values({
        shopId,
        userId,
        action: closings[to],
        saleId: id,
        amountKobo: to === 'cancelled' ? sale.amountKobo : sale.receivedKobo,
      });
    }
    return findSale(db, shopId, id);
  });
}

/** Runs every minute. An open sale lasts 24 hours. Any money it had becomes not matched. */
export async function expireSales(pool: Pool, announce: Announce) {
  const expired = await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const old = await db
      .select({ id: sales.id, shopId: sales.shopId, status: sales.status })
      .from(sales)
      .where(and(isOpen, lt(sales.createdAt, sql`now() - interval '24 hours'`)))
      .orderBy(asc(sales.id))
      .limit(500)
      .for('update', { skipLocked: true });
    for (const sale of old) await changeStatus(db, sale, 'expired');
    return old;
  });
  for (const { id, shopId } of expired) {
    await announce(shopId, { type: 'sale.updated', saleId: id });
  }
}
