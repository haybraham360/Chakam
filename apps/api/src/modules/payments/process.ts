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
import type { ReceivedPayment, WebhookProviders } from '../../providers/types';
import { chooseSale } from '../sales/rules';
import { addPayment, lockOpenSales } from '../sales/sales';

type Outcome = Pick<typeof providerEvents.$inferInsert, 'status' | 'note'>;
type NewPayment = { id: string; shopId: string; amountKobo: number; saleId?: string };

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
  const payment = await withTransaction(pool, async (tx) => {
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

    const { payment, ...outcome }: Outcome & { payment?: NewPayment } =
      message.kind === 'payment_received'
        ? await recordPayment(tx, db, event.provider, message.payment)
        : { status: 'ignored' };
    await db
      .update(providerEvents)
      .set({ ...outcome, processedAt: new Date() })
      .where(eq(providerEvents.id, eventId));
    return payment;
  });
  if (!payment) return;

  // Out here, because the money is only certain once the transaction has committed. Told any
  // earlier, a phone could show money that was then rolled back.
  const { id: paymentId, shopId, amountKobo, saleId } = payment;
  await announce(shopId, { type: 'payment.received', paymentId, amountKobo });
  if (saleId) await announce(shopId, { type: 'sale.updated', saleId });
}

async function recordPayment(
  tx: Tx,
  db: NodePgDatabase,
  provider: string,
  { accountNumber, ...payment }: ReceivedPayment,
): Promise<Outcome & { payment?: NewPayment }> {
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

  const choice = chooseSale(payment.amountKobo, openSales, new Date());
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
    payment: { id: saved.id, shopId, amountKobo: payment.amountKobo, saleId: sale?.id },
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
