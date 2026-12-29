import type { RefObject } from 'react';
import { captureRef } from 'react-native-view-shot';

import type { PosterView } from '@/components/Poster';

/** A browser has no share menu for pictures on every computer, so it downloads instead. */
export async function sharePicture(view: RefObject<PosterView | null>, _dialogTitle: string) {
  // On the web, a view is an element of the page.
  const box = view.current as unknown as HTMLElement | null;
  // The picture's letters are a hair wider than the page's, and a cut account number is useless.
  const lines = [...(box?.querySelectorAll<HTMLElement>('*') ?? [])].filter(
    (element) => getComputedStyle(element).textOverflow === 'ellipsis',
  );
  lines.forEach(({ style }) => {
    style.textOverflow = 'clip';
    style.overflow = 'visible';
  });
  try {
    const link = document.createElement('a');
    link.href = await captureRef(view, { format: 'png', result: 'data-uri' });
    link.download = 'chakam.png';
    link.click();
  } finally {
    lines.forEach(({ style }) => {
      style.textOverflow = '';
      style.overflow = '';
    });
  }
}
