import {
  balanceSchema,
  currentShopSchema,
  paymentPageSchema,
  paymentReplySchema,
  type PaymentFilter,
  type Shop,
} from '@chakam/shared';
import { QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { ApiError } from '@/api';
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
