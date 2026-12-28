import type { LiveMessage } from '@chakam/shared';
import { and, asc, eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

import { payments, providerEvents, virtualAccounts } from '../../db/schema';
import { withTransaction, type Tx } from '../../db/transaction';
import { causeOf } from '../../errors';
import { getAccounts } from '../../ledger/accounts';
import { paymentReceived } from '../../ledger/movements';
import { postTransaction } from '../../ledger/postTransaction';
import type { Announce } from './live';
import type { ProviderEvent, ReceivedPayment, WebhookProviders } from '../../providers/types';
import { chooseSale } from '../sales/rules';
import { addPayment, lockOpenSales } from '../sales/sales';
import { settleWithdrawal } from '../withdrawals/withdrawals';

type Outcome = Pick<typeof providerEvents.$inferInsert, 'status' | 'note'>;
/** What to tell which shop, once it is saved. */
type News = { shopId: string; messages: LiveMessage[] };

/**
 * Turns one saved event into money. Everything happens in one database transaction, so a crash at
 * any point leaves the event as `received`, with nothing half saved.
 */
export async function processEvent(
  pool: Pool,
  providers: WebhookProviders,
  eventId: string,
  announce: Announce,
) {
  const news = await withTransaction(pool, async (tx) => {
    const db = drizzle(tx);
    // Take the event. If another worker has it, or it is finished, there is nothing to do.
    const [event] = await db
      .select()
      .from(providerEvents)
      .where(and(eq(providerEvents.id, eventId), eq(providerEvents.status, 'received')))
      .for('update', { skipLocked: true });
    if (!event) return undefined;

    const provider = providers[event.provider];
    if (!provider) throw new Error(`No provider called ${event.provider}`);
    const message = provider.readWebhook(Buffer.from(event.rawBody, 'utf8'));

    const { news, ...outcome } = await record(tx, db, event.provider, message);
    await db
      .update(providerEvents)
      .set({ ...outcome, processedAt: new Date() })
      .where(eq(providerEvents.id, eventId));
    return news;
  });
  if (!news) return;

  // Out here, because the money is only certain once the transaction has committed. Told any
  // earlier, a phone could show money that was then rolled back.
  for (const message of news.messages) await announce(news.shopId, message);
}

async function record(
  tx: Tx,
  db: NodePgDatabase,
  provider: string,
  message: ProviderEvent,
): Promise<Outcome & { news?: News }> {
  if (message.kind === 'payment_received') return recordPayment(tx, db, provider, message.payment);
  if (message.kind === 'other') return { status: 'ignored' };

  const settled = await settleWithdrawal(tx, message.reference, message.result);
  if (settled.kind === 'changed') {
    const { id: withdrawalId, shopId } = settled;
    return {
      status: 'done',
      news: { shopId, messages: [{ type: 'withdrawal.updated', withdrawalId }] },
    };
  }
  // The second of a webhook and a status check. It has nothing left to do.
  if (settled.kind === 'unchanged') return { status: 'done' };
  return {
    status: 'needs_review',
    note: settled.kind === 'unknown' ? 'unknown_withdrawal' : 'conflicting_result',
  };
}

async function recordPayment(
  tx: Tx,
  db: NodePgDatabase,
  provider: string,
  { accountNumber, ...payment }: ReceivedPayment,
): Promise<Outcome & { news?: News }> {
  const [account] = await db
    .select({ shopId: virtualAccounts.shopId })
    .from(virtualAccounts)
    .where(eq(virtualAccounts.accountNumber, accountNumber));
  // Never drop money silently. A person must find out whose it is.
  if (!account) return { status: 'needs_review', note: 'unknown_account' };
  const { shopId } = account;
  // Before anything else, so another payment landing now waits for this one to finish.
  const openSales = await lockOpenSales(db, shopId);

  const [saved] = await db
    .insert(payments)
    .values({ ...payment, shopId, provider })
    .onConflictDoNothing()
    .returning({ id: payments.id });

  if (!saved) {
    const [existing] = await db
      .select({ shopId: payments.shopId, amountKobo: payments.amountKobo })
      .from(payments)
      .where(and(eq(payments.provider, provider), eq(payments.providerRef, payment.providerRef)));
    const same = existing?.shopId === shopId && existing.amountKobo === payment.amountKobo;
    return same ? { status: 'done' } : { status: 'needs_review', note: 'reference_reused' };
  }

  const choice = chooseSale(payment.amountKobo, openSales, payment.paidAt, new Date());
  const sale =
    choice.kind === 'match' ? openSales.find(({ id }) => id === choice.saleId) : undefined;
  if (sale) await addPayment(db, sale, { id: saved.id, amountKobo: payment.amountKobo }, null);

  // The money is the shop's whether we know the sale or not, so the ledger never hears about sales.
  await postTransaction(tx, {
    ...paymentReceived(await getAccounts(tx, shopId), payment.amountKobo),
    // References are only unique for each provider.
    reference: `${provider}:${payment.providerRef}`,
  });
  return {
    status: 'done',
    news: {
      shopId,
      messages: [
        { type: 'payment.received', paymentId: saved.id, amountKobo: payment.amountKobo },
        ...(sale ? [{ type: 'sale.updated' as const, saleId: sale.id }] : []),
      ],
    },
  };
}

/** The sweeper. Runs every minute and finishes anything that was saved but never processed. */
export async function processWaitingEvents(
  pool: Pool,
  providers: WebhookProviders,
  log: FastifyBaseLogger,
  announce: Announce,
) {
  const waiting = await drizzle(pool)
    .select({ id: providerEvents.id })
    .from(providerEvents)
    .where(eq(providerEvents.status, 'received'))
    .orderBy(asc(providerEvents.receivedAt))
    .limit(500);
  for (const { id } of waiting) {
    try {
      await processEvent(pool, providers, id, announce);
    } catch (error) {
      log.error({ err: causeOf(error), eventId: id }, 'Could not process an event yet');
    }
  }
}
