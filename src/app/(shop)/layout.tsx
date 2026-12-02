import type { ReactNode } from 'react';
import { Nav } from '@/components/Header';
import { Footer } from '@/components/Sections';

/** Shop pages share the landing page's nav and footer (without the intro animation). */
export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Nav instant />
      <main id="main">{children}</main>
      <Footer />
    </>
  );
}
