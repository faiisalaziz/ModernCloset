import type { Metadata } from 'next';
import Link from 'next/link';
import { CheckoutForm } from '@/components/checkout/CheckoutForm';
import styles from '@/components/checkout/checkout.module.css';
import { db } from '@/lib/db';
import { INDIAN_STATES } from '@/lib/india';
import { getCurrentUser } from '@/server/auth/session';
import { sessionIsBlocked } from '@/server/checkout/http';
import { cookies } from 'next/headers';
import { peekCart } from '@/server/cart/cart';
import { CART_COOKIE, readCartToken } from '@/server/cart/cookie';

export const metadata: Metadata = { title: 'Checkout', robots: { index: false, follow: false } };

export default async function CheckoutPage() {
  const [user, blocked, jar] = await Promise.all([getCurrentUser(), sessionIsBlocked(), cookies()]);
  // Known-empty bag: say so straight away instead of drawing the form and swapping it out (layout shift).
  const bag = await peekCart({ userId: user?.id ?? null, token: readCartToken(jar.get(CART_COOKIE)?.value) });
  const empty = bag !== null && bag.lines.length === 0;
  const addresses = user ? await db.address.findMany({ where: { userId: user.id }, orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }], take: 10 }) : [];

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>
        Check<em>out</em>
      </h1>
      <p className={styles.lede}>Contact, address, review. Payment is the next step.</p>

      {empty ? (
        <div className={styles.warn} style={{ marginTop: 24 }}>
          <b>Your bag is empty.</b>
          <Link href="/shop" className="btn btn--solid" style={{ justifySelf: 'start' }}>
            Start shopping
          </Link>
        </div>
      ) : blocked ? (
        <div className={styles.alert} role="alert" style={{ marginTop: 24 }}>
          <span>This account can’t place orders. Please contact us if you think this is a mistake.</span>
        </div>
      ) : (
        <>
          {user && !user.emailVerified && (
            <div className={styles.warn} role="status" style={{ marginTop: 24 }}>
              <span>
                <b>Verify your email to place an order.</b> We sent a link to {user.email} when you signed up.
              </span>
              <Link href="/verify-email" className={`btn ${styles.small}`} style={{ justifySelf: 'start' }}>
                Verify or resend the link
              </Link>
            </div>
          )}
          <CheckoutForm
            user={user ? { email: user.email, phone: user.phone, verified: !!user.emailVerified } : null}
            savedAddresses={addresses.map((a) => ({ id: a.id, fullName: a.fullName, phone: a.phone, line1: a.line1, line2: a.line2, landmark: a.landmark, city: a.city, state: a.state, pincode: a.pincode, isDefault: a.isDefault }))}
            states={INDIAN_STATES.map((s) => s.name)}
          />
        </>
      )}
    </div>
  );
}
