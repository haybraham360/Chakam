import { hideNumbers } from '@chakam/shared';
import * as Sentry from '@sentry/react-native';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

/** Tells us when the app breaks: what went wrong, where in our code, and on what kind of phone. */
export function startReports() {
  if (__DEV__ || !dsn) return;
  Sentry.init({
    dsn,
    // Never who it was, what they saw or typed, or which screens they opened.
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    maxBreadcrumbs: 0,
    beforeBreadcrumb: () => null,
    beforeSend(event) {
      delete event.user;
      delete event.request;
      delete event.extra;
      delete event.breadcrumbs;
      if (event.message) event.message = hideNumbers(event.message);
      for (const thrown of event.exception?.values ?? []) {
        if (thrown.value) thrown.value = hideNumbers(thrown.value);
      }
      return event;
    },
  });
}
