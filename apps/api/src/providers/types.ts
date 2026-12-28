/** Something the provider tells us through a webhook. Step 06 adds what it needs. */
export type ProviderEvent = {
  key: string;
  kind: 'payment_received' | 'payout_updated';
};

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
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): boolean;
  readWebhook(rawBody: Buffer): ProviderEvent;
  listReceived(date: string): Promise<{ providerRef: string; amountKobo: number }[]>;
}

/** The part built so far. Steps 06, 09 and 11 add the rest. */
export type AccountProvider = Pick<PaymentProvider, 'createAccount'>;
