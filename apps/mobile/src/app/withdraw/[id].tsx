import { router, useLocalSearchParams } from 'expo-router';

import { messageFor } from '@/api';
import { BackButton } from '@/components/BackButton';
import { LoadingState } from '@/components/LoadingState';
import { Screen } from '@/components/Screen';
import { ErrorState } from '@/components/States';
import { useWithdrawal } from '@/queries';
import { OnTheWayScreen } from '@/withdraw/OnTheWayScreen';
import { ReturnedScreen } from '@/withdraw/ReturnedScreen';

const home = () => router.dismissTo('/home');

/** Screens 18 and 19. The API's answer decides which one shows. */
export default function WithdrawalPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: withdrawal, error, refetch } = useWithdrawal(id);

  if (!withdrawal) {
    return (
      <Screen>
        <BackButton onPress={home} />
        {error ? (
          <ErrorState message={messageFor(error)} onAction={refetch} />
        ) : (
          <LoadingState message="Checking this withdrawal" />
        )}
      </Screen>
    );
  }
  return withdrawal.status === 'failed' || withdrawal.status === 'reversed' ? (
    <ReturnedScreen withdrawal={withdrawal} onLeave={home} />
  ) : (
    <OnTheWayScreen withdrawal={withdrawal} onLeave={home} />
  );
}
