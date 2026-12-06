import type { ReactNode } from 'react';
import { Nav } from '@/components/Nav';
import { Footer } from '@/components/Footer';
import { AnnouncementBar } from '@/components/AnnouncementBar';
import { getHomeContent } from '@/server/content/content';

/** Shop pages share the site header and footer. */
export default async function ShopLayout({ children }: { children: ReactNode }) {
  const { announcement } = await getHomeContent();
  return (
    <>
      <AnnouncementBar announcement={announcement} />
      <Nav />
      <main id="main">{children}</main>
      <Footer />
    </>
  );
}
