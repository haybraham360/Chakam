import {
  addDays,
  lagosDay,
  reconcileResults,
  type LedgerChecks,
  type ReconcileItem,
  type ReconcileResult,
  type ReconcileRun,
} from '@chakam/shared';
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

import { startOfDay } from '../../db/days';
import {
  admins,
  auditLog,
  payments,
  providerEvents,
  reconciliationItems,
  reconciliationRuns,
  shops,
  virtualAccounts,
  withdrawals,
} from '../../db/schema';
import { withTransaction } from '../../db/transaction';
import { ApiError } from '../../errors';
import { checkLedger, receivedInLedger } from '../../ledger/checks';
import type { BooksProvider, WebhookProvider } from '../../providers/types';
import type { Announce } from '../payments/live';
import { processEvent } from '../payments/process';
import { compare } from './compare';

const MATCHES_SHOWN = 200;

/** The provider whose list we compare with ours, and the name its payments are saved under. */
export type Books = { name: string; provider: BooksProvider & WebhookProvider };

/** Compares one finished day and saves the result. It never changes a payment or a balance. */
export async function reconcile(
  pool: Pool,
  { name, provider }: Books,
  day: string,
  adminId: string | null,
): Promise<ReconcileRun> {
  // Today is still moving, so a payment landing between the two lists would look like a problem.
  if (day >= lagosDay(Date.now())) {
    throw new ApiError(400, 'day_not_over', 'That day is not over yet. Check it tomorrow.');
  }
  const received = await provider.listReceived(day);

  const { items, ledger } = await withTransaction(pool, async (tx) => {
    // Every number below comes from the same moment, even while payments keep landing.
    await tx.query('set transaction isolation level repeatable read, read only');
    const db = drizzle(tx);
    const rows = await db
      .select({
        reference: payments.providerRef,
        amountKobo: payments.amountKobo,
        shop: shops.name,
      })
      .from(payments)
      .innerJoin(shops, eq(shops.id, payments.shopId))
      .where(
        and(
          eq(payments.provider, name),
          gte(payments.paidAt, startOfDay(day)),
          lt(payments.paidAt, startOfDay(day, 1)),
        ),
      );
    const owners = await db
      .select({ number: virtualAccounts.accountNumber, shop: shops.name })
      .from(virtualAccounts)
      .innerJoin(shops, eq(shops.id, virtualAccounts.shopId))
      .where(
        inArray(virtualAccounts.accountNumber, [...new Set(received.map((p) => p.accountNumber))]),
      );
    const shopFor = new Map(owners.map(({ number, shop }) => [number, shop]));
    // The amount comes from the ledger, not the payment's row, so a payment whose money was never
    // posted shows up as a difference.
    const posted = await receivedInLedger(
      tx,
      rows.map(({ reference }) => `${name}:${reference}`),
    );
    const [unfinished] = await db
      .select({ kobo: sql`coalesce(sum(${withdrawals.amountKobo}), 0)`.mapWith(Number) })
      .from(withdrawals)
      .where(inArray(withdrawals.status, ['created', 'processing']));

    return {
      items: compare(
        received.map(({ providerRef, amountKobo, accountNumber }) => ({
          reference: providerRef,
          amountKobo,
          shop: shopFor.get(accountNumber) ?? null,
        })),
        rows.map((row) => ({ ...row, amountKobo: posted.get(`${name}:${row.reference}`) ?? 0 })),
      ),
      ledger: { ...(await checkLedger(tx)), unfinishedKobo: unfinished?.kobo ?? 0 },
    };
  });

  await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    const [run] = await db
      .insert(reconciliationRuns)
      .values({ day, provider: name, adminId, ledger })
      .returning({ id: reconciliationRuns.id });
    if (!run) throw new Error('The run was not saved');
    // In batches, because one statement can only carry so many values.
    for (let start = 0; start < items.length; start += 1000) {
      await db
        .insert(reconciliationItems)
        .values(items.slice(start, start + 1000).map((item) => ({ ...item, runId: run.id })));
    }
    if (adminId) {
      await db.insert(auditLog).values({ adminId, action: 'reconciliation_run', about: day });
    }
  });

  const run = await latestRun(pool, day);
  if (!run) throw new Error('The run disappeared');
  return run;
}

