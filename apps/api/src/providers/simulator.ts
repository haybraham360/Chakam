import { randomInt } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { z } from 'zod';

import { simulatorAccounts } from '../db/schema';
import { signWebhook, verifySignature } from './signature';
import type { AccountProvider, ProviderEvent, WebhookProvider } from './types';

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

export type SimulatedPayment = z.input<typeof paymentSchema>;

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A pretend payment provider. It keeps its own records, as a real one would. */
export class Simulator implements AccountProvider, WebhookProvider {
  /** Set to false to act like a provider that is down. */
  available = true;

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

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>) {
    return verifySignature(rawBody, headers[SIGNATURE_HEADER], this.webhookSecret, nowSeconds());
  }

  readWebhook(rawBody: Buffer): ProviderEvent {
    const json: unknown = JSON.parse(rawBody.toString('utf8'));
    const { id: key, type } = envelopeSchema.parse(json);
    if (type !== 'payment.received') return { key, kind: 'other' };
    const { reference, ...payment } = z.object({ data: paymentSchema }).parse(json).data;
    return { key, kind: 'payment_received', payment: { providerRef: reference, ...payment } };
  }

  /** The provider's side: what it would send us when a customer pays. */
  paymentWebhook(id: string, data: SimulatedPayment, { badSignature = false } = {}) {
    const body = Buffer.from(JSON.stringify({ id, type: 'payment.received', data }));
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
