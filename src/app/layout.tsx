import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Bodoni_Moda, Inter } from 'next/font/google';
import '../styles.css';
import { siteUrl } from '@/lib/site';

const bodoni = Bodoni_Moda({ subsets: ['latin'], axes: ['opsz'], variable: '--font-bodoni', display: 'swap' });
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: 'Modern Closet', template: '%s · Modern Closet' },
  description: "Modern Closet: men's clothing for the way you actually live.",
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={`${bodoni.variable} ${inter.variable}`}>
      <body>{children}</body>
    </html>
  );
}
