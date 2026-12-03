import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactLine, Fact, PolicyPage, SellerBlock, Todo } from '@/components/content/Policy';
import { MESSAGE_RETENTION_DAYS } from '@/server/content/contact';
import { policyFacts } from '@/server/content/policies';

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: 'What personal data Modern Closet collects, why, who we share it with and your rights.',
  alternates: { canonical: '/privacy' },
};

// NOTE FOR THE OWNER: this is a starting draft written from how the site actually works. It is not legal
// advice. Have it reviewed by a lawyer against the Digital Personal Data Protection Act, 2023 and its Rules,
// and the IT Act, 2000 / SPDI Rules, before launch.

export default async function PrivacyPage() {
  const f = await policyFacts();
  return (
    <PolicyPage title="Privacy policy" current="/privacy" intro="What we collect, why, who sees it, how long we keep it, and your rights.">
      <h2>Who we are</h2>
      <p>This site is run by:</p>
      <SellerBlock f={f} />
      <p>
        We are the “data fiduciary” for the personal data described here. <Todo>legal entity type and CIN/registration, if any</Todo>
      </p>

      <h2>What we collect</h2>
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>What</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>You create an account</td>
            <td>Name, email, phone (optional), password (stored only as a secure hash). If you sign in with Google: your Google account’s name and email.</td>
            <td>To give you an account, order history and saved addresses.</td>
          </tr>
          <tr>
            <td>You place an order</td>
            <td>Name, email, phone, delivery and billing address, what you bought and what you paid.</td>
            <td>To deliver your order, send updates, issue a GST invoice and handle returns.</td>
          </tr>
          <tr>
            <td>You pay</td>
            <td>Payment status and reference numbers. Card, UPI and bank details go directly to Razorpay. We never see or store them.</td>
            <td>To confirm payment and make refunds.</td>
          </tr>
          <tr>
            <td>You ask for a return</td>
            <td>Your reason, and photos if you add them.</td>
            <td>To decide and process the return or exchange.</td>
          </tr>
          <tr>
            <td>You write a review</td>
            <td>Your rating, review and fit feedback. The review shows publicly with your first name only.</td>
            <td>To help other shoppers.</td>
          </tr>
          <tr>
            <td>You contact us</td>
            <td>Name, email, phone (optional), order number and your message.</td>
            <td>To answer you.</td>
          </tr>
          <tr>
            <td>You join our list, or ask to hear when a size is back</td>
            <td>Your email, when you agreed and the wording you agreed to.</td>
            <td>To tell you about new drops, or that the size is back. Only with your consent.</td>
          </tr>
          <tr>
            <td>You use the site</td>
            <td>Technical data such as IP address and browser, kept briefly in security logs and rate limits. We store IP addresses with contact messages only in a scrambled (hashed) form.</td>
            <td>To keep the site secure and stop abuse.</td>
          </tr>
        </tbody>
      </table>
      <p>We don’t use advertising or analytics trackers, and we don’t sell your personal data.</p>

      <h2 id="cookies">Cookies and browser storage</h2>
      <p>We use only what the shop needs to work:</p>
      <ul>
        <li>
          <b>Sign-in cookies</b> keep you logged in and protect forms against misuse.
        </li>
        <li>
          <b>Bag cookie</b> (<code>mc_cart</code>) remembers your bag if you aren’t logged in. Guest bags are deleted after 30 days.
        </li>
        <li>
          <b>Browser storage</b> on your device remembers your wishlist (before you log in), recently viewed products and the pincode you checked. It never leaves your device unless you log in, when
          your wishlist is saved to your account.
        </li>
      </ul>
      <p>When you pay, Razorpay’s checkout may set its own cookies, covered by Razorpay’s privacy policy. Because we use no optional cookies, we don’t show a cookie banner. If that changes, we’ll ask for your consent first.</p>

      <h2>Who we share it with</h2>
      <p>Only with the service providers that help us run the shop, and only what each needs:</p>
      <ul>
        <li>Razorpay (payments and refunds)</li>
        <li>Our courier partners (your name, phone and address, to deliver) <Todo>name the couriers</Todo></li>
        <li>Resend (sending our emails)</li>
        <li>Cloudinary (storing images, including return photos)</li>
        <li>Our hosting and database providers <Todo>e.g. Vercel and Neon, and where their servers are</Todo></li>
        <li>Google, if you choose to sign in with Google</li>
      </ul>
      <p>
        We may also disclose data when the law requires it, for example to tax authorities or under a valid order. Some of these providers may process data outside India.{' '}
        <Todo>confirm transfers are allowed under the DPDP Rules</Todo>
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Orders and invoices: as long as tax and accounting law requires <Todo>confirm the period with your CA, e.g. GST records for at least 72 months</Todo>.</li>
        <li>Account details: until you delete your account (see below).</li>
        <li>Contact messages: deleted {MESSAGE_RETENTION_DAYS} days after we’ve dealt with them.</li>
        <li>Guest bags: 30 days. Email delivery logs: 1 year.</li>
        <li>Newsletter sign-ups: until you ask to be removed.</li>
      </ul>

      <h2>Your rights</h2>
      <p>Under India’s Digital Personal Data Protection Act, 2023 you can:</p>
      <ul>
        <li>ask what personal data we hold about you and who we’ve shared it with;</li>
        <li>correct or update it (you can edit your profile and addresses yourself in your account);</li>
        <li>
          have it erased: you can delete your account from <Link href="/account/profile">your profile</Link>. We then remove your addresses, bag, wishlist and sign-in details, but keep the order and
          invoice records the law requires us to keep;
        </li>
        <li>withdraw consent, for example to leave our list, at any time;</li>
        <li>nominate someone to act for you in case of death or incapacity;</li>
        <li>complain to our grievance officer, and then to the Data Protection Board of India.</li>
      </ul>

      <h2>Security</h2>
      <p>Passwords are stored as secure hashes, all traffic is encrypted (HTTPS), payment details are handled only by Razorpay, and staff can see only what their role needs.</p>

      <h2>Children</h2>
      <p>The shop is meant for adults. If you are under 18, please use it with a parent or guardian, who must place the order.</p>

      <h2>Grievance officer</h2>
      <p>
        <Fact value={f.grievanceName} missing="grievance officer name (Admin › Settings)" />
        <br />
        <Fact value={f.grievanceEmail} missing="grievance officer email (Admin › Settings)" />
      </p>
      <p>We acknowledge complaints within 48 hours and aim to resolve them within one month.</p>

      <h2>Changes</h2>
      <p>If we change this policy we’ll update the date at the top, and tell you by email if the change is significant.</p>

      <h2>Contact</h2>
      <ContactLine f={f} />
    </PolicyPage>
  );
}
