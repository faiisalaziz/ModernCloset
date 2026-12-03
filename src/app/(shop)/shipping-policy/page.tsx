import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactLine, PolicyPage, Todo } from '@/components/content/Policy';
import { policyFacts } from '@/server/content/policies';

export const metadata: Metadata = {
  title: 'Shipping and delivery policy',
  description: 'Where Modern Closet delivers, shipping charges, delivery times and tracking.',
  alternates: { canonical: '/shipping-policy' },
};

export default async function ShippingPolicyPage() {
  const f = await policyFacts();
  return (
    <PolicyPage title="Shipping and delivery" current="/shipping-policy" intro="Where we deliver, what it costs and how long it takes.">
      <h2>Where we deliver</h2>
      <p>
        We deliver to addresses in India only. Not every pincode is covered by our courier partners yet: enter your pincode on any product page to check before you order. Checkout also checks it
        and won’t take an order we can’t deliver.
      </p>

      <h2>Shipping charges</h2>
      <ul>
        <li>
          Standard shipping is {f.flatFee} per order
          {f.freeShippingFrom ? (
            <>
              , and <b>free on orders of {f.freeShippingFrom} or more</b> (after any coupon discount)
            </>
          ) : null}
          .
        </li>
        <li>Some remote pincodes have their own charge, shown at checkout before you pay.</li>
        <li>The exact charge is always shown on the checkout page before payment. Shipping is never discounted by coupons.</li>
      </ul>

      <h2>When it arrives</h2>
      <p>
        Orders usually arrive in {f.daysMin}–{f.daysMax} working days after payment. We pack orders on working days (<Todo>your dispatch days and cut-off time, e.g. Mon–Sat, orders paid by 2 pm ship the same day</Todo>).
        Delivery can take longer in remote areas, during sales and festivals, or because of weather and other things outside our control.
      </p>

      <h2>Tracking</h2>
      <p>
        When your order ships, we email you the courier name and tracking (AWB) number. You can also follow it from your account, or with your order number on the{' '}
        <Link href="/track">track your order</Link> page.
      </p>

      <h2>If something goes wrong</h2>
      <ul>
        <li>If the parcel looks damaged or tampered with, please refuse it or note it with the courier, and contact us within 48 hours with photos.</li>
        <li>If delivery fails (wrong address, nobody available), the courier will usually try again. Parcels returned to us are refunded minus the shipping charge.</li>
        <li>If your order hasn’t arrived within {f.daysMax + 3} working days, contact us and we’ll chase it.</li>
      </ul>

      <h2>Cash on delivery</h2>
      <p>We don’t offer cash on delivery at the moment. All orders are paid online at checkout.</p>

      <h2>Questions</h2>
      <ContactLine f={f} />
    </PolicyPage>
  );
}
