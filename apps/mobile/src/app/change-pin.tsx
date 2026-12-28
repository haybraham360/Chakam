import { isWeakPin } from '@chakam/shared';
import { router } from 'expo-router';
import { useState } from 'react';

import { messageFor } from '@/api';
import { changePin, checkPin } from '@/auth/auth';
import { AskPin } from '@/components/AskPin';

/** Three steps: the PIN they have, a new one, and the new one again. */
export default function ChangePin() {
  const [current, setCurrent] = useState<string>();
  const [next, setNext] = useState<string>();

  if (current === undefined) {
    return (
      <AskPin
        key="current"
        title="Change your PIN"
        message="First, enter the PIN you have now."
        button="Continue"
        onBack={() => router.back()}
        onPin={async (pin) => {
          try {
            await checkPin(pin);
            setCurrent(pin);
          } catch (error) {
            return messageFor(error);
          }
        }}
      />
    );
  }
  if (next === undefined) {
    return (
      <AskPin
        key="next"
        title="Choose a new PIN"
        message="Don’t use your birthday or 1234."
        button="Continue"
        onBack={() => router.back()}
        onPin={async (pin) => {
          if (isWeakPin(pin)) return 'That PIN is too easy to guess. Choose another.';
          setNext(pin);
        }}
      />
    );
  }
  return (
    <AskPin
      key="again"
      title="Enter it again"
      message="This makes sure you typed what you meant."
      button="Save new PIN"
      onBack={() => setNext(undefined)}
      onPin={async (pin) => {
        if (pin !== next) return 'That is not the same PIN. Try again, or go back.';
        try {
          await changePin(current, pin);
          router.back();
        } catch (error) {
          return messageFor(error);
        }
      }}
    />
  );
}
