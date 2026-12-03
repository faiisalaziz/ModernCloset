import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactForm } from '@/components/content/ContactForm';
import styles from '@/components/content/content.module.css';
import { getCurrentUser } from '@/server/auth/session';
import { getSettings } from '@/server/settings';

export const metadata: Metadata = {
  title: 'Contact us',
  description: 'Questions about an order, a size or our stores? Write to Modern Closet customer care.',
  alternates: { canonical: '/contact' },
};

export default async function ContactPage() {
  const [s, user] = await Promise.all([getSettings(), getCurrentUser()]);
  const phoneHref = s['contact.phone'].replace(/[^+0-9]/g, '');
  return (
    <div className={styles.page}>
      <p className={styles.eyebrow}>Customer care</p>
      <h1 className={styles.title}>
        Talk to <em>us</em>
      </h1>
      <p className={styles.lede}>
        Questions about an order, a size or a return? Send us a message and a real person will reply. For order updates you can also{' '}
        <Link href="/track" style={{ textDecoration: 'underline' }}>
          track your order
        </Link>
        .
      </p>
      <div className={styles.split}>
        <ContactForm name={user?.name ?? ''} email={user?.email ?? ''} />
        <aside>
          <div className={styles.card}>
            <h2>Reach us</h2>
            {s['contact.email'] && (
              <p>
                Email: <a href={`mailto:${s['contact.email']}`}>{s['contact.email']}</a>
              </p>
            )}
            {s['contact.phone'] && (
              <p>
                Phone: <a href={`tel:${phoneHref}`}>{s['contact.phone']}</a>
              </p>
            )}
            {s['contact.hours'] && <p className={styles.muted}>{s['contact.hours']}</p>}
            {!s['contact.email'] && !s['contact.phone'] && <p className={styles.muted}>Use the form and we’ll reply by email.</p>}
            <p className={styles.muted}>
              Before writing, the <Link href="/faq">FAQ</Link> may already have the answer.
            </p>
          </div>
          <div className={styles.card}>
            <h3>Visit a store</h3>
            <p>
              Try things on in person. <Link href="/stores">Find a store</Link>.
            </p>
          </div>
          <div className={styles.card}>
            <h3>Grievance officer</h3>
            {s['legal.grievanceName'] ? (
              <p>
                {s['legal.grievanceName']}
                {s['legal.grievanceEmail'] && (
                  <>
                    <br />
                    <a href={`mailto:${s['legal.grievanceEmail']}`}>{s['legal.grievanceEmail']}</a>
                  </>
                )}
              </p>
            ) : (
              <p>
                <span className={styles.todo}>TODO: add the grievance officer in Admin › Settings</span>
              </p>
            )}
            <p className={styles.muted}>We acknowledge complaints within 48 hours and resolve them within one month.</p>
          </div>
          <div className={styles.card}>
            <h3>{s['business.name']}</h3>
            {s['business.address'] ? (
              <p style={{ whiteSpace: 'pre-line' }}>{s['business.address']}</p>
            ) : (
              <p>
                <span className={styles.todo}>TODO: add the registered address in Admin › Settings</span>
              </p>
            )}
            {s['business.gstin'] && <p className={styles.muted}>GSTIN {s['business.gstin']}</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
