'use client';

import Form from 'next/form';
import { useRef } from 'react';
import { SORT_LABELS, type ShopSort } from '@/lib/shop/query';
import styles from './shop.module.css';

/** Sort dropdown. Keeps the current filters (as hidden fields) and goes back to page 1. */
export function SortSelect({ action, hidden, sort, sorts }: { action: string; hidden: [string, string][]; sort: ShopSort; sorts: ShopSort[] }) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <Form action={action} ref={form} className={styles.sort} scroll={false}>
      {hidden.map(([k, v], i) => (
        <input key={`${k}-${i}`} type="hidden" name={k} value={v} />
      ))}
      <label htmlFor="shop-sort">
        <span>Sort by</span>
      </label>
      <select
        key={sort}
        id="shop-sort"
        name="sort"
        defaultValue={sort}
        className={styles.select}
        aria-label="Sort by"
        onChange={() => form.current?.requestSubmit()}
      >
        {sorts.map((s) => (
          <option key={s} value={s}>
            {SORT_LABELS[s]}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit">Sort</button>
      </noscript>
    </Form>
  );
}
