'use client';

// The browser's copy of the cart, shared by the header badge, the drawer, the /cart page and the
// product page. The server's answer always wins: optimistic changes are shown at once and
// replaced (or rolled back) when the server replies. No prices are ever sent to the server.

import { useSyncExternalStore } from 'react';
import type { CartResponse, CartView } from './types';

type State = {
  cart: CartView | null;
  loading: boolean;
  drawerOpen: boolean;
  /** Line ids with a request in flight (their buttons are disabled). */
  busy: ReadonlySet<string>;
  error: string | null;
  /** Shown after adding, e.g. in the drawer. */
  notice: string | null;
};

let state: State = { cart: null, loading: false, drawerOpen: false, busy: new Set(), error: null, notice: null };
const listeners = new Set<() => void>();
const SERVER_STATE: State = state;

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

/** Latest cart the server confirmed (for rollback). */
let confirmed: CartView | null = null;
/** Each change gets a number; answers to older changes are ignored (fast clicking, slow network). */
let version = 0;

const channel = typeof window !== 'undefined' && 'BroadcastChannel' in window ? new BroadcastChannel('mc-cart') : null;

async function call(method: string, url: string, body?: unknown): Promise<CartResponse> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => null)) as CartResponse | null;
    return data ?? { ok: false, error: 'Something went wrong. Please try again.' };
  } catch {
    return { ok: false, error: 'You seem to be offline. Please check your connection.' };
  }
}

function accept(cart: CartView) {
  confirmed = cart;
  set({ cart });
}

async function change(key: string, request: () => Promise<CartResponse>, optimistic?: (c: CartView) => CartView): Promise<CartResponse> {
  const mine = ++version;
  const busy = new Set(state.busy);
  busy.add(key);
  set({ busy, error: null, notice: null, ...(optimistic && state.cart ? { cart: optimistic(state.cart) } : {}) });

  const r = await request();
  const done = new Set(state.busy);
  done.delete(key);
  if (mine === version) {
    if (r.ok) accept(r.cart);
    else {
      // Roll back to what the server last said (or its fresh answer, when it sent one).
      if (r.cart) confirmed = r.cart;
      set({ cart: r.cart ?? confirmed, error: r.error });
    }
  } else if (r.ok) {
    confirmed = r.cart; // a newer change is in flight; it will set the screen
  }
  set({ busy: done });
  if (r.ok) channel?.postMessage('changed');
  return r;
}

/** Optimistic preview only (the server recalculates everything). */
function withQuantity(cart: CartView, lineId: string, quantity: number | null): CartView {
  const lines = quantity === null ? cart.lines.filter((l) => l.id !== lineId) : cart.lines.map((l) => (l.id === lineId ? { ...l, quantity, lineTotal: l.status === 'ok' ? l.unitPrice * quantity : 0 } : l));
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const free = cart.freeShippingFrom !== null && subtotal >= cart.freeShippingFrom;
  const shipping = subtotal === 0 || free ? 0 : cart.flatShippingFee;
  const discount = Math.min(cart.discount, subtotal); // preview only; the server re-checks the coupon
  return {
    ...cart,
    lines,
    subtotal,
    discount,
    shipping,
    total: subtotal - discount + shipping,
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
    amountToFreeShipping: cart.freeShippingFrom !== null && subtotal > 0 && !free ? cart.freeShippingFrom - subtotal : 0,
  };
}

export const cartStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: () => state,

  async refresh() {
    set({ loading: state.cart === null });
    const mine = version;
    const r = await call('GET', '/api/cart');
    if (mine === version && r.ok) accept(r.cart);
    set({ loading: false, ...(r.ok ? {} : { error: r.error }) });
  },

  /** Adds a variant. Not optimistic: the product page waits for the answer and shows it. */
  async add(variantId: string, quantity = 1) {
    const r = await change(`add:${variantId}`, () => call('POST', '/api/cart/items', { variantId, quantity }));
    if (r.ok) set({ notice: 'Added to your bag.' });
    return r;
  },

  setQuantity(lineId: string, quantity: number) {
    return change(lineId, () => call('PATCH', `/api/cart/items/${lineId}`, { quantity }), (c) => withQuantity(c, lineId, quantity));
  },

  remove(lineId: string) {
    return change(lineId, () => call('DELETE', `/api/cart/items/${lineId}`), (c) => withQuantity(c, lineId, null));
  },

  clear() {
    return change('clear', () => call('DELETE', '/api/cart'), (c) => ({ ...withQuantity({ ...c, lines: [] }, '', null) }));
  },

  acknowledge() {
    return change('ack', () => call('POST', '/api/cart/acknowledge'));
  },

  /** Applies a coupon. The coupon box shows the server's message itself, so no banner here. */
  async applyCoupon(code: string): Promise<CartResponse> {
    const busy = new Set(state.busy);
    busy.add('coupon');
    set({ busy });
    const r = await call('POST', '/api/cart/coupon', { code });
    if (r.ok) accept(r.cart);
    else if (r.cart) accept(r.cart);
    const done = new Set(state.busy);
    done.delete('coupon');
    set({ busy: done });
    if (r.ok) channel?.postMessage('changed');
    return r;
  },

  removeCoupon() {
    return change('coupon', () => call('DELETE', '/api/cart/coupon'));
  },

  open: () => set({ drawerOpen: true }),
  close: () => set({ drawerOpen: false, notice: null }),
  dismissError: () => set({ error: null }),
};

// Other tabs changed the cart, or this tab comes back into view: ask the server again.
if (typeof window !== 'undefined') {
  channel?.addEventListener('message', () => void cartStore.refresh());
  let last = 0;
  window.addEventListener('focus', () => {
    if (Date.now() - last < 3000) return;
    last = Date.now();
    void cartStore.refresh();
  });
}

/** Reads the cart store in a component. Components that show the cart call cartStore.refresh() when they mount. */
export function useCart(): State {
  return useSyncExternalStore(cartStore.subscribe, cartStore.get, () => SERVER_STATE);
}
