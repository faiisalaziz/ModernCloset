import type { Metadata } from 'next';
import Link from 'next/link';
import { databaseUrlIsPlaceholder } from '@/lib/db';
import { getCurrentUser } from '@/server/auth/session';
import styles from '../auth.module.css';
import { safeCallbackUrl } from '../form-state';
import { LoginForm } from '../forms';
import { GoogleButton, SignedInNotice } from '../shared';

export const metadata: Metadata = { title: 'Log in' };

// Errors Auth.js or our Google check can send back via ?error=
const ERRORS: Record<string, string> = {
  blocked: 'This account has been disabled. Please contact support.',
  google: "We couldn't use that Google account. Make sure its email is verified.",
  AccessDenied: 'Sign-in was cancelled or refused.',
  OAuthCallbackError: 'Google sign-in was cancelled. Please try again.',
  Configuration: 'Sign-in is temporarily unavailable. Please try again later.',
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const callbackUrl = safeCallbackUrl(params.callbackUrl);
  const user = await getCurrentUser();
  const notice = params.error
    ? (ERRORS[params.error] ?? 'Something went wrong. Please try again.')
    : params.notice === 'password-changed'
      ? 'Your password was changed and you were logged out everywhere. Please log in with your new password.'
      : undefined;

  return (
    <>
      <h1>Welcome back</h1>
      <p className={styles.lede}>Log in to check out faster and track your orders.</p>
      {process.env.NODE_ENV !== 'production' && databaseUrlIsPlaceholder() && (
        <p className={styles.alert} role="alert" style={{ marginBottom: 20 }}>
          <b>Developer note:</b> the database isn’t connected. <code>.env</code> still has the example <code>DATABASE_URL</code>, so logging in can’t
          work yet. Paste your Neon connection strings into <code>.env</code>, save, and restart <code>npm run dev</code>.
        </p>
      )}
      {user && <SignedInNotice user={user} />}
      <LoginForm callbackUrl={callbackUrl} notice={notice} />
      <GoogleButton callbackUrl={callbackUrl} />
      <p className={styles.footer}>
        New here?{' '}
        <Link href="/signup" className={styles.link}>
          Create an account
        </Link>
      </p>
    </>
  );
}
