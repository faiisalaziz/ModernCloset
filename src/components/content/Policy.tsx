import Link from 'next/link';
import type { ReactNode } from 'react';
import { POLICIES_UPDATED, POLICY_PAGES } from '@/lib/content/pages';
import type { PolicyFacts } from '@/server/content/policies';
import styles from './content.module.css';

const updated = new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(`${POLICIES_UPDATED}T00:00:00+05:30`));

/** A placeholder the store owner (or their lawyer) must replace before launch. Highlighted on purpose. */
export function Todo({ children }: { children: ReactNode }) {
  return <span className={styles.todo}>TODO: {children}</span>;
}

/** Shows the value from Settings, or a TODO naming the setting to fill in. */
export function Fact({ value, missing }: { value: string | null | undefined; missing: string }) {
  return value ? <>{value}</> : <Todo>{missing}</Todo>;
}

export function PolicyPage({ title, current, intro, children }: { title: ReactNode; current: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <div className={`${styles.page} ${styles.narrow}`}>
      <p className={styles.eyebrow}>Policies</p>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.updated}>Last updated {updated}</p>
      <nav aria-label="Policies">
        <ul className={styles.toc}>
          {POLICY_PAGES.map((p) => (
            <li key={p.href}>
              <Link href={p.href} aria-current={p.href === current ? 'page' : undefined}>
                {p.title}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {intro && <p className={styles.lede}>{intro}</p>}
      <div className={styles.prose}>{children}</div>
    </div>
  );
}

/** "Contact us" block shared by the policies. */
export function ContactLine({ f }: { f: PolicyFacts }) {
  return (
    <p>
      Write to us through our <Link href="/contact">contact page</Link>
      {f.email && (
        <>
          , by email at <a href={`mailto:${f.email}`}>{f.email}</a>
        </>
      )}
      {f.phone && <>, or call {f.phone}</>}
      {f.hours && <> ({f.hours})</>}.
    </p>
  );
}

export function SellerBlock({ f }: { f: PolicyFacts }) {
  return (
    <p>
      {f.businessName}
      <br />
      <span style={{ whiteSpace: 'pre-line' }}>
        <Fact value={f.address} missing="registered address (Admin › Settings)" />
      </span>
      <br />
      GSTIN: <Fact value={f.gstin} missing="GSTIN (Admin › Settings)" />
    </p>
  );
}
