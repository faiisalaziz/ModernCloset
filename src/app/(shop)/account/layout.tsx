import type { ReactNode } from 'react';
import { AccountNav } from '@/components/account/AccountNav';
import styles from '@/components/account/account.module.css';
import { requireUser } from '@/server/auth/session';

/** Account area: logged-in customers only (each page checks again on its own). */
export default async function AccountLayout({ children }: { children: ReactNode }) {
  await requireUser({ redirect: true });
  return (
    <div className={styles.page}>
      <div className={styles.layout}>
        <AccountNav />
        <div>{children}</div>
      </div>
    </div>
  );
}
