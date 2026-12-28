import { formatNaira, type Sale } from '@chakam/shared';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { messageFor } from '@/api';
import { BackButton } from '@/components/BackButton';
import { Button } from '@/components/Button';
import { LoadingState } from '@/components/LoadingState';
import { Screen } from '@/components/Screen';
import { EmptyState, ErrorState } from '@/components/States';
import { useSale, useShop } from '@/queries';
import { rememberSale } from '@/sale/openSale';
import { PaidScreen } from '@/sale/PaidScreen';
import { PartPaidScreen } from '@/sale/PartPaidScreen';
import { WaitingScreen } from '@/sale/WaitingScreen';

const back = () => (router.canGoBack() ? router.back() : router.replace('/sell'));
const toCounter = () => router.dismissTo('/sell');

const closed: Partial<Record<Sale['status'], (sale: Sale) => string>> = {
  accepted_short: (sale) =>
    `${formatNaira(sale.receivedKobo)} was accepted as full payment for sale #${sale.number}.`,
  cancelled: (sale) => `Sale #${sale.number} was cancelled.`,
  expired: (sale) => `Sale #${sale.number} expired after 24 hours.`,
};

export default function SalePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Matching can move this page to another sale, and that one must start fresh.
  return <OneSale key={id} id={id} />;
}

/** Screens 12, 13 and 14. The API's answer decides which one shows, and nothing else does. */
function OneSale({ id }: { id: string }) {
  const { data: sale, error, refetch } = useSale(id);
  const { data: shop } = useShop();

  useEffect(() => {
    void rememberSale(id);
  }, [id]);

  const open = sale?.status === 'waiting' || sale?.status === 'part_paid';
  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) setWasOpen(true);
  // Staff chose to wait for the rest. More money landing asks them again.
  const [waitingAfter, setWaitingAfter] = useState<number>();

  const focused = useIsFocused();
  const asked = useRef(new Set<string>());
  const unclear = sale?.possiblePayments[0]?.id;
  useEffect(() => {
    // Asks once for each payment. After that, the button on the Waiting screen opens it.
    if (!focused || !unclear || asked.current.has(unclear)) return;
    asked.current.add(unclear);
    router.push({ pathname: '/match/[id]', params: { id: unclear } });
  }, [focused, unclear]);

  const coveredWhileOpen = useRef(false);
  useEffect(() => {
    if (focused) coveredWhileOpen.current = false;
    else if (open) coveredWhileOpen.current = true;
    else if (coveredWhileOpen.current) {
      // It was paid while "Which sale is it?" covered it. The result matters more.
      coveredWhileOpen.current = false;
      router.dismissTo({ pathname: '/sale/[id]', params: { id } });
    }
  }, [focused, open, id]);

  if (!sale || !shop) {
    return (
      <Screen>
        <BackButton onPress={back} />
        {error ? (
          <ErrorState message={messageFor(error)} onAction={refetch} />
        ) : (
          <LoadingState message="Checking this sale" />
        )}
      </Screen>
    );
  }
  if (sale.status === 'part_paid' && waitingAfter !== sale.receivedKobo) {
    return (
      <PartPaidScreen
        sale={sale}
        onWait={() => setWaitingAfter(sale.receivedKobo)}
        onLeave={back}
      />
    );
  }
  if (open) return <WaitingScreen sale={sale} shop={shop} onLeave={back} />;
  if (sale.status === 'paid') {
    return <PaidScreen sale={sale} celebrate={wasOpen} onLeave={toCounter} />;
  }
  return (
    <Screen footer={<Button title="Next sale" onPress={toCounter} />}>
      <EmptyState
        icon={sale.status === 'accepted_short' ? 'check' : 'alert'}
        message={closed[sale.status]?.(sale) ?? ''}
      />
    </Screen>
  );
}
