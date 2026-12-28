import type { ComponentType } from 'react';

// A release build sets __DEV__ to false, so Metro drops the require and the kit is not shipped.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- an import could not be dropped
const Kit: ComponentType = __DEV__ ? require('@/kit/KitScreen').default : () => null;

export default Kit;
