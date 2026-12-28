export type ReceivedPayment = {
  providerRef: string;
  accountNumber: string;
  amountKobo: number;
  senderName: string;
  senderBank: string;
  paidAt: Date;
};

/** What a webhook says, in our words. `key` is the same each time the provider repeats it. */
export type ProviderEvent =
  | { key: string; kind: 'payment_received'; payment: ReceivedPayment }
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
  sendPayout(input: { reference: string; amountKobo: number; recipientRef: string }): Promise<{
    status: 'pending' | 'success' | 'failed';
  }>;
  checkPayout(reference: string): Promise<{
    status: 'pending' | 'success' | 'failed' | 'reversed' | 'not_found';
  }>;
  /** Is it really from them? Always asked before readWebhook. */
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): boolean;
  /** Throws if it makes no sense. */
  readWebhook(rawBody: Buffer): ProviderEvent;
  listReceived(date: string): Promise<{ providerRef: string; amountKobo: number }[]>;
}

/** The parts built so far. Steps 09 and 11 add the rest. */
export type AccountProvider = Pick<PaymentProvider, 'createAccount'>;
export type WebhookProvider = Pick<PaymentProvider, 'verifyWebhook' | 'readWebhook'>;

/** Every provider that may send us webhooks, by the name in its address. */
export type WebhookProviders = Record<string, WebhookProvider>;
