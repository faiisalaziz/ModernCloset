'use client';

import '../styles.css';

// Last resort when the root layout itself fails: replaces it, so it brings its own <html> and <body>.
// Plain styles only (fonts and components may be what broke). Uses the site's colour tokens.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-IN">
      <body>
        <main style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', padding: '48px 20px', textAlign: 'center', fontFamily: 'Georgia, serif' }}>
          <div>
            <p style={{ margin: 0, fontSize: 'clamp(96px, 18vw, 200px)', fontWeight: 800, lineHeight: 0.9, color: 'var(--accent)' }}>MC.</p>
            <h1 style={{ fontSize: 36, margin: '12px 0 10px' }}>Something went wrong</h1>
            <p style={{ margin: '0 0 24px', color: 'var(--mute)', fontFamily: 'system-ui, sans-serif' }}>
              The shop hit a problem. Please try again in a moment.
              {error.digest && (
                <>
                  <br />
                  <small>Reference: {error.digest}</small>
                </>
              )}
            </p>
            <button type="button" className="btn btn--solid" onClick={() => reset()}>
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
