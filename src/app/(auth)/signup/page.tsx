import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '../auth.module.css';
import { SignupForm } from '../forms';
import { GoogleButton } from '../shared';

export const metadata: Metadata = { title: 'Create account' };

export default function SignupPage() {
  return (
    <>
      <h1>Create your account</h1>
      <p className={styles.lede}>Save your details, track orders and get first access to every drop.</p>
      <SignupForm />
      <GoogleButton callbackUrl="/" />
      <p className={styles.footer}>
        Already have an account?{' '}
        <Link href="/login" className={styles.link}>
          Log in
        </Link>
      </p>
    </>
  );
}
