// Runs once when a server starts (Next.js instrumentation hook).
// 1. Deployed servers (production build with APP_ENV set) refuse to start with missing or unsafe
//    environment variables: see src/lib/env.ts.
// 2. Sentry error reporting, server side only (no browser SDK: it would add ~25 KB to every page).
//    On when SENTRY_DSN is set; nothing is sent otherwise.
import * as Sentry from '@sentry/nextjs';
import { assertProductionEnv } from '@/lib/env';

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' && process.env.NEXT_RUNTIME !== 'edge') return;
  const deployed = process.env.NODE_ENV === 'production' && process.env.APP_ENV !== undefined && process.env.APP_ENV !== 'local';
  if (deployed && process.env.NEXT_RUNTIME === 'nodejs') assertProductionEnv();

  if (process.env.SENTRY_DSN) {
    const { sentryOptions } = await import('@/lib/sentry');
    Sentry.init(sentryOptions());
  }
}

// Errors in server components, route handlers and server actions are reported to Sentry.
export const onRequestError = Sentry.captureRequestError;
