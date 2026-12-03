import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactLine, Fact, PolicyPage, SellerBlock, Todo } from '@/components/content/Policy';
import { policyFacts } from '@/server/content/policies';

export const metadata: Metadata = {
  title: 'Terms of use',
  description: 'The terms for using the Modern Closet website and buying from us.',
  alternates: { canonical: '/terms' },
};

// NOTE FOR THE OWNER: a starting draft, not legal advice. Have a lawyer review it (Consumer Protection Act,
// 2019 and E-Commerce Rules, 2020; IT Act, 2000; Indian Contract Act, 1872) before launch.

export default async function TermsPage() {
  const f = await policyFacts();
  return (
    <PolicyPage title="Terms of use" current="/terms" intro="The agreement between you and us when you use this site or buy from it.">
      <h2>About us</h2>
      <p>This website is operated by:</p>
      <SellerBlock f={f} />
      <p>By using the site or placing an order you agree to these terms, our <Link href="/privacy">privacy policy</Link> and the shipping, returns and cancellation policies linked below.</p>

      <h2>Your account</h2>
      <ul>
        <li>You must give true details and keep your password private. You are responsible for orders placed from your account.</li>
        <li>You can also order as a guest, using your email and phone number.</li>
        <li>We may suspend accounts used for fraud, abuse or to break these terms.</li>
      </ul>

      <h2>Products and prices</h2>
      <ul>
        <li>All prices are in Indian rupees and include GST unless shown otherwise. Shipping is shown separately at checkout.</li>
        <li>We try to show colours and details accurately, but screens differ and small variations are possible. Size guides are on each product page.</li>
        <li>
          Prices and stock can change until you pay. If a price changes while you’re checking out, we show you the new price before you pay. If a price was clearly shown in error, we may cancel the
          order and refund you in full.
        </li>
        <li>You can buy up to {f.maxQty} of each item per order, so more people get a chance at limited stock.</li>
      </ul>

      <h2>Orders and payment</h2>
      <ul>
        <li>Your order is accepted once payment is confirmed by our payment partner, Razorpay, and we email you the confirmation.</li>
        <li>Unpaid orders are cancelled after {f.expiryMinutes} minutes and their items go back on sale.</li>
        <li>Coupons have their own conditions, shown when you apply them. Only one coupon per order.</li>
        <li>We issue a GST invoice for every paid order, available from your order page.</li>
      </ul>

      <h2>Delivery, returns and cancellations</h2>
      <p>
        See our <Link href="/shipping-policy">shipping and delivery</Link>, <Link href="/returns-policy">returns and refunds</Link> and{' '}
        <Link href="/cancellation-policy">cancellation</Link> policies. They form part of these terms.
      </p>

      <h2>Reviews and content you send</h2>
      <p>Reviews must be honest and about the product. We may decline or remove reviews that are abusive, off-topic, contain personal details or advertising. By posting a review you allow us to show it on this site.</p>

      <h2>Our content</h2>
      <p>The text, photos, logo and design of this site belong to us or our licensors. Please don’t copy or reuse them without permission.</p>

      <h2>Liability</h2>
      <p>
        Nothing in these terms limits your rights as a consumer under Indian law. Apart from that, we aren’t responsible for indirect losses, and our total liability for an order is limited to the
        amount you paid for it. <Todo>lawyer to confirm the limitation wording</Todo>
      </p>

      <h2>Governing law</h2>
      <p>
        These terms are governed by the laws of India. Courts at <Todo>city</Todo> have jurisdiction, without affecting your right to approach a consumer commission.
      </p>

      <h2>Grievances</h2>
      <p>
        Grievance officer: <Fact value={f.grievanceName} missing="grievance officer name (Admin › Settings)" />,{' '}
        <Fact value={f.grievanceEmail} missing="grievance officer email (Admin › Settings)" />. We acknowledge complaints within 48 hours and aim to resolve them within one month.
      </p>

      <h2>Changes</h2>
      <p>We may update these terms. The version shown when you place an order applies to that order.</p>

      <h2>Contact</h2>
      <ContactLine f={f} />
    </PolicyPage>
  );
}
