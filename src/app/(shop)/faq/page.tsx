import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from '@/components/content/content.module.css';
import { policyFacts } from '@/server/content/policies';

export const metadata: Metadata = {
  title: 'FAQ',
  description: 'Answers about orders, payment, shipping, returns, sizing and your Modern Closet account.',
  alternates: { canonical: '/faq' },
};

// No FAQPage structured data: Google shows FAQ rich results only for government and health sites now.

type QA = { q: string; a: ReactNode };

export default async function FaqPage() {
  const f = await policyFacts();
  const groups: { title: string; items: QA[] }[] = [
    {
      title: 'Orders and payment',
      items: [
        { q: 'How do I pay?', a: 'Online at checkout through Razorpay: UPI, cards, net banking and wallets. Your payment details go straight to Razorpay; we never see them.' },
        { q: 'Do you offer cash on delivery?', a: 'Not yet. All orders are paid online.' },
        { q: 'Do I need an account to order?', a: 'No. You can check out as a guest with your email and phone number. An account saves your addresses and keeps your orders in one place.' },
        {
          q: 'My payment went through but I didn’t get a confirmation.',
          a: (
            <>
              Payments can take a few minutes to confirm. If you still have no email after 30 minutes, check spam, then <Link href="/contact">contact us</Link> with the time and amount. If an
              order couldn’t be completed, the money is refunded automatically.
            </>
          ),
        },
        { q: 'Will I get a GST invoice?', a: 'Yes, for every paid order. Download it from your order page.' },
      ],
    },
    {
      title: 'Shipping and tracking',
      items: [
        {
          q: 'How much is shipping?',
          a: `${f.flatFee} per order${f.freeShippingFrom ? `, free from ${f.freeShippingFrom}` : ''}. Some remote pincodes have their own charge, always shown before you pay.`,
        },
        { q: 'How long does delivery take?', a: `Usually ${f.daysMin}–${f.daysMax} working days after payment. Check your pincode on any product page.` },
        {
          q: 'Where is my order?',
          a: (
            <>
              We email the courier and tracking number when it ships. You can also use <Link href="/track">track your order</Link> with your order number.
            </>
          ),
        },
        { q: 'Do you ship outside India?', a: 'Not at the moment.' },
      ],
    },
    {
      title: 'Returns and exchanges',
      items: [
        {
          q: 'Can I return something?',
          a: (
            <>
              {f.returnDays > 0 ? `Yes, within ${f.returnDays} days of delivery, unused and with tags. ` : 'We’re not accepting returns right now. '}
              Final-sale items can’t be returned. See the <Link href="/returns-policy">returns policy</Link>.
            </>
          ),
        },
        { q: 'Can I exchange for another size?', a: 'Yes, for another size of the same item and colour while it’s in stock. Choose “Return or exchange” on your order.' },
        { q: 'When do I get my refund?', a: 'We start it once the items reach us and pass our check. Banks usually take 5–7 working days to show it.' },
        {
          q: 'Can I cancel my order?',
          a: (
            <>
              Yes, until we start packing it. See the <Link href="/cancellation-policy">cancellation policy</Link>.
            </>
          ),
        },
      ],
    },
    {
      title: 'Sizing and products',
      items: [
        { q: 'How do I find my size?', a: 'Every product has a size guide in centimetres and inches, and many show what other buyers said about the fit.' },
        { q: 'A size is sold out. Will it come back?', a: 'Choose the size and tap “Notify me”. We email you once when it’s back.' },
        { q: 'Is website stock the same as in stores?', a: 'No, they’re separate. Call the store to check before you visit.' },
      ],
    },
    {
      title: 'Your account',
      items: [
        { q: 'I forgot my password.', a: <>Use <Link href="/forgot-password">forgot password</Link> on the login page. The link works for one hour.</> },
        { q: 'How do I delete my account?', a: <>From <Link href="/account/profile">your profile</Link>. We keep order and invoice records the law requires.</> },
      ],
    },
  ];

  return (
    <div className={styles.page}>
      <p className={styles.eyebrow}>Help</p>
      <h1 className={styles.title}>
        Questions, <em>answered</em>
      </h1>
      <p className={styles.lede}>
        Can’t find it here? <Link href="/contact">Contact us</Link>.
      </p>
      {groups.map((g) => (
        <section key={g.title}>
          <h2 className={styles.faqGroup}>{g.title}</h2>
          <div className={styles.faq}>
            {g.items.map((x) => (
              <details key={x.q}>
                <summary>{x.q}</summary>
                <div>{x.a}</div>
              </details>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
