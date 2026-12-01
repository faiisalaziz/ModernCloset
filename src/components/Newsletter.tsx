'use client';

import { useState, type FormEvent } from 'react';

export function Newsletter() {
  const [joined, setJoined] = useState(false);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // TODO: wire to your mailing-list provider.
    setJoined(true);
  }

  return (
    <section className="section newsletter" id="join">
      <h2>Get first access to every drop.</h2>
      {joined ? (
        <p className="newsletter__thanks" role="status">
          You&apos;re on the list.
        </p>
      ) : (
        <form className="newsletter__form" onSubmit={handleSubmit}>
          <label htmlFor="email" className="visually-hidden">
            Email address
          </label>
          <input id="email" type="email" name="email" required placeholder="Your email" />
          <button className="btn btn--light" type="submit">
            Join the list
          </button>
        </form>
      )}
    </section>
  );
}
