import { currentShopSchema, type Shop } from '@chakam/shared';
import { QueryClient, useQuery } from '@tanstack/react-query';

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
