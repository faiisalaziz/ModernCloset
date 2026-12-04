// Shared settings for the end-to-end tests: ports, the test database and TEST-ONLY secrets.
// None of these values exist anywhere real; they only connect the app to the fakes on this machine.

// CI sets E2E_DATABASE_URL; locally the database lives next to the dev one (npm run db:local).
const dbBase =
  process.env.E2E_DATABASE_URL ??
  `postgresql://postgres:${encodeURIComponent(process.env.LOCAL_DB_PASSWORD ?? 'postgres')}@localhost:${process.env.LOCAL_DB_PORT ?? 5433}/modern_closet_e2e`;

export const E2E = {
  appPort: Number(process.env.E2E_APP_PORT ?? 3300),
  fakePort: Number(process.env.E2E_FAKE_PORT ?? 4010),
  get appUrl() {
    return `http://localhost:${this.appPort}`;
  },
  get fakeUrl() {
    return `http://localhost:${this.fakePort}`;
  },
  databaseUrl: dbBase,
  razorpayKeyId: 'rzp_test_e2e00000000001',
  razorpayKeySecret: 'e2e-razorpay-key-secret-not-real',
  razorpayWebhookSecret: 'e2e-razorpay-webhook-secret-not-real',
  cloudinaryCloud: 'e2e-cloud',
  cloudinaryKey: '000000000000000',
  cloudinaryApiSecret: 'e2e-cloudinary-secret-not-real',
  authSecret: 'e2e-auth-secret-not-real-0123456789abcdef',
  cronSecret: 'e2e-cron-secret-not-real-0123456789',
  emailFile: process.env.E2E_EMAIL_FILE ?? '.e2e/emails.jsonl',
};

/** Environment for the app server under test (a production build, APP_ENV unset). */
export function appEnv(): Record<string, string> {
  return {
    NODE_ENV: 'production',
    PORT: String(E2E.appPort),
    APP_URL: E2E.appUrl,
    DATABASE_URL: E2E.databaseUrl,
    DIRECT_URL: E2E.databaseUrl,
    AUTH_SECRET: E2E.authSecret,
    AUTH_TRUST_HOST: 'true',
    CRON_SECRET: E2E.cronSecret,
    RAZORPAY_KEY_ID: E2E.razorpayKeyId,
    NEXT_PUBLIC_RAZORPAY_KEY_ID: E2E.razorpayKeyId,
    RAZORPAY_KEY_SECRET: E2E.razorpayKeySecret,
    RAZORPAY_WEBHOOK_SECRET: E2E.razorpayWebhookSecret,
    RAZORPAY_API_URL: `${E2E.fakeUrl}/v1`,
    CLOUDINARY_CLOUD_NAME: E2E.cloudinaryCloud,
    CLOUDINARY_API_KEY: E2E.cloudinaryKey,
    CLOUDINARY_API_SECRET: E2E.cloudinaryApiSecret,
    CLOUDINARY_API_URL: E2E.fakeUrl,
    CLOUDINARY_FOLDER: 'modern-closet-e2e',
    EMAIL_PROVIDER: 'capture',
    EMAIL_CAPTURE_FILE: E2E.emailFile,
  };
}
