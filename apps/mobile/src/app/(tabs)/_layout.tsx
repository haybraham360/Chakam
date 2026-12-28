import { Redirect, router, useFocusEffect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useCallback, useRef } from 'react';

import { messageFor } from '@/api';
import { FloatingTabBar } from '@/components/FloatingTabBar';
import { LoadingState } from '@/components/LoadingState';
import { Screen } from '@/components/Screen';
import { ErrorState } from '@/components/States';
import { useLive } from '@/live';
import { useShop } from '@/queries';
import { forgetSale, rememberedSale } from '@/sale/openSale';
import { color } from '@/theme';

const everyone = [
  { key: 'sell', label: 'Sell', icon: 'plus' },
  { key: 'payments', label: 'Payments', icon: 'list' },
] as const;
const owners = [
  { key: 'home', label: 'Home', icon: 'home' },
  ...everyone,
  { key: 'shop', label: 'Shop', icon: 'shop' },
] as const;

/** Everything here needs a shop, so new owners go to shop setup first. */
export default function TabsLayout() {
  const { data: shop, error, refetch } = useShop();

  if (shop === null) return <Redirect href="/shop-details" />;
  if (!shop) {
    return (
      <Screen>
        {error ? (
          <ErrorState message={messageFor(error)} onAction={refetch} />
        ) : (
          <LoadingState message="Opening your shop" />
        )}
      </Screen>
    );
  }
  return <ShopTabs isOwner={shop.role === 'owner'} />;
}

/** Opens the sale that was on the screen when the app closed or locked. */
function useOpenSale() {
  const checked = useRef(false);
  useFocusEffect(
    useCallback(() => {
      // Coming back to the tabs later means they left that sale themselves.
      if (checked.current) return void forgetSale();
      checked.current = true;
      void rememberedSale().then((id) => {
        if (id) router.push({ pathname: '/sale/[id]', params: { id } });
      });
    }, []),
  );
}

function ShopTabs({ isOwner }: { isOwner: boolean }) {
  useLive();
  useOpenSale();
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.ground } }}
      tabBar={({ state, navigateToTab }) => (
        <FloatingTabBar
          tabs={isOwner ? owners : everyone}
          current={state.routes[state.index]?.name ?? ''}
          onChange={(name) => {
            const route = state.routes.find((r) => r.name === name);
            if (route) navigateToTab(route.key);
          }}
        />
      )}
    >
      {/* Only hides the screens. The server is what refuses staff. */}
      <Tabs.Protected guard={isOwner} redirectTo="sell">
        <Tabs.Screen name="home" />
      </Tabs.Protected>
      <Tabs.Screen name="sell" />
      <Tabs.Screen name="payments" />
      <Tabs.Protected guard={isOwner} redirectTo="sell">
        <Tabs.Screen name="shop" />
      </Tabs.Protected>
    </Tabs>
  );
}
