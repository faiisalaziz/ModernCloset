import type { Metadata } from 'next';
import Link from 'next/link';
import { getCurrentUser } from '@/server/auth/session';
import styles from '../auth.module.css';
import { ResendVerificationForm, VerifyEmailForm } from '../forms';

export const metadata: Metadata = { title: 'Confirm your email', referrer: 'no-referrer' };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;

  if (token) {
    return (
      <>
        <h1>Confirm your email</h1>
        <p className={styles.lede}>One click and you&apos;re ready to order.</p>
        <VerifyEmailForm token={token} />
      </>
    );
  }

  const user = await getCurrentUser();
  return (
    <>
      <h1>Check your inbox</h1>
      {!user ? (
        <p className={styles.lede}>
          Open the link we emailed you to confirm your address.{' '}
          <Link href="/login?callbackUrl=/verify-email" className={styles.link}>
            Log in
          </Link>{' '}
          to get a new link.
        </p>
      ) : user.emailVerified ? (
        <p className={styles.success} role="status">
          Your email <b>{user.email}</b> is already confirmed.
        </p>
      ) : (
        <>
          <p className={styles.lede}>
            We sent a confirmation link to <b>{user.email}</b>. You can browse now; you&apos;ll need to confirm before
            placing an order.
          </p>
          <ResendVerificationForm />
        </>
      )}
    </>
  );
}
