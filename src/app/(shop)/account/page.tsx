import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/account/account.module.css';
import { OrderList } from '@/components/account/OrderList';
import { requireUser } from '@/server/auth/session';
import { listMyAddresses } from '@/server/account/addresses';
import { listMyOrders } from '@/server/account/orders';

export const metadata: Metadata = { title: 'Your account', robots: { index: false, follow: false } };

export default async function AccountOverview() {
  const user = await requireUser({ redirect: true });
  const [{ rows, total }, addresses] = await Promise.all([listMyOrders(user.id, 1), listMyAddresses(user.id)]);
  const first = user.name?.split(' ')[0];

  return (
    <>
      <h1 className={styles.title}>
        Hi{first ? <>, <em>{first}</em></> : ''}
      </h1>
      <p className={styles.lede}>{user.email}</p>

      {!user.emailVerified && (
        <div className={styles.section} role="status" style={{ background: '#fff4d6', borderColor: '#e0b84a' }}>
          <b>Please verify your email.</b> You’ll need it to place orders.{' '}
          <Link href="/verify-email" style={{ textDecoration: 'underline' }}>
            Verify or resend the link
          </Link>
        </div>
      )}

      <div className={styles.cards}>
        <Link href="/account/orders" className={styles.card}>
          <b>Orders</b>
          <span>{total === 0 ? 'No orders yet' : `${total} ${total === 1 ? 'order' : 'orders'}`}</span>
        </Link>
        <Link href="/account/addresses" className={styles.card}>
          <b>Addresses</b>
          <span>{addresses.length === 0 ? 'None saved yet' : `${addresses.length} saved`}</span>
        </Link>
        <Link href="/account/profile" className={styles.card}>
          <b>Profile</b>
          <span>Name, phone and password</span>
        </Link>
        <Link href="/shop" className={styles.card}>
          <b>Shop</b>
          <span>See what’s new</span>
        </Link>
      </div>

      <section className={styles.section} aria-labelledby="recent">
        <div className={styles.sectionHead}>
          <h2 id="recent">Recent orders</h2>
          {total > 3 && <Link href="/account/orders">View all</Link>}
        </div>
        {rows.length === 0 ? (
          <div className={styles.empty}>
            <span>You haven’t ordered anything yet.</span>
            <Link href="/shop" className="btn btn--solid">
              Start shopping
            </Link>
          </div>
        ) : (
          <OrderList orders={rows.slice(0, 3)} />
        )}
      </section>
    </>
  );
}
