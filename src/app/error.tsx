'use client';

import Link from 'next/link';
import { ErrorScreen } from '@/components/content/ErrorScreen';

// Errors on pages outside the shop group (e.g. the homepage). The root layout still renders.
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main">
      <ErrorScreen
        code="Oops."
        title="Something went wrong"
        actions={
          <>
            <button type="button" className="btn btn--solid" onClick={() => reset()}>
              Try again
            </button>
            <Link className="btn" href="/shop">
              Go to the shop
            </Link>
          </>
        }
      >
        Our side, not yours. Please try again in a moment.
        {error.digest && (
          <>
            <br />
            <small>Reference: {error.digest}</small>
          </>
        )}
      </ErrorScreen>
    </main>
  );
}
