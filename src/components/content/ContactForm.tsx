'use client';

import { useActionState } from 'react';
import { contactAction, type ContactState } from '@/app/actions/public';
import account from '@/components/account/account.module.css';
import { CONTACT_TOPICS, HONEYPOT_FIELD } from '@/lib/contact/constants';
import styles from './content.module.css';

export function ContactForm({ name = '', email = '' }: { name?: string; email?: string }) {
  const [state, action, pending] = useActionState<ContactState, FormData>(contactAction, {});
  if (state.ok)
    return (
      <div className={styles.thanks} role="status">
        <h2>Message sent</h2>
        <p style={{ margin: 0 }}>{state.message}</p>
      </div>
    );

  const e = state.errors ?? {};
  const v = state.values ?? { name, email, phone: '', topic: '', orderNumber: '', message: '' };
  const err = (k: string) =>
    e[k] ? (
      <p id={`c-${k}-err`} className={account.err}>
        {e[k]}
      </p>
    ) : null;
  const a11y = (k: string) => ({ 'aria-invalid': !!e[k], 'aria-describedby': e[k] ? `c-${k}-err` : undefined });

  return (
    // key: React resets a form after an action, so re-mount it with the typed values.
    <form key={JSON.stringify(v)} action={action} className={account.form} noValidate aria-label="Contact us">
      <div className={account.grid2}>
        <div className={account.field}>
          <label htmlFor="c-name">Your name</label>
          <input id="c-name" name="name" className={account.input} defaultValue={v.name} required maxLength={80} autoComplete="name" {...a11y('name')} />
          {err('name')}
        </div>
        <div className={account.field}>
          <label htmlFor="c-email">Email</label>
          <input id="c-email" name="email" type="email" className={account.input} defaultValue={v.email} required maxLength={254} autoComplete="email" {...a11y('email')} />
          {err('email')}
        </div>
        <div className={account.field}>
          <label htmlFor="c-phone">Phone (optional)</label>
          <input id="c-phone" name="phone" type="tel" className={account.input} defaultValue={v.phone} maxLength={20} autoComplete="tel" {...a11y('phone')} />
          {err('phone')}
        </div>
        <div className={account.field}>
          <label htmlFor="c-topic">What’s it about?</label>
          <select id="c-topic" name="topic" className={`${account.input} ${styles.select}`} defaultValue={v.topic} required {...a11y('topic')}>
            <option value="" disabled>
              Choose one
            </option>
            {CONTACT_TOPICS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          {err('topic')}
        </div>
        <div className={`${account.field} ${account.full}`}>
          <label htmlFor="c-order">Order number (if it’s about an order)</label>
          <input id="c-order" name="orderNumber" className={account.input} defaultValue={v.orderNumber} maxLength={30} placeholder="WEB-2026-000123" autoComplete="off" {...a11y('orderNumber')} />
          {err('orderNumber')}
        </div>
        <div className={`${account.field} ${account.full}`}>
          <label htmlFor="c-message">Message</label>
          <textarea id="c-message" name="message" className={`${account.input} ${styles.textarea}`} defaultValue={v.message} required minLength={10} maxLength={3000} {...a11y('message')} />
          {err('message')}
        </div>
      </div>
      <div className={styles.trap} aria-hidden="true">
        <label htmlFor="c-website">Leave this empty</label>
        <input id="c-website" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      <p className={account.hint}>
        We use these details only to answer you. See our <a href="/privacy">privacy policy</a>.
      </p>
      <div className={account.actions}>
        <button type="submit" className="btn btn--solid" disabled={pending}>
          {pending ? 'Sending…' : 'Send message'}
        </button>
      </div>
      {state.ok === false && (
        <p className={account.err} role="alert">
          {state.message}
        </p>
      )}
    </form>
  );
}
