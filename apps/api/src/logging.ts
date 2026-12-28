import { hideNumbers } from '@chakam/shared';

import { causeOf } from './errors';

/**
 * What the logs keep of an error. PostgreSQL adds a `detail` that repeats the row, such as
 * "Key (phone)=(+234...) already exists", so only the parts named here are written down.
 */
export function safeError(error: unknown) {
  const cause = causeOf(error);
  if (!(cause instanceof Error)) return { type: 'Unknown', message: 'Not an error', stack: '' };
  const { name, message, stack = '' } = cause;
  const { code, constraint } = cause as { code?: string; constraint?: string };
  return { type: name, message: hideNumbers(message), stack: hideNumbers(stack), code, constraint };
}
