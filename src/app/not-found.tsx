import type { Metadata } from 'next';
import { ErrorScreen } from '@/components/content/ErrorScreen';
import { Nav } from '@/components/Header';
import { Footer } from '@/components/Sections';

// Site-wide 404 (any unknown address outside the shop pages). Real 404 status; never indexed.
export const metadata: Metadata = { title: 'Page not found', robots: { index: false, follow: true } };

export default function NotFound() {
  return (
    <>
      <Nav instant />
      <main id="main">
        <ErrorScreen code="404" title="This page has wandered off">
          The link may be old or mistyped. Everything we sell is in the shop.
        </ErrorScreen>
      </main>
      <Footer />
    </>
  );
}
