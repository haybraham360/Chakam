export type ReceivedPayment = {
  providerRef: string;
  accountNumber: string;
  amountKobo: number;
  senderName: string;
  senderBank: string;
  paidAt: Date;
};

type PayoutFinal = { status: 'success' | 'failed' | 'reversed'; reason?: string };
/** Pending means they have it, but do not know how it will end. */
export type PayoutAnswer = PayoutFinal | { status: 'pending'; reason?: undefined };

/** What a webhook says, in our words. `key` is the same each time the provider repeats it. */
export type ProviderEvent =
  | { key: string; kind: 'payment_received'; payment: ReceivedPayment }
  | { key: string; kind: 'payout'; reference: string; result: PayoutFinal }
  | { key: string; kind: 'other' };

/**
 * Everything we need from a payment provider. The rest of the code only knows this interface, so
 * the simulator and Paystack can be swapped without touching anything else.
 */
export interface PaymentProvider {
  /** Asking twice for the same shop must give the same account. */
  createAccount(input: { shopId: string; shopName: string; ownerName: string }): Promise<{
    accountNumber: string;
    bankName: string;
    providerRef: string;
  }>;
  /** Tells the provider about a bank account. They give back their own name for it. */
  createRecipient(input: { bankCode: string; accountNumber: string; name: string }): Promise<{
    recipientRef: string;
  }>;
  /** Asking twice with the same reference must pay once. It throws when there was no answer. */
  sendPayout(input: {
    reference: string;
    amountKobo: number;
    recipientRef: string;
  }): Promise<PayoutAnswer>;
  checkPayout(reference: string): Promise<PayoutAnswer | { status: 'not_found' }>;
  /** Is it really from them? Always asked before readWebhook. */
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): boolean;
  /** Throws if it makes no sense. */
  readWebhook(rawBody: Buffer): ProviderEvent;
  /** Everything customers paid on one Lagos day, by the provider's own records. */
  listReceived(day: string): Promise<ReceivedPayment[]>;
  /** The same event its webhook carries, for one that got lost. */
  findPayment(providerRef: string): Promise<Buffer | undefined>;
}

/** Each part of the code asks only for what it needs. */
export type BooksProvider = Pick<PaymentProvider, 'listReceived' | 'findPayment'>;
export type AccountProvider = Pick<PaymentProvider, 'createAccount'>;
export type PayoutProvider = Pick<
  PaymentProvider,
  'createRecipient' | 'sendPayout' | 'checkPayout'
>;
export type WebhookProvider = Pick<PaymentProvider, 'verifyWebhook' | 'readWebhook'>;

/** Every provider that may send us webhooks, by the name in its address. */
export type WebhookProviders = Record<string, WebhookProvider>;
