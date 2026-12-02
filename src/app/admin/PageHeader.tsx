import type { ReactNode } from 'react';
import { EmptyState } from '@/components/admin/EmptyState';
import styles from './admin.module.css';

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={styles.pageHeader}>
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions}
    </div>
  );
}

/** Placeholder for sections that are built in later steps. */
export function ComingSoon({ title, description }: { title: string; description: string }) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <div className={styles.card}>
        <EmptyState title="Coming soon" description={`${title} management is built in a later step. The menu link and access rules are already in place.`} />
      </div>
    </>
  );
}
