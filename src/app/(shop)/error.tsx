'use client';

import Link from 'next/link';
import { ErrorScreen } from '@/components/content/ErrorScreen';

// Shop pages that fail to load. Shows no error details (the digest is in the server logs).
export default function ShopError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ErrorScreen
      code="Oops."
      title="Something went wrong"
      actions={
        <>
          <button type="button" className="btn btn--solid" onClick={() => reset()}>
            Try again
          </button>
          <Link className="btn" href="/">
            Back to home
          </Link>
        </>
      }
    >
      We couldn’t load this page. Please try again in a moment.
      {error.digest && (
        <>
          <br />
          <small>Reference: {error.digest}</small>
        </>
      )}
    </ErrorScreen>
  );
}
