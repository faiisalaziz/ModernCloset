import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '../auth.module.css';
import { ForgotPasswordForm } from '../forms';

export const metadata: Metadata = { title: 'Forgot password' };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1>Forgot your password?</h1>
      <p className={styles.lede}>Enter your email and we&apos;ll send you a link to set a new one.</p>
      <ForgotPasswordForm />
      <p className={styles.footer}>
        Remembered it?{' '}
        <Link href="/login" className={styles.link}>
          Back to log in
        </Link>
      </p>
    </>
  );
}
