'use client';

import Link from 'next/link';
import { useActionState, useRef } from 'react';
import { changePasswordAction, deleteAccountAction, updateProfileAction, type FormResult } from '@/app/(shop)/account/actions';
import styles from './account.module.css';

function Message({ state }: { state: FormResult }) {
  if (!state.message) return null;
  return (
    <p className={state.ok ? styles.ok : styles.err} role={state.ok ? 'status' : 'alert'}>
      {state.message}
    </p>
  );
}

export function ProfileForm({ name, phone, email }: { name: string; phone: string; email: string }) {
  const [state, action, pending] = useActionState<FormResult, FormData>(updateProfileAction, {});
  const v = state.values ?? { name, phone };
  return (
    <form key={state.at ?? 0} action={action} className={`${styles.section} ${styles.form}`} aria-labelledby="p-details">
      <div className={styles.sectionHead}>
        <h2 id="p-details">Your details</h2>
      </div>
      <div className={styles.grid2}>
        <div className={styles.field}>
          <label htmlFor="p-name">Name</label>
          <input id="p-name" name="name" className={styles.input} defaultValue={v.name} required maxLength={80} autoComplete="name" aria-invalid={!!state.fields?.name} aria-describedby={!!state.fields?.name ? 'p-name-err' : undefined} />
          {state.fields?.name && (
            <p id="p-name-err" className={styles.err}>
              {state.fields.name}
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label htmlFor="p-phone">Mobile number</label>
          <input id="p-phone" name="phone" type="tel" className={styles.input} defaultValue={v.phone} maxLength={20} autoComplete="tel" aria-invalid={!!state.fields?.phone} aria-describedby={!!state.fields?.phone ? 'p-phone-err' : undefined} />
          {state.fields?.phone && (
            <p id="p-phone-err" className={styles.err}>
              {state.fields.phone}
            </p>
          )}
        </div>
        <div className={`${styles.field} ${styles.full}`}>
          <label htmlFor="p-email">Email</label>
          <input id="p-email" className={styles.input} value={email} readOnly />
          <p className={styles.hint}>Your email is your login and can’t be changed here.</p>
        </div>
      </div>
      <div className={styles.actions}>
        <button type="submit" className="btn btn--solid" disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </button>
        <Message state={state} />
      </div>
    </form>
  );
}

export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [state, action, pending] = useActionState<FormResult, FormData>(changePasswordAction, {});
  if (!hasPassword) {
    return (
      <section className={styles.section} aria-labelledby="p-pw">
        <div className={styles.sectionHead}>
          <h2 id="p-pw">Password</h2>
        </div>
        <p className={styles.hint}>
          You sign in with Google, so there’s no password yet. To add one, use <Link href="/forgot-password">Forgot password</Link> with your email.
        </p>
      </section>
    );
  }
  const f = state.fields ?? {};
  return (
    <form action={action} className={`${styles.section} ${styles.form}`} aria-labelledby="p-pw">
      <div className={styles.sectionHead}>
        <h2 id="p-pw">Change password</h2>
      </div>
      <div className={styles.grid2}>
        <div className={`${styles.field} ${styles.full}`}>
          <label htmlFor="pw-cur">Current password</label>
          <input id="pw-cur" name="currentPassword" type="password" className={styles.input} required autoComplete="current-password" aria-invalid={!!f.currentPassword} aria-describedby={!!f.currentPassword ? 'pw-cur-err' : undefined} />
          {f.currentPassword && (
            <p id="pw-cur-err" className={styles.err}>
              {f.currentPassword}
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label htmlFor="pw-new">New password</label>
          <input id="pw-new" name="newPassword" type="password" className={styles.input} required minLength={10} autoComplete="new-password" aria-invalid={!!f.newPassword} aria-describedby={!!f.newPassword ? 'pw-new-err' : undefined} />
          {f.newPassword && (
            <p id="pw-new-err" className={styles.err}>
              {f.newPassword}
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label htmlFor="pw-confirm">Repeat new password</label>
          <input id="pw-confirm" name="confirmPassword" type="password" className={styles.input} required autoComplete="new-password" aria-invalid={!!f.confirmPassword} aria-describedby={!!f.confirmPassword ? 'pw-confirm-err' : undefined} />
          {f.confirmPassword && (
            <p id="pw-confirm-err" className={styles.err}>
              {f.confirmPassword}
            </p>
          )}
        </div>
      </div>
      <p className={styles.hint}>Changing your password logs you out on every device, this one too.</p>
      <div className={styles.actions}>
        <button type="submit" className="btn btn--solid" disabled={pending}>
          {pending ? 'Changing…' : 'Change password'}
        </button>
        {!state.ok && <Message state={state} />}
      </div>
    </form>
  );
}

export function DeleteAccount({ hasPassword }: { hasPassword: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState<FormResult, FormData>(deleteAccountAction, {});
  return (
    <section className={styles.section} aria-labelledby="p-del" style={{ borderColor: '#f0b8b1' }}>
      <div className={styles.sectionHead}>
        <h2 id="p-del">Delete my account</h2>
      </div>
      <p className={styles.hint}>
        We remove your name, phone, email, saved addresses, bag, wishlist and login, and log you out everywhere. Your past orders and invoices are kept, as tax law requires, including the
        delivery address and contact details recorded on them. This can’t be undone.
      </p>
      <div className={styles.actions} style={{ marginTop: 12 }}>
        <button type="button" className={`btn ${styles.small}`} onClick={() => dialog.current?.showModal()}>
          Delete my account…
        </button>
        {!state.ok && <Message state={state} />}
      </div>
      <dialog ref={dialog} className={styles.dialog} aria-labelledby="del-title">
        <form action={action} className={styles.dialogBody} onSubmit={() => setTimeout(() => dialog.current?.close(), 0)}>
          <h2 id="del-title">Delete your account?</h2>
          <p className={styles.hint}>This can’t be undone.</p>
          {hasPassword ? (
            <div className={styles.field}>
              <label htmlFor="del-pw">Your password</label>
              <input id="del-pw" name="password" type="password" className={styles.input} required autoComplete="current-password" />
            </div>
          ) : (
            <div className={styles.field}>
              <label htmlFor="del-email">Type your email address to confirm</label>
              <input id="del-email" name="confirmEmail" type="email" className={styles.input} required autoComplete="off" />
            </div>
          )}
          <div className={styles.actions}>
            <button type="submit" className="btn btn--solid" disabled={pending} style={{ background: '#b42318', borderColor: '#b42318' }}>
              {pending ? 'Deleting…' : 'Delete my account'}
            </button>
            <button type="button" className={`btn ${styles.small}`} onClick={() => dialog.current?.close()}>
              Keep my account
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
