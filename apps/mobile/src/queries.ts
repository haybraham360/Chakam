import {
  balanceSchema,
  bankAccountReplySchema,
  currentShopSchema,
  openSalesSchema,
  paymentPageSchema,
  paymentReplySchema,
  saleReplySchema,
  withdrawalReplySchema,
  withdrawalSetupSchema,
  withdrawalsSchema,
  type PaymentFilter,
  type Sale,
  type Shop,
  type Withdrawal,
  type WithdrawalSetup,
} from '@chakam/shared';
import { QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { ApiError, request } from '@/api';
import { authedRequest } from '@/auth/auth';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Try again when the connection is bad, but not when the server has said no.
      retry: (failures, error) =>
        !(error instanceof ApiError && error.status < 500) && failures < 2,
    },
  },
});

const shopKey = ['shop'];

export function useShop() {
  return useQuery({
    queryKey: shopKey,
    queryFn: async (): Promise<Shop | null> =>
      currentShopSchema.parse(await authedRequest('/shops/current', { method: 'GET' })).shop,
    // While the account number is being made, keep looking for it.
    refetchInterval: ({ state }) => (state.data?.status === 'pending' ? 3000 : false),
  });
}

export async function createShop(body: { shopName: string; ownerName: string; bvn: string }) {
  const reply = await authedRequest('/shops', { method: 'POST', body });
  queryClient.setQueryData(shopKey, currentShopSchema.parse(reply).shop);
}

// Everything that changes when money lands. One key at the front refreshes it all together.
const moneyKey = 'money';
const get = (path: string) => authedRequest(path, { method: 'GET' });

/** Fetches again what is on the screen now, and the rest when it is next opened. */
export const refreshMoney = () => queryClient.invalidateQueries({ queryKey: [moneyKey] });

export function useBalance() {
  return useQuery({
    queryKey: [moneyKey, 'balance'],
    queryFn: async () => balanceSchema.parse(await get('/balance')),
  });
}

export function usePayments(filter: PaymentFilter) {
  return useInfiniteQuery({
    queryKey: [moneyKey, 'payments', filter],
    queryFn: async ({ pageParam }) => {
      const cursor = pageParam ? `&cursor=${pageParam}` : '';
      return paymentPageSchema.parse(await get(`/payments?filter=${filter}${cursor}`));
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function usePayment(id: string) {
  return useQuery({
    queryKey: [moneyKey, 'payment', id],
    queryFn: async () => {
      const reply = await get(`/payments/${encodeURIComponent(id)}`);
      return paymentReplySchema.parse(reply).payment;
    },
  });
}

// ---- Sales

const saleKey = (id: string) => [moneyKey, 'sale', id];

export function useOpenSales() {
  return useQuery({
    queryKey: [moneyKey, 'sales'],
    queryFn: async () => openSalesSchema.parse(await get('/sales')).sales,
  });
}

export function useSale(id: string) {
  return useQuery({
    queryKey: saleKey(id),
    queryFn: async () => saleReplySchema.parse(await get(`/sales/${encodeURIComponent(id)}`)).sale,
  });
}

/** Sends a change, and shows the sale the server gives back. */
async function changeSale(path: string, body: object, key?: string): Promise<Sale> {
  try {
    const { sale } = saleReplySchema.parse(
      await authedRequest(path, { method: 'POST', body, key }),
    );
    queryClient.setQueryData(saleKey(sale.id), sale);
    return sale;
  } finally {
    // Also when it was refused, because that means something changed that this phone has not seen.
    void refreshMoney();
  }
}

export const startSale = (body: { amountKobo: number; note: string }, key: string) =>
  changeSale('/sales', body, key);
export const cancelSale = (id: string) => changeSale(`/sales/${id}/cancel`, {});

export const acceptPart = (id: string) => changeSale(`/sales/${id}/accept-part`, {});
export const matchPayment = (paymentId: string, saleId: string) =>
  changeSale(`/payments/${paymentId}/match`, { saleId });

/** Development only: the simulator sends the transfer a customer would. */
export const payAsCustomer = (accountNumber: string, amountKobo: number) =>
  request('/dev/simulate-payment', { method: 'POST', body: { accountNumber, amountKobo } });

export type PayoutMode = 'success' | 'failed' | 'reversed' | 'no_answer' | 'webhook_first';
/** Development only: how the pretend bank will behave from now on. */
export const setPayoutMode = (payouts: PayoutMode) =>
  request('/dev/simulator', { method: 'POST', body: { payouts } });
export const rejectPayout = (reference: string) =>
  request('/dev/reject-payout', { method: 'POST', body: { reference } });

// ---- Withdrawals

const withdrawalKey = (id: string) => [moneyKey, 'withdrawal', id];

export function useWithdrawalSetup() {
  return useQuery({
    queryKey: [moneyKey, 'withdrawal-setup'],
    queryFn: async () => withdrawalSetupSchema.parse(await get('/withdrawals/setup')),
    // While a new bank account waits, keep looking, so Continue comes on by itself.
    refetchInterval: ({ state }) => (state.data?.bankAccount?.ready === false ? 5000 : false),
  });
}

export function useWithdrawals() {
  return useQuery({
    queryKey: [moneyKey, 'withdrawals'],
    queryFn: async () => withdrawalsSchema.parse(await get('/withdrawals')).withdrawals,
  });
}

export function useWithdrawal(id: string) {
  return useQuery({
    queryKey: withdrawalKey(id),
    queryFn: async () => {
      const reply = await get(`/withdrawals/${encodeURIComponent(id)}`);
      return withdrawalReplySchema.parse(reply).withdrawal;
    },
  });
}

export async function saveBankAccount(body: {
  bankCode: string;
  accountNumber: string;
  pin: string;
}) {
  const reply = await authedRequest('/bank-account', { method: 'PUT', body });
  // Shown before going back, so nobody sees the old account and thinks it was not saved.
  const { bankAccount } = bankAccountReplySchema.parse(reply);
  queryClient.setQueryData<WithdrawalSetup>(
    [moneyKey, 'withdrawal-setup'],
    (setup) => setup && { ...setup, bankAccount },
  );
  void refreshMoney();
}

export async function createWithdrawal(
  body: { amountKobo: number; bankAccountId: string; pin: string },
  key: string,
): Promise<Withdrawal> {
  const reply = await authedRequest('/withdrawals', { method: 'POST', body, key });
  const { withdrawal } = withdrawalReplySchema.parse(reply);
  queryClient.setQueryData(withdrawalKey(withdrawal.id), withdrawal);
  void refreshMoney();
  return withdrawal;
}
