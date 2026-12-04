import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Bodoni_Moda, Inter } from 'next/font/google';
import '../styles.css';
import { indexingAllowed } from '@/lib/seo';
import { siteUrl } from '@/lib/site';
import { OfflineBanner } from '@/components/OfflineBanner';

const bodoni = Bodoni_Moda({ subsets: ['latin'], axes: ['opsz'], variable: '--font-bodoni', display: 'swap' });
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'Modern Closet', template: '%s · Modern Closet' },
  description: "Modern Closet: men's clothing for the way you actually live.",
  applicationName: 'Modern Closet',
  openGraph: { type: 'website', siteName: 'Modern Closet', locale: 'en_IN' },
  twitter: { card: 'summary_large_image' },
  // Deploys that may not be indexed (local, previews) say noindex on every page too, not just in robots.txt.
  robots: indexingAllowed() ? undefined : { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={`${bodoni.variable} ${inter.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <OfflineBanner />
        {children}
      </body>
    </html>
  );
}