export async function latestRun(pool: Pool, day: string): Promise<ReconcileRun | null> {
  const db = drizzle(pool);
  const [run] = await db
    .select({
      id: reconciliationRuns.id,
      day: reconciliationRuns.day,
      ranAt: reconciliationRuns.createdAt,
      ranBy: admins.username,
      ledger: reconciliationRuns.ledger,
    })
    .from(reconciliationRuns)
    .leftJoin(admins, eq(admins.id, reconciliationRuns.adminId))
    .where(eq(reconciliationRuns.day, day))
    .orderBy(desc(reconciliationRuns.createdAt))
    .limit(1);
  if (!run) return null;

  const totals = await db
    .select({
      result: reconciliationItems.result,
      count: sql`count(*)`.mapWith(Number),
      providerKobo: sql`coalesce(sum(${reconciliationItems.providerKobo}), 0)`.mapWith(Number),
      ledgerKobo: sql`coalesce(sum(${reconciliationItems.ledgerKobo}), 0)`.mapWith(Number),
    })
    .from(reconciliationItems)
    .where(eq(reconciliationItems.runId, run.id))
    .groupBy(reconciliationItems.result);
  const of = (result: ReconcileResult) => totals.find((total) => total.result === result);
  const sum = (side: 'providerKobo' | 'ledgerKobo') =>
    totals.reduce((total, row) => total + row[side], 0);

  return {
    ...run,
    ranAt: run.ranAt.toISOString(),
    counts: Object.fromEntries(
      reconcileResults.map((result) => [result, of(result)?.count ?? 0]),
    ) as ReconcileRun['counts'],
    providerKobo: sum('providerKobo'),
    ledgerKobo: sum('ledgerKobo'),
    missingInOursKobo: of('missing_in_ours')?.providerKobo ?? 0,
    missingAtProviderKobo: of('missing_at_provider')?.ledgerKobo ?? 0,
    items: [
      ...(await itemsWhere(db, run.id, ne(reconciliationItems.result, 'match'))),
      ...(await itemsWhere(db, run.id, eq(reconciliationItems.result, 'match'), MATCHES_SHOWN)),
    ],
  };
}

async function itemsWhere(
  db: NodePgDatabase,
  runId: string,
  which: ReturnType<typeof eq>,
  limit = 10_000,
): Promise<ReconcileItem[]> {
  const { reference, providerKobo, ledgerKobo, result, shop } = reconciliationItems;
  return db
    .select({ reference, providerKobo, ledgerKobo, result, shop })
    .from(reconciliationItems)
    .where(and(eq(reconciliationItems.runId, runId), which))
    .orderBy(asc(reference))
    .limit(limit);
}

type RecoverOptions = { pool: Pool; books: Books; announce: Announce };

/**
 * Brings back a payment whose webhook got lost. We ask the provider for the same event again and
 * put it through the same door as every webhook, so all the usual guards apply. If the lost one
 * turns up later, it is a repeat and changes nothing.
 */
export async function recoverPayment(
  { pool, books: { name, provider }, announce }: RecoverOptions,
  day: string,
  reference: string,
  adminId: string,
): Promise<ReconcileRun> {
  const rawBody = await provider.findPayment(reference);
  if (!rawBody) {
    throw new ApiError(404, 'not_found', 'The provider does not know this payment either.');
  }
  const { key: eventKey } = provider.readWebhook(rawBody);
  const db = drizzle(pool);
  const thisEvent = and(eq(providerEvents.provider, name), eq(providerEvents.eventKey, eventKey));
  await db
    .insert(providerEvents)
    .values({ provider: name, eventKey, rawBody: rawBody.toString('utf8') })
    .onConflictDoNothing();
  const [event] = await db.select({ id: providerEvents.id }).from(providerEvents).where(thisEvent);
  if (!event) throw new Error('The event was not saved');
  await processEvent(pool, { [name]: provider }, event.id, announce);
  // If a second click or the job runner already had it, that one was skipped. This waits for theirs
  // to finish, so we never say it failed while it is being added.
  await db
    .select({ id: providerEvents.id })
    .from(providerEvents)
    .where(eq(providerEvents.id, event.id))
    .for('share');

  const [saved] = await db
    .select({ shopId: payments.shopId, amountKobo: payments.amountKobo })
    .from(payments)
    .where(and(eq(payments.provider, name), eq(payments.providerRef, reference)));
  if (!saved) {
    throw new ApiError(
      409,
      'cannot_recover',
      'This one cannot be added by itself. A person must find out whose account it was for.',
    );
  }
  await db
    .insert(auditLog)
    .values({ ...saved, adminId, action: 'payment_recovered', about: reference });
  return reconcile(pool, { name, provider }, day, adminId);
}

/** Runs at 2:00 AM in Lagos for the day before, and again soon after in case the first one failed. */
export async function reconcileYesterday(pool: Pool, books: Books, log: FastifyBaseLogger) {
  const day = addDays(lagosDay(Date.now()), -1);
  const [done] = await drizzle(pool)
    .select({ id: reconciliationRuns.id })
    .from(reconciliationRuns)
    .where(and(eq(reconciliationRuns.day, day), isNull(reconciliationRuns.adminId)))
    .limit(1);
  if (done) return;
  const { counts, ledger } = await reconcile(pool, books, day, null);
  const { match, ...problems } = counts;
  if (Object.values(problems).some(Boolean) || !isSound(ledger)) {
    log.error({ day, problems, ledger }, 'The books need attention');
  } else {
    log.info({ day, match }, 'The books agree');
  }
}

export const isSound = (ledger: LedgerChecks) =>
  ledger.debitsKobo === ledger.creditsKobo &&
  ledger.wrongBalances === 0 &&
  ledger.inTransitKobo === ledger.unfinishedKobo;
