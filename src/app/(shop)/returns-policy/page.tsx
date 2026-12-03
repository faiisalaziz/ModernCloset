import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactLine, PolicyPage, Todo } from '@/components/content/Policy';
import { policyFacts } from '@/server/content/policies';

export const metadata: Metadata = {
  title: 'Returns and refunds policy',
  description: 'How to return or exchange a Modern Closet order, and how refunds work.',
  alternates: { canonical: '/returns-policy' },
};

export default async function ReturnsPolicyPage() {
  const f = await policyFacts();
  const open = f.returnDays > 0;
  return (
    <PolicyPage title="Returns and refunds" current="/returns-policy" intro="Not the right fit? Here’s how returns, size exchanges and refunds work.">
      <h2>How long you have</h2>
      {open ? (
        <p>
          You can ask for a return or a size exchange until the end of the <b>{f.returnDays}th day after delivery</b> (India time). After that, the option disappears from your order.
        </p>
      ) : (
        <p>We’re not accepting returns at the moment. If an item arrives damaged or wrong, contact us and we’ll put it right.</p>
      )}

      <h2>What can be returned</h2>
      <ul>
        <li>Items must be unused, unwashed and unaltered, with their original tags and packaging.</li>
        <li>
          Some items are <b>final sale</b> and can’t be returned (for example innerwear, socks or sale items). This is shown on the product page before you buy.
        </li>
        <li>If any item, final sale or not, arrives damaged, defective or not what you ordered, contact us within 48 hours of delivery with photos and we’ll put it right.</li>
      </ul>

      <h2>How to return or exchange</h2>
      <ol>
        <li>
          Open the order in <Link href="/account/orders">your account</Link> (guests: use the link in your order email) and choose <b>Return or exchange</b>.
        </li>
        <li>Pick the items and quantities, a reason, and whether you want a refund or a different size. You can add up to three photos.</li>
        <li>We review the request, usually within one working day, and email you. We either arrange a pickup or ask you to send the parcel to us.</li>
        <li>When the items reach us, we check them. Items that don’t meet the conditions above are sent back to you.</li>
      </ol>

      <h2>Exchanges</h2>
      <p>
        You can exchange for another size of the same item and colour while that size is in stock. We hold the new size for you from the moment we approve the request and ship it free once the original
        reaches us. For a different item or colour, return it for a refund and place a new order.
      </p>

      <h2>Refunds</h2>
      <ul>
        <li>We refund exactly what you paid for the returned items, including GST and after any coupon discount.</li>
        <li>
          {f.refundShipping
            ? 'The shipping charge is refunded too when you return the whole order.'
            : 'The original shipping charge isn’t refunded.'}
        </li>
        <li>Refunds go back to the original payment method (card, UPI, net banking or wallet) through our payment partner, Razorpay. We start the refund once the items reach us and pass the check.</li>
        <li>
          Your bank usually shows the money within 5–7 working days after we start the refund <Todo>confirm the timeline with Razorpay for your account</Todo>.
        </li>
      </ul>

      <h2>Return shipping</h2>
      <p>
        <Todo>Say who pays for return shipping (e.g. free pickup, or a fee deducted from the refund) and whether self-shipped returns are reimbursed.</Todo>
      </p>

      <h2>Cancelling instead</h2>
      <p>
        If your order hasn’t been packed yet, you may be able to cancel it instead: see our <Link href="/cancellation-policy">cancellation policy</Link>.
      </p>

      <h2>Questions</h2>
      <ContactLine f={f} />
    </PolicyPage>
  );
}
