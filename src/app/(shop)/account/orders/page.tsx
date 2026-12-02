import type { Metadata } from 'next';
import Link from 'next/link';
import styles from '@/components/account/account.module.css';
import { OrderList } from '@/components/account/OrderList';
import { requireUser } from '@/server/auth/session';
import { listMyOrders } from '@/server/account/orders';

export const metadata: Metadata = { title: 'Your orders', robots: { index: false, follow: false } };

export default async function MyOrdersPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireUser({ redirect: true });
  const sp = await searchParams;
  const page = Number.parseInt(sp.page ?? '1', 10) || 1;
  const { rows, total, pages, page: current } = await listMyOrders(user.id, page);

  return (
    <>
      <h1 className={styles.title}>
        Your <em>orders</em>
      </h1>
      <p className={styles.lede}>{total === 0 ? 'Nothing here yet.' : `${total} ${total === 1 ? 'order' : 'orders'}`}</p>
      {rows.length === 0 ? (
        <div className={styles.empty}>
          <span>When you place an order it will show up here.</span>
          <Link href="/shop" className="btn btn--solid">
            Start shopping
          </Link>
        </div>
      ) : (
        <>
          <OrderList orders={rows} />
          {pages > 1 && (
            <nav className={styles.pager} aria-label="Pages">
              {current > 1 ? <Link href={`/account/orders?page=${current - 1}`}>← Newer</Link> : <span />}
              <span>
                Page {current} of {pages}
              </span>
              {current < pages ? <Link href={`/account/orders?page=${current + 1}`}>Older →</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </>
  );
}
