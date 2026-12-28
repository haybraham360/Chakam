import { hideNumbers } from '@chakam/shared';
import * as Sentry from '@sentry/node';
import type { FastifyServerOptions } from 'fastify';

import { safeError } from './logging';

const ERROR = 50;

/**
 * Sends every error we log to Sentry, wherever it was logged, so no place can forget to. Only what
 * went wrong and where in our code: never the request, the person, or the values in a query.
 */
export function startReports(
  dsn: string,
  environment: string,
  transport?: Sentry.NodeOptions['transport'],
): Exclude<FastifyServerOptions['logger'], boolean | undefined> {
  Sentry.init({
    dsn,
    environment,
    transport,
    // The usual ones collect requests, computer names and more.
    defaultIntegrations: false,
    integrations: [
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration(),
    ],
    // The last gate. Anything not named in keepSafe is dropped, even if Sentry starts adding more.
    beforeSend: keepSafe,
  });
  return {
    hooks: {
      logMethod(args, method, level) {
        if (level >= ERROR) report(args);
        return method.apply(this, args);
      },
    },
  };
}

/** Our log lines are `(details, message)`. The error is the details, or is in them as `err`. */
function report([details, message]: unknown[]) {
  const thrown = details instanceof Error ? details : (details as { err?: unknown } | null)?.err;
  const title = typeof message === 'string' ? message : 'Something went wrong';
  if (!thrown) return void Sentry.captureMessage(title, 'error');
  const safe = safeError(thrown);
  const error = new Error(safe.message);
  error.name = safe.type;
  error.stack = safe.stack;
  Sentry.captureException(error, { tags: { where: title } });
}

function keepSafe(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    environment: event.environment,
    message: event.message && hideNumbers(event.message),
    tags: event.tags,
    exception: event.exception && {
      values: event.exception.values?.map(({ type, value, stacktrace, mechanism }) => ({
        type,
        value: value && hideNumbers(value),
        mechanism: mechanism && { type: mechanism.type, handled: mechanism.handled },
        stacktrace: stacktrace && {
          frames: stacktrace.frames?.map(
            ({ filename, function: name, module, lineno, colno, in_app }) => ({
              filename,
              function: name,
              module,
              lineno,
              colno,
              in_app,
            }),
          ),
        },
      })),
    },
  };
}

/** Gives reports a moment to leave before the server stops. */
export const finishReports = () => Sentry.close(2000);
