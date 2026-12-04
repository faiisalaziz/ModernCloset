// Startup check for the server's environment variables (called from src/instrumentation.ts when a
// production server starts). It lists every problem by NAME (never a value) and stops the server, so a
// missing key shows up as one clear message instead of a half-working shop.
//
// APP_ENV says which environment this is: local | staging | production (see DEPLOY.md). Several rules
// depend on it: only production may take live payments or be indexed; staging must be password protected.

type Env = Record<string, string | undefined>;

export type AppEnv = 'local' | 'staging' | 'production';

export function appEnv(env: Env = process.env): AppEnv {
  const v = env.APP_ENV;
  return v === 'production' || v === 'staging' ? v : 'local';
}

const present = (v: string | undefined) => typeof v === 'string' && v.trim() !== '';

/** Problems with the environment for a production build of the given APP_ENV. Empty = all good. */
export function envProblems(env: Env = process.env): string[] {
  const problems: string[] = [];
  const need = (name: string, why: string) => {
    if (!present(env[name])) problems.push(`${name} is missing (${why}).`);
  };
  const stage = env.APP_ENV;
  if (stage !== 'staging' && stage !== 'production') problems.push('APP_ENV must be "staging" or "production" on a deployed server.');

  // Core
  need('DATABASE_URL', 'pooled Neon connection string');
  need('AUTH_SECRET', 'signs sessions and guest order links');
  if (present(env.AUTH_SECRET) && env.AUTH_SECRET!.length < 32) problems.push('AUTH_SECRET is too short (use 32+ random characters: npx auth secret).');
  need('APP_URL', 'the public address of the site');
  if (present(env.APP_URL) && !/^https:\/\/[^/]+$/.test(env.APP_URL!)) problems.push('APP_URL must be the https address with no path or trailing slash, e.g. https://moderncloset.in');
  need('CRON_SECRET', 'protects the scheduled jobs');
  if (present(env.CRON_SECRET) && env.CRON_SECRET!.length < 16) problems.push('CRON_SECRET is too short (use 32+ random characters).');

  // Payments
  need('RAZORPAY_KEY_ID', 'Razorpay key id');
  need('RAZORPAY_KEY_SECRET', 'Razorpay key secret');
  need('RAZORPAY_WEBHOOK_SECRET', 'secret of the webhook you registered in Razorpay');
  need('NEXT_PUBLIC_RAZORPAY_KEY_ID', 'same value as RAZORPAY_KEY_ID; the browser needs it');
  if (present(env.RAZORPAY_KEY_ID) && present(env.NEXT_PUBLIC_RAZORPAY_KEY_ID) && env.RAZORPAY_KEY_ID !== env.NEXT_PUBLIC_RAZORPAY_KEY_ID) {
    problems.push('NEXT_PUBLIC_RAZORPAY_KEY_ID must equal RAZORPAY_KEY_ID.');
  }
  const live = env.PAYMENTS_MODE === 'live';
  if (env.PAYMENTS_MODE && env.PAYMENTS_MODE !== 'live' && env.PAYMENTS_MODE !== 'test') problems.push('PAYMENTS_MODE must be "test" or "live".');
  if (live && stage !== 'production') problems.push('PAYMENTS_MODE=live is only allowed when APP_ENV=production.');
  if (present(env.RAZORPAY_KEY_ID)) {
    if (live && !env.RAZORPAY_KEY_ID!.startsWith('rzp_live_')) problems.push('PAYMENTS_MODE=live needs live Razorpay keys (rzp_live_…).');
    if (!live && !env.RAZORPAY_KEY_ID!.startsWith('rzp_test_')) problems.push('Razorpay live keys are set but PAYMENTS_MODE is not "live" (or use rzp_test_ keys).');
  }

  // Images
  need('CLOUDINARY_CLOUD_NAME', 'Cloudinary account');
  need('CLOUDINARY_API_KEY', 'Cloudinary API key');
  need('CLOUDINARY_API_SECRET', 'Cloudinary API secret');
  if (present(env.CLOUDINARY_FOLDER) && !/^[a-z0-9][a-z0-9-]{0,40}$/.test(env.CLOUDINARY_FOLDER!)) problems.push('CLOUDINARY_FOLDER may only use lower-case letters, numbers and dashes.');
  if (stage === 'staging' && (env.CLOUDINARY_FOLDER ?? 'modern-closet') === 'modern-closet') problems.push('CLOUDINARY_FOLDER must differ from production on staging, e.g. modern-closet-staging.');

  // Email
  if (env.EMAIL_PROVIDER !== 'resend') problems.push('EMAIL_PROVIDER must be "resend" on a deployed server.');
  need('RESEND_API_KEY', 'Resend API key');
  need('EMAIL_FROM', 'sender, e.g. "Modern Closet <orders@moderncloset.in>"');

  // End-to-end test hooks must never reach a deployed server.
  for (const name of ['RAZORPAY_API_URL', 'CLOUDINARY_API_URL', 'EMAIL_CAPTURE_FILE']) {
    if (present(env[name])) problems.push(`${name} is for automated tests only: remove it.`);
  }

  // Environment rules
  if (stage === 'staging' && !present(env.STAGING_PASSWORD)) problems.push('STAGING_PASSWORD is missing (staging must be password protected).');
  if (stage === 'staging' && present(env.STAGING_PASSWORD) && env.STAGING_PASSWORD!.length < 12) problems.push('STAGING_PASSWORD is too short (12+ characters).');
  if (stage !== 'production' && env.ALLOW_INDEXING === 'true') problems.push('ALLOW_INDEXING=true is only allowed when APP_ENV=production.');
  if (stage === 'production' && present(env.STAGING_PASSWORD)) problems.push('STAGING_PASSWORD is set on production: remove it or customers will be asked for a password.');

  return problems;
}

/** Throws one readable error when a deployed (production-mode) server is misconfigured. */
export function assertProductionEnv(env: Env = process.env) {
  const problems = envProblems(env);
  if (problems.length) {
    throw new Error(`Modern Closet cannot start: fix these environment variables (see DEPLOY.md, step 4):\n  - ${problems.join('\n  - ')}`);
  }
}
