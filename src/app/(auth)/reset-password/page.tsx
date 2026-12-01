import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '../auth.module.css';
import { ResetPasswordForm } from '../forms';

export const metadata: Metadata = { title: 'Reset password', referrer: 'no-referrer' };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;

  return (
    <>
      <h1>Set a new password</h1>
      {token ? (
        <>
          <p className={styles.lede}>Choose a new password. This logs you out on every other device.</p>
          <ResetPasswordForm token={token} />
        </>
      ) : (
        <p className={styles.alert} role="alert">
          This link is missing its code. Open the link from your email again, or{' '}
          <Link href="/forgot-password" className={styles.link}>
            request a new one
          </Link>
          .
        </p>
      )}
    </>
  );
}
