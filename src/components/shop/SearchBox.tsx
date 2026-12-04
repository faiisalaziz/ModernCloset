'use client';

/* eslint-disable @next/next/no-img-element -- 40px thumbnails already resized by Cloudinary */
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { imageUrl } from '@/lib/catalog/image-rules';
import styles from './shop.module.css';

type Suggestion = { name: string; href: string; price: string; image: string | null };

/** Search button in the nav. Opens a search bar with suggestions as you type; Enter goes to /search. */
export function SearchBox() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const listId = useId();

  // Close when navigating.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  // Close on Escape or a click outside.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  // Fetch suggestions 200 ms after typing stops; ignore answers to older queries.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search/suggest?q=${encodeURIComponent(term)}`, { signal: controller.signal });
        if (!res.ok) return; // rate-limited or server trouble: keep the last list rather than claim "no results"
        const data = (await res.json()) as { suggestions?: Suggestion[] };
        setItems(data.suggestions ?? []);
        setActive(-1);
      } catch {
        // Aborted or offline: keep the old list.
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  const term = q.trim();
  const shown = term.length >= 2 ? items : [];

  return (
    <div ref={wrap} style={{ display: 'contents' }}>
      <button
        type="button"
        className={styles.searchToggle}
        aria-label="Search"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </button>
      {open && (
        <div className={styles.searchPanel}>
          <form
            role="search"
            action="/search"
            className={styles.searchForm}
            onSubmit={(e) => {
              e.preventDefault();
              const pick = shown[active];
              if (pick) router.push(pick.href);
              else if (term) router.push(`/search?q=${encodeURIComponent(term)}`);
            }}
          >
            <input
              ref={input}
              className={styles.searchInput}
              type="search"
              name="q"
              value={q}
              maxLength={80}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search jackets, tees, shirts…"
              aria-label="Search products"
              role="combobox"
              aria-expanded={shown.length > 0}
              aria-controls={listId}
              aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
              aria-autocomplete="list"
              autoComplete="off"
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && shown.length) {
                  e.preventDefault();
                  setActive((a) => (a + 1) % shown.length);
                } else if (e.key === 'ArrowUp' && shown.length) {
                  e.preventDefault();
                  setActive((a) => (a <= 0 ? shown.length - 1 : a - 1));
                }
              }}
            />
            <button type="submit" className="btn btn--solid">
              Search
            </button>
          </form>
          <ul id={listId} role="listbox" className={styles.suggestions} aria-label="Suggestions">
            {shown.map((s, i) => (
              <li key={s.href} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                <a href={s.href} className={styles.suggestion} data-active={i === active} onMouseEnter={() => setActive(i)} tabIndex={-1}>
                  {s.image ? <img src={imageUrl(s.image, 'w_80,h_100,c_fill')} alt="" width={40} height={50} /> : <span className={styles.suggestionThumb} />}
                  <b>{s.name}</b>
                  <small>{s.price}</small>
                </a>
              </li>
            ))}
          </ul>
          {term.length >= 2 && !loading && shown.length === 0 && <p className={styles.searchHint}>No quick matches. Press Enter to search everything.</p>}
          {term.length >= 2 && shown.length > 0 && <p className={styles.searchHint}>Press Enter to see all results for “{term}”.</p>}
        </div>
      )}
    </div>
  );
}
