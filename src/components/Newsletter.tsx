'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { newsletterAction, type NewsletterState } from '@/app/actions/public';
import { HONEYPOT_FIELD } from '@/lib/contact/constants';

// Sign-ups are stored with the consent wording (NEWSLETTER_CONSENT). Nothing is emailed yet.
export function Newsletter({ source = 'footer' }: { source?: 'home' | 'footer' }) {
  const [state, action, pending] = useActionState<NewsletterState, FormData>(newsletterAction, {});

  return (
    <section className="newsletter" id="join" aria-labelledby="newsletter-title">
      <div>
        <h2 id="newsletter-title">Get first access to every drop</h2>
        <p className="newsletter__lede">New pieces arrive in small batches. Be the first to know.</p>
      </div>
      {state.ok ? (
        <p className="newsletter__thanks" role="status">
          You&apos;re on the list.
        </p>
      ) : (
        <div className="newsletter__side">
          <form className="newsletter__form" action={action} key={state.email ?? ''}>
            <label htmlFor="newsletter-email" className="visually-hidden">
              Email address
            </label>
            <input id="newsletter-email" type="email" name="email" required maxLength={254} placeholder="Your email" defaultValue={state.email} aria-invalid={state.ok === false} aria-describedby="newsletter-note" />
            <input type="hidden" name="source" value={source} />
            <input name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" aria-hidden="true" className="newsletter__trap" defaultValue="" />
            <button className="btn btn--solid" type="submit" disabled={pending}>
              {pending ? 'Joining…' : 'Join the list'}
            </button>
          </form>
          <p className="newsletter__note" id="newsletter-note" role={state.ok === false ? 'alert' : undefined}>
            {state.ok === false ? (
              state.message
            ) : (
              <>
                Drops and offers only. Opt out any time. <Link href="/privacy">Privacy</Link>
              </>
            )}
          </p>
        </div>
      )}
    </section>
  );
}
