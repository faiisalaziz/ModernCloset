'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import {
  forgotPasswordAction,
  loginAction,
  resendVerificationAction,
  resetPasswordAction,
  signupAction,
  verifyEmailAction,
} from './actions';
import { initialFormState } from './form-state';
import styles from './auth.module.css';
import { Field, FormMessage, SubmitButton } from './ui';

const PASSWORD_HINT = 'At least 8 characters. Avoid common passwords.';

export function LoginForm({ callbackUrl, notice }: { callbackUrl: string; notice?: string }) {
  const [state, action] = useActionState(loginAction, initialFormState);
  const shown = state.message ? state : notice ? { ok: false, message: notice } : state;
  return (
    <form action={action} className={styles.form} noValidate>
      <FormMessage state={shown} />
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <Field name="email" label="Email" type="email" autoComplete="email" inputMode="email" required state={state} />
      <Field name="password" label="Password" type="password" autoComplete="current-password" required state={state} />
      <div className={styles.row}>
        <span />
        <Link href="/forgot-password" className={styles.link}>
          Forgot password?
        </Link>
      </div>
      <SubmitButton pendingText="Logging in…">Log in</SubmitButton>
    </form>
  );
}

export function SignupForm() {
  const [state, action] = useActionState(signupAction, initialFormState);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className={styles.form} noValidate>
      <FormMessage state={state} />
      <Field name="name" label="Full name" autoComplete="name" required state={state} />
      <Field name="email" label="Email" type="email" autoComplete="email" inputMode="email" required state={state} />
      <Field
        name="phone"
        label="Mobile number"
        type="tel"
        autoComplete="tel-national"
        inputMode="tel"
        placeholder="98765 43210"
        required
        state={state}
      />
      <Field
        name="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint={PASSWORD_HINT}
        state={state}
      />
      <SubmitButton pendingText="Creating account…">Create account</SubmitButton>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action] = useActionState(forgotPasswordAction, initialFormState);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action} className={styles.form} noValidate>
      <FormMessage state={state} />
      <Field name="email" label="Email" type="email" autoComplete="email" inputMode="email" required state={state} />
      <SubmitButton pendingText="Sending…">Send reset link</SubmitButton>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordAction, initialFormState);
  if (state.ok) {
    return (
      <div className={styles.form}>
        <FormMessage state={state} />
        <Link href="/login" className={`btn btn--solid ${styles.submit}`}>
          Log in
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className={styles.form} noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <Field
        name="password"
        label="New password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint={PASSWORD_HINT}
        state={state}
      />
      <Field name="confirmPassword" label="Confirm new password" type="password" autoComplete="new-password" required state={state} />
      <SubmitButton pendingText="Saving…">Set new password</SubmitButton>
    </form>
  );
}

/**
 * Confirming needs a button press (POST), not just opening the link: email scanners
 * open links automatically and would otherwise use up the single-use token.
 */
export function VerifyEmailForm({ token }: { token: string }) {
  const [state, action] = useActionState(verifyEmailAction, initialFormState);
  if (state.ok) {
    return (
      <div className={styles.form}>
        <FormMessage state={state} />
        <Link href="/" className={`btn btn--solid ${styles.submit}`}>
          Start shopping
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className={styles.form}>
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <SubmitButton pendingText="Confirming…">Confirm my email</SubmitButton>
    </form>
  );
}

export function ResendVerificationForm() {
  const [state, action] = useActionState(resendVerificationAction, initialFormState);
  return (
    <form action={action} className={styles.form}>
      <FormMessage state={state} />
      {!state.ok && <SubmitButton pendingText="Sending…">Send a new link</SubmitButton>}
    </form>
  );
}
