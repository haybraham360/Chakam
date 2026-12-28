import { useEffect, useState } from 'react';

import { Button } from '@/components/Button';
import { setPayoutMode, type PayoutMode } from '@/queries';

const modes: [PayoutMode, string][] = [
  ['success', 'arrives in 10 seconds'],
  ['failed', 'rejects it'],
  ['reversed', 'arrives, then sent back'],
  ['no_answer', 'never answers'],
  ['webhook_first', 'arrives at once'],
];

// Outside the component, so it is still chosen when this screen opens again.
let remembered = 0;

/** Development only. Each tap chooses the next way the pretend bank will behave. */
export function DemoBank() {
  const [chosen, setChosen] = useState(remembered);
  // The server forgets when it restarts, so tell it what the words here say.
  useEffect(() => {
    setPayoutMode(modes[remembered]![0]).catch(() => {});
  }, []);

  async function next() {
    const index = (chosen + 1) % modes.length;
    // Only a demo tool, so if it fails the words simply do not change.
    await setPayoutMode(modes[index]![0]).then(
      () => setChosen((remembered = index)),
      () => {},
    );
  }

  return <Button title={`Demo bank: ${modes[chosen]![1]}`} variant="text" onPress={next} />;
}
