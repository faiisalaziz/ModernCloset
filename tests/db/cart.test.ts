import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { NextRequest } from 'next/server';
import { db } from '../../src/lib/db';
import type { CartResponse, CartView } from '../../src/lib/cart/types';
import { RUN, cleanup, createUser } from '../auth/helpers';

// The cart through its real API routes: server prices, limits, flags, tampering, merge on login.

let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session }));

const cartRoute = await import('../../src/app/api/cart/route');
const itemsRoute = await import('../../src/app/api/cart/items/route');
const itemRoute = await import('../../src/app/api/cart/items/[id]/route');
const ackRoute = await import('../../src/app/api/cart/acknowledge/route');
const { CART_COOKIE, hashCartToken } = await import('../../src/server/cart/cookie');
const { deleteStaleGuestCarts } = await import('../../src/server/cart/cleanup');

const tag = `cart-${RUN.toLowerCase()}`;
let categoryId = '';
let colorId = '';
let sku = 0;

async function variant(opts: { price?: number; mrp?: number; stock?: number; reserved?: number; status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; size?: string } = {}) {
  const p = await db.product.create({
    data: {
      name: `Cart Tee ${++sku}`,
      slug: `${tag}-${sku}`,
      categoryId,
      status: opts.status ?? 'PUBLISHED',
      sizeGuideNote: 'x',
      variants: {
        create: {
          sku: `${tag}-${sku}`,
          size: opts.size ?? 'M',
          colorId,
          price: opts.price ?? 79900,
          mrp: opts.mrp ?? 99900,
          stock: opts.stock ?? 20,
          reservedStock: opts.reserved ?? 0,
        },
      },
    },
    include: { variants: true },
  });
  return p.variants[0]!;
}

// ── A tiny browser: keeps the cart cookie between requests ──
class Browser {
  cookie: string | null = null;
  ip = `${tag}-${Math.random().toString(36).slice(2)}`;
  private req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { host: 'localhost', origin: 'http://localhost', 'x-forwarded-for': this.ip, ...headers };
    if (this.cookie) h.cookie = `${CART_COOKIE}=${this.cookie}`;
    if (body !== undefined && !('content-type' in headers)) h['content-type'] = 'application/json';
    return new NextRequest(`http://localhost${path}`, { method, headers: h, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  }
  private async done(res: Response) {
    const set = res.headers.get('set-cookie');
    if (set?.startsWith(`${CART_COOKIE}=`)) {
      const value = set.slice(CART_COOKIE.length + 1).split(';')[0]!;
      this.cookie = value || null;
    }
    return { status: res.status, body: (await res.json()) as CartResponse };
  }
  get = () => cartRoute.GET(this.req('GET', '/api/cart')).then((r) => this.done(r));
  clear = () => cartRoute.DELETE(this.req('DELETE', '/api/cart')).then((r) => this.done(r));
  add = (body: unknown, headers?: Record<string, string>) => itemsRoute.POST(this.req('POST', '/api/cart/items', body, headers)).then((r) => this.done(r));
  set = (id: string, body: unknown) => itemRoute.PATCH(this.req('PATCH', `/api/cart/items/${id}`, body), { params: Promise.resolve({ id }) }).then((r) => this.done(r));
  remove = (id: string) => itemRoute.DELETE(this.req('DELETE', `/api/cart/items/${id}`), { params: Promise.resolve({ id }) }).then((r) => this.done(r));
  ack = () => ackRoute.POST(this.req('POST', '/api/cart/acknowledge')).then((r) => this.done(r));
}

const cartOf = (r: { body: CartResponse }): CartView => {
  if (!r.body.ok) throw new Error(`Expected ok, got: ${r.body.error}`);
  return r.body.cart;
};

function signInAs(u: { id: string; role: Session['user']['role']; sessionVersion: number }) {
  session = { user: { id: u.id, role: u.role, email: 'x@example.com' }, sessionVersion: u.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() };
}

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Cart ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `CartNavy${RUN}`, hex: '#1f2a44' } })).id;
});

beforeEach(() => {
  session = null;
});

afterAll(async () => {
  const products = await db.product.findMany({ where: { slug: { startsWith: tag } }, select: { id: true } });
  await db.cartItem.deleteMany({ where: { variant: { productId: { in: products.map((p) => p.id) } } } });
  await db.cart.deleteMany({ where: { items: { none: {} }, userId: null, updatedAt: { gt: new Date(Date.now() - 3_600_000) } } });
  await db.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await db.color.deleteMany({ where: { id: colorId } });
  await db.rateLimit.deleteMany({ where: { key: { contains: tag } } });
  await cleanup();
});

