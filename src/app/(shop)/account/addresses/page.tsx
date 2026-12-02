import type { Metadata } from 'next';
import styles from '@/components/account/account.module.css';
import { AddressBook } from '@/components/account/AddressBook';
import { INDIAN_STATES } from '@/lib/india';
import { requireUser } from '@/server/auth/session';
import { listMyAddresses, MAX_ADDRESSES } from '@/server/account/addresses';

export const metadata: Metadata = { title: 'Your addresses', robots: { index: false, follow: false } };

export default async function AddressesPage() {
  const user = await requireUser({ redirect: true });
  const addresses = await listMyAddresses(user.id);
  return (
    <>
      <h1 className={styles.title}>
        Your <em>addresses</em>
      </h1>
      <p className={styles.lede}>We check each pincode is one we deliver to.</p>
      <AddressBook
        addresses={addresses.map((a) => ({ id: a.id, fullName: a.fullName, phone: a.phone, line1: a.line1, line2: a.line2, landmark: a.landmark, city: a.city, state: a.state, pincode: a.pincode, isDefault: a.isDefault }))}
        states={INDIAN_STATES.map((s) => s.name)}
        max={MAX_ADDRESSES}
      />
    </>
  );
}
