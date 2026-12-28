import * as Sharing from 'expo-sharing';
import type { RefObject } from 'react';
import { captureRef } from 'react-native-view-shot';

import type { PosterView } from '@/components/Poster';

/** Turns what is inside a view into a picture, and opens the phone's share menu. */
export async function sharePicture(view: RefObject<PosterView | null>, dialogTitle: string) {
  const picture = await captureRef(view, { format: 'png', result: 'tmpfile' });
  await Sharing.shareAsync(picture, { mimeType: 'image/png', dialogTitle });
}