describe('server-side prices', () => {
  it('prices everything from the database and ignores nothing-but-ids from the client', async () => {
    const v = await variant({ price: 79900 });
    const b = new Browser();
    const cart = cartOf(await b.add({ variantId: v.id, quantity: 2 }));
    expect(cart.lines[0]).toMatchObject({ unitPrice: 79900, quantity: 2, lineTotal: 159800 });
    expect([cart.subtotal, cart.shipping, cart.total]).toEqual([159800, 0, 159800]);
    expect(b.cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Only the hash of the cookie is stored.
    expect(await db.cart.count({ where: { sessionId: b.cookie! } })).toBe(0);
    expect(await db.cart.count({ where: { sessionId: hashCartToken(b.cookie!) } })).toBe(1);
  });

  it('rejects tampered bodies that try to send prices or totals', async () => {
    const v = await variant();
    const b = new Browser();
    for (const body of [
      { variantId: v.id, quantity: 1, price: 1 },
      { variantId: v.id, quantity: 1, unitPrice: 1 },
      { variantId: v.id, quantity: 1, total: 0 },
      { variantId: v.id, quantity: 1, lineTotal: 0, discount: 100 },
    ]) {
      const r = await b.add(body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    expect((await b.get()).body).toMatchObject({ ok: true, cart: { lines: [] } });
  });

  it('a price change shows up from the database, not from the cart row', async () => {
    const v = await variant({ price: 50000 });
    const b = new Browser();
    await b.add({ variantId: v.id, quantity: 1 });
    await db.productVariant.update({ where: { id: v.id }, data: { price: 45000 } });
    const cart = cartOf(await b.get());
    expect(cart.lines[0]).toMatchObject({ unitPrice: 45000, lineTotal: 45000, priceChange: { from: 50000, to: 45000 } });
  });
});

describe('validation', () => {
  it('rejects bad quantities, bad ids, unknown variants and non-JSON bodies', async () => {
    const v = await variant();
    const b = new Browser();
    for (const quantity of [0, -1, 1.5, '2', null, 1e9]) {
      expect((await b.add({ variantId: v.id, quantity })).status, String(quantity)).toBe(400);
    }
    expect((await b.add({ variantId: "x'; drop table--", quantity: 1 })).status).toBe(400);
    expect((await b.add({ variantId: 'doesnotexist123', quantity: 1 })).status).toBe(404);
    expect((await b.add('not json')).status).toBe(400);
    expect((await b.add('variantId=x', { 'content-type': 'application/x-www-form-urlencoded' })).status).toBe(400);
    expect((await b.add({ variantId: v.id, quantity: 1 }, { origin: 'https://evil.example' })).status).toBe(403);
  });

  it('refuses products that are not published', async () => {
    const b = new Browser();
    for (const status of ['DRAFT', 'ARCHIVED'] as const) {
      const v = await variant({ status });
      expect(await b.add({ variantId: v.id, quantity: 1 })).toMatchObject({ status: 404, body: { ok: false } });
    }
    const inactive = await variant();
    await db.productVariant.update({ where: { id: inactive.id }, data: { isActive: false } });
    expect((await b.add({ variantId: inactive.id, quantity: 1 })).status).toBe(404);
  });

  it('setting a quantity of 0 or below is rejected (removing is its own call)', async () => {
    const v = await variant();
    const b = new Browser();
    const line = cartOf(await b.add({ variantId: v.id, quantity: 2 })).lines[0]!;
    expect((await b.set(line.id, { quantity: 0 })).status).toBe(400);
    expect((await b.set(line.id, { quantity: -3 })).status).toBe(400);
    expect((await b.set(line.id, { quantity: 1, price: 1 })).status).toBe(400);
    expect(cartOf(await b.get()).lines[0]!.quantity).toBe(2);
  });

  it('cannot touch someone else’s cart lines', async () => {
    const v = await variant();
    const alice = new Browser();
    const line = cartOf(await alice.add({ variantId: v.id, quantity: 1 })).lines[0]!;
    const mallory = new Browser();
    await mallory.add({ variantId: (await variant()).id, quantity: 1 });
    expect((await mallory.set(line.id, { quantity: 5 })).status).toBe(404);
    await mallory.remove(line.id);
    expect(cartOf(await alice.get()).lines[0]!.quantity).toBe(1);
  });
});

describe('stock and limits', () => {
  it('never lets the quantity exceed free stock (stock minus reserved)', async () => {
    const v = await variant({ stock: 5, reserved: 2 });
    const b = new Browser();
    expect(await b.add({ variantId: v.id, quantity: 4 })).toMatchObject({ status: 409, body: { ok: false, error: 'Only 3 left.' } });
    const line = cartOf(await b.add({ variantId: v.id, quantity: 3 })).lines[0]!;
    expect(line.maxQuantity).toBe(3);
    expect(await b.set(line.id, { quantity: 4 })).toMatchObject({ status: 409, body: { error: 'Only 3 left.' } });
  });

  it('enforces the per-item limit setting (default 5)', async () => {
    const v = await variant({ stock: 100 });
    const b = new Browser();
    expect((await b.add({ variantId: v.id, quantity: 6 })).body).toMatchObject({ ok: false, error: 'You can buy up to 5 of this item.' });
    await db.setting.upsert({ where: { key: 'cart.maxQtyPerItem' }, create: { key: 'cart.maxQtyPerItem', value: 2 }, update: { value: 2 } });
    try {
      expect(cartOf(await b.add({ variantId: v.id, quantity: 2 })).lines[0]!.quantity).toBe(2);
      expect((await b.add({ variantId: v.id, quantity: 1 })).body).toMatchObject({ ok: false, error: expect.stringMatching(/up to 2.*already have 2/) });
    } finally {
      await db.setting.delete({ where: { key: 'cart.maxQtyPerItem' } });
    }
  });

  it('adding the same variant twice adds up on one line', async () => {
    const v = await variant();
    const b = new Browser();
    await b.add({ variantId: v.id, quantity: 1 });
    const cart = cartOf(await b.add({ variantId: v.id, quantity: 2 }));
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]!.quantity).toBe(3);
  });

  it('double clicks and two tabs at once cannot pass the limit', async () => {
    const v = await variant({ stock: 3 });
    const b = new Browser();
    await b.get(); // no cart yet
    const first = cartOf(await b.add({ variantId: v.id, quantity: 1 }));
    expect(first.lines).toHaveLength(1);
    const results = await Promise.all([1, 2, 3, 4].map(() => b.add({ variantId: v.id, quantity: 1 })));
    const final = cartOf(await b.get());
    expect(final.lines[0]!.quantity).toBeLessThanOrEqual(3);
    expect(results.filter((r) => r.body.ok).length).toBe(final.lines[0]!.quantity - 1);
  });

  it('refuses sold-out sizes', async () => {
    const v = await variant({ stock: 2, reserved: 2 });
    expect((await new Browser().add({ variantId: v.id, quantity: 1 })).body).toMatchObject({ ok: false, error: 'Sorry, this size just sold out.' });
  });
});

describe('flagged lines', () => {
  it('lowers the quantity when stock falls, explains it, and blocks checkout until acknowledged', async () => {
    const v = await variant({ stock: 10 });
    const b = new Browser();
    await b.add({ variantId: v.id, quantity: 4 });
    await db.productVariant.update({ where: { id: v.id }, data: { stock: 2 } });
    const cart = cartOf(await b.get());
    expect(cart.lines[0]).toMatchObject({ quantity: 2, adjustedFrom: 4, lineTotal: 2 * 79900 });
    expect(cart.lines[0]!.message).toMatch(/changed the quantity from 4 to 2/);
    expect([cart.canCheckout, cart.needsAcknowledgement]).toEqual([false, true]);
    const after = cartOf(await b.ack());
    expect([after.canCheckout, after.lines[0]!.adjustedFrom, after.lines[0]!.message]).toEqual([true, null, null]);
  });

  it('flags a price change until the shopper says "Got it"', async () => {
    const v = await variant({ price: 50000 });
    const b = new Browser();
    await b.add({ variantId: v.id, quantity: 1 });
    await db.productVariant.update({ where: { id: v.id }, data: { price: 55000 } });
    const cart = cartOf(await b.get());
    expect(cart.canCheckout).toBe(false);
    expect(cart.problems).toEqual(['1 price has changed since you added it.']);
    expect(cartOf(await b.ack())).toMatchObject({ canCheckout: true, subtotal: 55000 });
  });

  it('flags unpublished products, leaves them out of totals and blocks checkout until removed', async () => {
    const gone = await variant({ price: 30000 });
    const kept = await variant({ price: 20000 });
    const b = new Browser();
    await b.add({ variantId: gone.id, quantity: 1 });
    await b.add({ variantId: kept.id, quantity: 1 });
    await db.product.update({ where: { id: gone.productId }, data: { status: 'DRAFT' } });
    const cart = cartOf(await b.get());
    const bad = cart.lines.find((l) => l.variantId === gone.id)!;
    expect(bad).toMatchObject({ status: 'unavailable', lineTotal: 0 });
    expect(cart.subtotal).toBe(20000);
    expect(cart.canCheckout).toBe(false);
    expect((await b.set(bad.id, { quantity: 1 })).status).toBe(409);
    expect(cartOf(await b.remove(bad.id)).canCheckout).toBe(true);
  });
});

describe('merge on login', () => {
  it('moves the guest cart to a user without a cart and clears the guest cookie', async () => {
    const v = await variant();
    const user = await createUser();
    const b = new Browser();
    await b.add({ variantId: v.id, quantity: 2 });
    signInAs(user);
    const cart = cartOf(await b.get());
    expect(cart.lines[0]!.quantity).toBe(2);
    expect(b.cookie).toBeNull();
    expect(await db.cart.findUnique({ where: { userId: user.id }, select: { sessionId: true } })).toEqual({ sessionId: null });
  });

  it('adds quantities together, capped at stock and the per-item limit', async () => {
    const plenty = await variant({ stock: 100 });
    const scarce = await variant({ stock: 4 });
    const onlyGuest = await variant({ stock: 10 });
    const user = await createUser();

    // The user's own cart (e.g. from another device).
    const phone = new Browser();
    signInAs(user);
    await phone.add({ variantId: plenty.id, quantity: 3 });
    await phone.add({ variantId: scarce.id, quantity: 2 });

    // Shopping as a guest on a laptop.
    session = null;
    const laptop = new Browser();
    await laptop.add({ variantId: plenty.id, quantity: 4 }); // 3 + 4 → capped at 5
    await laptop.add({ variantId: scarce.id, quantity: 3 }); // 2 + 3 → capped at 4 in stock
    await laptop.add({ variantId: onlyGuest.id, quantity: 2 });

    signInAs(user);
    const cart = cartOf(await laptop.get());
    const qty = Object.fromEntries(cart.lines.map((l) => [l.variantId, l.quantity]));
    expect(qty).toEqual({ [plenty.id]: 5, [scarce.id]: 4, [onlyGuest.id]: 2 });
    expect(laptop.cookie).toBeNull();
    expect(await db.cart.count({ where: { userId: user.id } })).toBe(1);
    // Logging in again later doesn't merge twice.
    expect(cartOf(await laptop.get()).itemCount).toBe(11);
  });

  it('a cleared or forged cookie just starts a new, empty cart', async () => {
    const b = new Browser();
    b.cookie = 'A'.repeat(43);
    const r = await b.get();
    expect(cartOf(r).lines).toEqual([]);
    expect(b.cookie).toBeNull(); // the stale cookie is cleared
    b.cookie = 'not-a-valid-token';
    await b.add({ variantId: (await variant()).id, quantity: 1 });
    expect(b.cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe('remove, clear, rate limits and cleanup', () => {
  it('removing twice (double click, two tabs) is harmless, and clear empties the cart', async () => {
    const b = new Browser();
    const line = cartOf(await b.add({ variantId: (await variant()).id, quantity: 1 })).lines[0]!;
    await b.add({ variantId: (await variant()).id, quantity: 1 });
    expect(cartOf(await b.remove(line.id)).lines).toHaveLength(1);
    expect(cartOf(await b.remove(line.id)).lines).toHaveLength(1);
    expect(cartOf(await b.clear()).lines).toEqual([]);
    expect((await new Browser().clear()).status).toBe(200);
  });

  it('rate-limits cart changes per IP', async () => {
    const b = new Browser();
    const v = await variant();
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await b.add({ variantId: v.id, quantity: 99 })).status;
    expect(last).toBe(429);
  });

  it('deletes guest carts untouched for 30 days, never users’ carts', async () => {
    const old = new Date(Date.now() - 31 * 86_400_000);
    const guest = await db.cart.create({ data: { sessionId: `${tag}-old-guest`, updatedAt: old } });
    const fresh = await db.cart.create({ data: { sessionId: `${tag}-fresh-guest` } });
    const user = await createUser();
    const owned = await db.cart.create({ data: { userId: user.id, updatedAt: old } });
    await deleteStaleGuestCarts();
    expect(await db.cart.findUnique({ where: { id: guest.id } })).toBeNull();
    expect(await db.cart.findUnique({ where: { id: fresh.id } })).not.toBeNull();
    expect(await db.cart.findUnique({ where: { id: owned.id } })).not.toBeNull();
    await db.cart.deleteMany({ where: { id: { in: [fresh.id, owned.id] } } });
  });
});
