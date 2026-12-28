import { randomInt, randomUUID } from 'node:crypto';

import { and, asc, eq, gt, gte, lt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { z } from 'zod';

import { startOfDay } from '../db/days';
import { simulatorAccounts, simulatorPayments, simulatorPayouts } from '../db/schema';
import { signWebhook, verifySignature } from './signature';
import type {
  AccountProvider,
  BooksProvider,
  PayoutAnswer,
  PayoutProvider,
  ProviderEvent,
  WebhookProvider,
} from './types';

const SIGNATURE_HEADER = 'simulator-signature';

const envelopeSchema = z.object({ id: z.string().min(1), type: z.string() });
const paymentSchema = z.object({
  reference: z.string().min(1),
  accountNumber: z.string().min(1),
  amountKobo: z.int().positive(),
  senderName: z.string(),
  senderBank: z.string(),
  paidAt: z.coerce.date(),
});

const transferSchema = z.object({ reference: z.string().min(1), reason: z.string().optional() });
const transfers = {
  'transfer.success': 'success',
  'transfer.failed': 'failed',
  'transfer.reversed': 'reversed',
} as const;

/** The five ways a payout can go. */
export const payoutModes = ['success', 'failed', 'reversed', 'no_answer', 'webhook_first'] as const;
export type PayoutMode = (typeof payoutModes)[number];

type Webhook = { body: Buffer; headers: Record<string, string> };

export type SimulatedPayment = z.input<typeof paymentSchema>;

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A pretend payment provider. It keeps its own records, as a real one would. */
export class Simulator implements AccountProvider, PayoutProvider, WebhookProvider, BooksProvider {
  /** Set to false to act like a provider that is down. */
  available = true;
  /** How the next payouts will go. */
  payouts: PayoutMode = 'success';
  /** How long a payout takes to arrive, and then to be sent back. */
  payoutMs = 10_000;
  /** Sends a webhook to our API. Set by the app, because it knows its own address. */
  deliver: (webhook: Webhook) => Promise<unknown> = async () => {};
  private readonly timers = new Set<NodeJS.Timeout>();

  constructor(
    private readonly pool: Pool,
    private readonly webhookSecret: string,
  ) {}

  async createAccount({ shopId }: { shopId: string }) {
    if (!this.available) throw new Error('The simulator is turned off');
    const db = drizzle(this.pool);

    // Two unique columns do the work: one account for each shop, and no number used twice.
    // If the random number is taken, nothing is inserted and we try another.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const accountNumber = `90${String(randomInt(100_000_000)).padStart(8, '0')}`;
      await db.insert(simulatorAccounts).values({ shopId, accountNumber }).onConflictDoNothing();
      const [account] = await db
        .select()
        .from(simulatorAccounts)
        .where(eq(simulatorAccounts.shopId, shopId));
      if (account) {
        return {
          accountNumber: account.accountNumber,
          bankName: 'Test Bank',
          providerRef: `sim_${shopId}`,
        };
      }
    }
    throw new Error('The simulator could not find a free account number');
  }

  async createRecipient() {
    if (!this.available) throw new Error('The simulator is turned off');
    return { recipientRef: `sim_recipient_${randomUUID()}` };
  }

  async sendPayout(payout: { reference: string; amountKobo: number; recipientRef: string }) {
    if (!this.available) throw new Error('The simulator is turned off');
    const mode = this.payouts;
    const due = Date.now() + (mode === 'webhook_first' ? 0 : this.payoutMs);
    // The reference is the primary key, so a repeat changes nothing and pays nothing.
    const [added] = await drizzle(this.pool)
      .insert(simulatorPayouts)
      .values({
        ...payout,
        result: mode === 'failed' ? 'failed' : 'success',
        dueAt: new Date(due),
        reversesAt: mode === 'reversed' ? new Date(due + this.payoutMs) : null,
      })
      .onConflictDoNothing()
      .returning();

    if (added) {
      const { reference } = payout;
      // It has the payout and will pay it, but we never hear so.
      if (mode === 'no_answer') throw new Error('The simulator did not answer');
      if (mode === 'webhook_first') await this.tellPayout(reference);
      else this.later(this.payoutMs, () => this.tellPayout(reference));
      if (mode === 'reversed') this.later(2 * this.payoutMs, () => this.tellPayout(reference));
    }
    const answer = await this.checkPayout(payout.reference);
    if (answer.status === 'not_found') throw new Error('The simulator lost a payout');
    return answer;
  }

  /** Worked out from the clock, so it is still right after a restart. */
  async checkPayout(reference: string): Promise<PayoutAnswer | { status: 'not_found' }> {
    if (!this.available) throw new Error('The simulator is turned off');
    const [payout] = await drizzle(this.pool)
      .select()
      .from(simulatorPayouts)
      .where(eq(simulatorPayouts.reference, reference));
    if (!payout) return { status: 'not_found' };
    const now = new Date();
    if (payout.dueAt > now) return { status: 'pending' };
    if (payout.result === 'failed') return { status: 'failed', reason: 'Bank not responding' };
    if (payout.reversesAt && payout.reversesAt <= now) {
      return { status: 'reversed', reason: 'Bank sent it back' };
    }
    return { status: 'success' };
  }

  /** Makes a payout that is still on its way fail now. */
  async rejectPayout(reference: string) {
    const now = new Date();
    const [rejected] = await drizzle(this.pool)
      .update(simulatorPayouts)
      .set({ result: 'failed', dueAt: now, reversesAt: null })
      .where(and(eq(simulatorPayouts.reference, reference), gt(simulatorPayouts.dueAt, now)))
      .returning();
    if (rejected) await this.tellPayout(reference);
  }

  /** Sends the webhook for how a payout stands now. */
  async tellPayout(reference: string) {
    const { status, reason } = { reason: undefined, ...(await this.checkPayout(reference)) };
    if (status === 'pending' || status === 'not_found') return;
    await this.deliver(
      this.webhook({
        id: `evt_${reference}_${status}`,
        type: `transfer.${status}`,
        data: { reference, reason },
      }),
    );
  }

  private later(ms: number, work: () => Promise<unknown>) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      // A lost webhook is normal life. Our status checks are there for it.
      work().catch(() => {});
    }, ms + 50);
    this.timers.add(timer);
  }

  stop() {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers.clear();
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>) {
    return verifySignature(rawBody, headers[SIGNATURE_HEADER], this.webhookSecret, nowSeconds());
  }

  readWebhook(rawBody: Buffer): ProviderEvent {
    const json: unknown = JSON.parse(rawBody.toString('utf8'));
    const { id: key, type } = envelopeSchema.parse(json);
    if (type in transfers) {
      const { reference, reason } = z.object({ data: transferSchema }).parse(json).data;
      const status = transfers[type as keyof typeof transfers];
      return { key, kind: 'payout', reference, result: { status, reason } };
    }
    if (type !== 'payment.received') return { key, kind: 'other' };
    const { reference, ...payment } = z.object({ data: paymentSchema }).parse(json).data;
    return { key, kind: 'payment_received', payment: { providerRef: reference, ...payment } };
  }

  /** A customer pays. The provider has the money from now on, whether we hear about it or not. */
  async takePayment({ paidAt, ...payment }: z.output<typeof paymentSchema>) {
    await drizzle(this.pool)
      .insert(simulatorPayments)
      .values({ ...payment, paidAt });
  }

  async listReceived(day: string) {
    if (!this.available) throw new Error('The simulator is turned off');
    const rows = await drizzle(this.pool)
      .select()
      .from(simulatorPayments)
      .where(
        and(
          gte(simulatorPayments.paidAt, startOfDay(day)),
          lt(simulatorPayments.paidAt, startOfDay(day, 1)),
        ),
      )
      .orderBy(asc(simulatorPayments.paidAt));
    return rows.map(({ reference, ...payment }) => ({ providerRef: reference, ...payment }));
  }

  async findPayment(reference: string) {
    if (!this.available) throw new Error('The simulator is turned off');
    const [payment] = await drizzle(this.pool)
      .select()
      .from(simulatorPayments)
      .where(eq(simulatorPayments.reference, reference));
    return payment && this.paymentWebhook(payment).body;
  }

  /** The provider's side: what it would send us when a customer pays. */
  paymentWebhook(
    data: SimulatedPayment,
    { badSignature = false, id = `evt_${data.reference}` } = {},
  ) {
    return this.webhook({ id, type: 'payment.received', data }, badSignature);
  }

  private webhook(event: object, badSignature = false): Webhook {
    const body = Buffer.from(JSON.stringify(event));
    const secret = badSignature ? 'not-the-secret' : this.webhookSecret;
    return {
      body,
      headers: {
        'content-type': 'application/json',
        [SIGNATURE_HEADER]: signWebhook(body, secret, nowSeconds()),
      },
    };
  }
}
