import { Redirect, router } from 'expo-router';

import { messageFor } from '@/api';
import { AskPin } from '@/components/AskPin';
import { setEveningPayout, useWithdrawalSetup } from '@/queries';

/** The evening payout moves money without asking each time, so turning it on needs the PIN. */
export default function EveningPayout() {
  const bankAccount = useWithdrawalSetup().data?.bankAccount;
  if (!bankAccount) return <Redirect href="/shop" />;
  return (
    <AskPin
      title="Send my money every evening"
      message={`At 8:00 PM each day, everything in your balance goes to ${bankAccount.bank}, ending ${bankAccount.last4}. The normal fee is taken. Less than ₦1,000 waits for the next day.`}
      button="Turn it on"
      onBack={() => router.back()}
      onPin={async (pin) => {
        try {
          await setEveningPayout({ on: true, pin });
          router.back();
        } catch (error) {
          return messageFor(error);
        }
      }}
    />
  );
}
