import type { ReactNode } from 'react';
import { Nav } from '@/components/Nav';
import { Footer } from '@/components/Footer';
import { AnnouncementBar } from '@/components/AnnouncementBar';
import { getHomeContent } from '@/server/content/content';

/** Shop pages share the landing page's nav and footer (without the intro animation). */
export default async function ShopLayout({ children }: { children: ReactNode }) {
  const { announcement } = await getHomeContent();
  return (
    <>
      <AnnouncementBar announcement={announcement} />
      <Nav instant />
      <main id="main">{children}</main>
      <Footer />
    </>
  );
}
