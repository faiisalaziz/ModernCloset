import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactLine, PolicyPage, Todo } from '@/components/content/Policy';
import { policyFacts } from '@/server/content/policies';

export const metadata: Metadata = {
  title: 'Cancellation policy',
  description: 'When and how you can cancel a Modern Closet order, and how cancelled orders are refunded.',
  alternates: { canonical: '/cancellation-policy' },
};

export default async function CancellationPolicyPage() {
  const f = await policyFacts();
  return (
    <PolicyPage title="Cancellations" current="/cancellation-policy" intro="Changed your mind? You can cancel until we start packing your order.">
      <h2>Cancelling an order</h2>
      <ul>
        <li>
          <b>Not paid yet:</b> an order that hasn’t been paid is cancelled automatically after {f.expiryMinutes} minutes, and the items go back on sale. You can also cancel it yourself from your
          account.
        </li>
        <li>
          <b>Paid, not yet packed:</b> open the order in <Link href="/account/orders">your account</Link> and choose <b>Cancel order</b>, or contact us with your order number. We confirm the
          cancellation and refund the full amount, shipping included.
        </li>
        <li>
          <b>Already packed or shipped:</b> the order can’t be cancelled any more. Once it arrives, you can <Link href="/returns-policy">return it</Link> within the return window.
        </li>
      </ul>

      <h2>Refunds for cancelled orders</h2>
      <p>
        We refund the full amount to the original payment method through Razorpay. Your bank usually shows it within 5–7 working days <Todo>confirm with Razorpay</Todo>. We email you when the
        refund has been sent.
      </p>

      <h2>When we cancel</h2>
      <p>Rarely, we may have to cancel an order ourselves, for example if an item turns out to be damaged or out of stock, the pincode can’t be served, or a price was clearly shown in error. If that happens we tell you by email and refund everything you paid.</p>
      <p>
        If you pay after an unpaid order has expired and its items are no longer available, the payment is refunded to you automatically.
      </p>

      <h2>Questions</h2>
      <ContactLine f={f} />
    </PolicyPage>
  );
}
