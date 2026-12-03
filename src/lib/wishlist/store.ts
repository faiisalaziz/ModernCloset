'use client';

// Wishlist in the browser. Logged-in customers: the server's list (optimistic, rolls back on error).
// Guests: a list in localStorage, moved into the account the first time we see them logged in.
import { useSyncExternalStore } from 'react';

const KEY = 'mc_wishlist';
const MAX = 100;
type State = { ready: boolean; authenticated: boolean; ids: ReadonlySet<string>; error: string | null };

let state: State = { ready: false, authenticated: false, ids: new Set(), error: null };
const listeners = new Set<() => void>();
const set = (s: Partial<State>) => {
  state = { ...state, ...s };
  listeners.forEach((l) => l());
};

function readLocal(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && /^[a-z0-9]{1,40}$/i.test(x)).slice(0, MAX) : [];
  } catch {
    return [];
  }
}
function writeLocal(ids: string[]) {
  try {
    if (ids.length) localStorage.setItem(KEY, JSON.stringify(ids.slice(0, MAX)));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: the list lasts for this page only */
  }
}

async function api(method: string, url: string, body?: unknown): Promise<{ ok: boolean; authenticated?: boolean; ids?: string[]; error?: string }> {
  try {
    const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', cache: 'no-store' });
    return (await res.json().catch(() => ({ ok: false, error: 'Something went wrong.' }))) as never;
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
}

let loading: Promise<void> | null = null;

export const wishlistStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => state,
  /** Loads once per page; merges a guest's browser list into the account after login. */
  load() {
    loading ??= (async () => {
      const r = await api('GET', '/api/wishlist');
      if (r.ok && r.authenticated) {
        const local = readLocal();
        if (local.length) {
          const m = await api('POST', '/api/wishlist/merge', { productIds: local });
          if (m.ok) writeLocal([]);
          set({ ready: true, authenticated: true, ids: new Set(m.ok ? m.ids : r.ids) });
        } else set({ ready: true, authenticated: true, ids: new Set(r.ids) });
      } else set({ ready: true, authenticated: false, ids: new Set(readLocal()) });
    })();
    return loading;
  },
  async toggle(productId: string): Promise<{ ok: boolean; saved: boolean; error?: string }> {
    await wishlistStore.load();
    const had = state.ids.has(productId);
    const next = new Set(state.ids);
    if (had) next.delete(productId);
    else {
      if (next.size >= MAX) return { ok: false, saved: false, error: `Your wishlist is full (${MAX} items).` };
      next.add(productId);
    }
    const before = state.ids;
    set({ ids: next, error: null });
    if (!state.authenticated) {
      writeLocal([...next]);
      return { ok: true, saved: !had };
    }
    const r = had ? await api('DELETE', `/api/wishlist/${encodeURIComponent(productId)}`) : await api('POST', '/api/wishlist', { productId });
    if (!r.ok) {
      set({ ids: before, error: r.error ?? 'Couldn’t update your wishlist.' });
      return { ok: false, saved: had, error: r.error };
    }
    set({ ids: new Set(r.ids) });
    return { ok: true, saved: !had };
  },
};

// Another tab changed the guest list.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY && !state.authenticated) set({ ids: new Set(readLocal()) });
  });
}

const serverState: State = { ready: false, authenticated: false, ids: new Set(), error: null };
export function useWishlist(): State {
  return useSyncExternalStore(wishlistStore.subscribe, wishlistStore.get, () => serverState);
}
