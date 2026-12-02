import type { ReactNode } from 'react';
import styles from './ui.module.css';

/** Friendly placeholder for an empty table or a section that has nothing yet. */
export function EmptyState({ title, description, action, icon }: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className={styles.empty}>
      <div className={styles.emptyIcon} aria-hidden="true">
        {icon ?? (
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M12 3v2M12 5c-1.5 0-2.5 1-2.5 2.2 0 1 .8 1.6 1.6 2L20 14c1.2.6.8 2.5-.6 2.5H4.6c-1.4 0-1.8-1.9-.6-2.5l7-3.6" />
          </svg>
        )}
      </div>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
