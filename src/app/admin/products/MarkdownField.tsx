'use client';

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import fieldStyles from '@/components/admin/ui.module.css';
import styles from './products.module.css';

/**
 * Markdown description with a live preview. react-markdown never renders raw HTML,
 * so pasted <script> or <img onerror> can't run.
 */
export function MarkdownField({ name, label, defaultValue, error }: { name: string; label: string; defaultValue?: string; error?: string }) {
  const [value, setValue] = useState(defaultValue ?? '');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const id = `field-${name}`;

  return (
    <div className={fieldStyles.field}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <label className={fieldStyles.label} htmlFor={id}>
          {label}
        </label>
        <div className={styles.tabs} role="tablist" aria-label={`${label} mode`}>
          {(['write', 'preview'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={styles.tab} onClick={() => setTab(t)}>
              {t === 'write' ? 'Write' : 'Preview'}
            </button>
          ))}
        </div>
      </div>
      <textarea
        id={id}
        name={name}
        className={fieldStyles.control}
        rows={8}
        maxLength={20_000}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        hidden={tab !== 'write'}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint`}
      />
      {tab === 'preview' && <div className={styles.preview}>{value.trim() ? <ReactMarkdown>{value}</ReactMarkdown> : <p className={fieldStyles.hint}>Nothing to preview yet.</p>}</div>}
      <p id={`${id}-hint`} className={fieldStyles.hint}>
        Markdown: **bold**, *italic*, - bullet lists, blank line for a new paragraph.
      </p>
      {error && <p className={fieldStyles.error}>{error}</p>}
    </div>
  );
}
