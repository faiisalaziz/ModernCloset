import Link from 'next/link';
import type { ReactNode } from 'react';
import { SearchBox } from './SearchBox';
import styles from './ui.module.css';

export type Column<T> = {
  key: string;
  header: string;
  /** Allow sorting by this column (the server must accept `sort=<key>`). */
  sortable?: boolean;
  render: (row: T) => ReactNode;
};

export type SearchParams = Record<string, string | undefined>;

type Props<T> = {
  /** Read out by screen readers, e.g. "Audit log entries". */
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  total: number;
  page: number;
  pageSize: number;
  sort?: string;
  dir?: 'asc' | 'desc';
  /** The page's path, e.g. "/admin/audit-log". */
  basePath: string;
  /** Current URL query, so links keep the active filters. */
  params: SearchParams;
  searchPlaceholder?: string;
  empty?: ReactNode;
};

/** Builds a link to this page with some query params changed (undefined removes one). */
export function hrefWith(basePath: string, params: SearchParams, changes: SearchParams) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, ...changes })) {
    if (v !== undefined && v !== '') next.set(k, v);
  }
  const qs = next.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * Server-rendered table. Sorting, search and pagination all live in the URL, so the
 * server loads only the current page, and every view can be bookmarked or shared.
 */
export function DataTable<T>(props: Props<T>) {
  const { columns, rows, rowKey, total, page, pageSize, sort, dir, basePath, params } = props;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);

  return (
    <div className={styles.panel}>
      <div className={styles.toolbar}>
        {props.searchPlaceholder ? <SearchBox placeholder={props.searchPlaceholder} /> : <span />}
        <span className={styles.count} aria-live="polite">
          {total === 0 ? 'No results' : `Showing ${first}–${last} of ${total}`}
        </span>
      </div>

      {rows.length === 0 ? (
        props.empty
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className="visually-hidden">{props.caption}</caption>
            <thead>
              <tr>
                {columns.map((col) => {
                  const active = sort === col.key;
                  const ariaSort = active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined;
                  return (
                    <th key={col.key} scope="col" aria-sort={ariaSort}>
                      {col.sortable ? (
                        <Link
                          className={`${styles.sortLink} ${active ? styles.sortActive : ''}`}
                          href={hrefWith(basePath, params, {
                            sort: col.key,
                            dir: active && dir === 'desc' ? 'asc' : 'desc',
                            page: undefined,
                          })}
                        >
                          {col.header}
                          <span className={styles.sortIcon} aria-hidden="true">
                            {active ? (dir === 'asc' ? '▲' : '▼') : '↕'}
                          </span>
                        </Link>
                      ) : (
                        col.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((col) => (
                    <td key={col.key}>{col.render(row)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav className={styles.pager} aria-label="Pagination">
          <span>
            Page {page} of {pages}
          </span>
          <div className={styles.pagerLinks}>
            <PageLink href={hrefWith(basePath, params, { page: String(page - 1) })} disabled={page <= 1}>
              ← Prev
            </PageLink>
            {pageWindow(page, pages).map((p) => (
              <PageLink key={p} href={hrefWith(basePath, params, { page: String(p) })} current={p === page}>
                {p}
              </PageLink>
            ))}
            <PageLink href={hrefWith(basePath, params, { page: String(page + 1) })} disabled={page >= pages}>
              Next →
            </PageLink>
          </div>
        </nav>
      )}
    </div>
  );
}

function PageLink({ href, disabled, current, children }: { href: string; disabled?: boolean; current?: boolean; children: ReactNode }) {
  return (
    <Link
      className={styles.pageLink}
      href={href}
      aria-current={current ? 'page' : undefined}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : undefined}
    >
      {children}
    </Link>
  );
}

/** Up to 5 page numbers around the current page. */
function pageWindow(page: number, pages: number) {
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  return Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
}
