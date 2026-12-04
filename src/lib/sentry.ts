// Sentry settings: errors only (no performance tracing, no session replay), tagged with the
// environment, and scrubbed of customer data before anything leaves the server.
import type { ErrorEvent, NodeOptions } from '@sentry/nextjs';

const SENSITIVE = /password|secret|token|authorization|cookie|signature|razorpay_signature|card|cvv|upi|vpa|email|phone|address|pincode|otp/i;

function scrub(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE.test(k) ? '[redacted]' : scrub(v, depth + 1)]));
}

/** Removes request bodies, cookies, headers and any personal-looking fields from an event. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.headers;
    if (event.request.query_string) event.request.query_string = '[redacted]';
    // Guest order links carry a secret token in ?t=
    if (event.request.url) event.request.url = event.request.url.replace(/([?&]t=)[^&#]*/g, '$1[redacted]');
  }
  delete event.user;
  if (event.extra) event.extra = scrub(event.extra) as typeof event.extra;
  if (event.contexts) event.contexts = scrub(event.contexts) as typeof event.contexts;
  return event;
}

export function sentryOptions(): NodeOptions {
  return {
    dsn: process.env.SENTRY_DSN,
    environment: process.env.APP_ENV ?? 'local',
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    // Collect no personal data at all (scrubEvent below is the second line of defence).
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
  };
}
