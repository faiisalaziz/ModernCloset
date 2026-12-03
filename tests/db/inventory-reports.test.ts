import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from 'next-auth';
import { db } from '../../src/lib/db';
import { dayRange } from '../../src/lib/ist';
import { cleanup, createUser } from '../auth/helpers';

// Reports from fixed fixture orders in March 2019 (no other test writes there), including the
// 11:30 pm IST boundary; stock adjustments; and the CSV bulk update (preview, all-or-nothing apply).

let session: Session | null = null;
vi.mock('@/auth', () => ({ auth: async () => session, signOut: async () => {} }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (fn: () => unknown) => fn }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': `inv-test-${Math.random()}` }) }));

const reports = await import('../../src/server/reports/reports');
const { reportCsv } = await import('../../src/server/reports/csv');
const { loadDashboard } = await import('../../src/server/reports/dashboard');
const { adjustStock, setCostPrice } = await import('../../src/server/inventory/inventory');
const { previewStockCsv, applyStockCsv } = await import('../../src/server/inventory/bulk');
const actions = await import('../../src/app/admin/inventory/actions');
const exportRoute = await import('../../src/app/api/admin/reports/[report]/export/route');
const { NextRequest } = await import('next/server');

const RUN = randomUUID().slice(0, 8);
const tag = `inv-${RUN}`;
let categoryId = '';
let colorId = '';
let admin: Awaited<ReturnType<typeof createUser>>;
let staff: Awaited<ReturnType<typeof createUser>>;
let customer: Awaited<ReturnType<typeof createUser>>;
let A: { id: string; sku: string };
let B: { id: string; sku: string };
let n = 0;

const ist = (s: string) => new Date(`${s}+05:30`);
const address = (state: string) => ({ fullName: 'R Test', phone: '9876543210', line1: '1 Road', city: 'X', state, pincode: '560001' });

/** A paid order with one line at 5% GST (prices include GST). */
async function sale(opts: { variant: { id: string; sku: string }; unit: number; qty: number; paidAt: Date | null; status: 'PAID' | 'DELIVERED' | 'CANCELLED' | 'PENDING'; shipping?: number; igst?: boolean }) {
  const line = opts.unit * opts.qty;
  const taxable = Math.round((line * 10000) / 10500);
  const gst = line - taxable;
  const cgst = opts.igst ? 0 : Math.floor(gst / 2);
  const sgst = opts.igst ? 0 : gst - cgst;
  const igst = opts.igst ? gst : 0;
  const shipping = opts.shipping ?? 0;
  return db.order.create({
    data: {
      orderNumber: `WEB-2019-${String(700000 + ++n + Math.floor(Math.random() * 90000)).padStart(6, '0')}`,
      email: `${tag}@example.com`,
      phone: '9876543210',
      status: opts.status,
      placedAt: opts.paidAt ?? ist('2019-03-11T09:00:00'),
      paidAt: opts.paidAt,
      subtotal: line,
      shippingTotal: shipping,
      grandTotal: line + shipping,
      taxableTotal: taxable,
      taxTotal: gst,
      cgstTotal: cgst,
      sgstTotal: sgst,
      igstTotal: igst,
      placeOfSupply: opts.igst ? 'Goa' : 'Karnataka',
      shippingAddress: address(opts.igst ? 'Goa' : 'Karnataka'),
      billingAddress: address(opts.igst ? 'Goa' : 'Karnataka'),
      items: { create: { variantId: opts.variant.id, productName: 'x', sku: opts.variant.sku, size: 'M', colorName: 'Black', unitPrice: opts.unit, quantity: opts.qty, lineTotal: line, gstRate: 500, gstAmount: gst, taxableValue: taxable, cgstAmount: cgst, sgstAmount: sgst, igstAmount: igst } },
      payments: opts.paidAt ? { create: { status: 'CAPTURED', amount: line + shipping, razorpayPaymentId: `pay_${randomUUID().slice(0, 14)}`, capturedAt: opts.paidAt } } : undefined,
    },
    include: { payments: true },
  });
}

async function refund(order: { id: string; payments: { id: string }[] }, amount: number, processedAt: Date | null) {
  return db.refund.create({ data: { orderId: order.id, paymentId: order.payments[0]!.id, amount, status: processedAt ? 'PROCESSED' : 'PENDING', processedAt } });
}

function signIn(u: { id: string; role: Session['user']['role']; sessionVersion: number } | null) {
  session = u ? { user: { id: u.id, role: u.role, email: 'x@example.com' }, sessionVersion: u.sessionVersion, expires: new Date(Date.now() + 60_000).toISOString() } : null;
}
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const stockOf = (id: string) => db.productVariant.findUniqueOrThrow({ where: { id }, select: { stock: true, reservedStock: true, costPrice: true } });

beforeAll(async () => {
  categoryId = (await db.category.create({ data: { name: `Inv ${RUN}`, slug: `${tag}-cat` } })).id;
  colorId = (await db.color.create({ data: { name: `InvBlack${RUN}`, hex: '#111111' } })).id;
  const mk = async (name: string, price: number, stock: number) => {
    const p = await db.product.create({
      data: { name: `${name} ${RUN}`, slug: `${tag}-${name.toLowerCase()}`, categoryId, status: 'PUBLISHED', sizeGuideNote: 'x', hsnCode: '6109', variants: { create: { sku: `${tag}-${name}`.toUpperCase(), size: 'M', colorId, price, mrp: price, stock } } },
      include: { variants: true },
    });
    return p.variants[0]!;
  };
  A = await mk('Tee', 100_000, 10);
  B = await mk('Jacket', 150_000, 10);
  admin = await createUser({ role: 'ADMIN', verified: true });
  staff = await createUser({ role: 'STAFF', verified: true });
  customer = await createUser({ verified: true });

  // ── Fixture (expected numbers in the tests below) ──
  await sale({ variant: A, unit: 100_000, qty: 1, paidAt: ist('2019-03-10T23:30:00'), status: 'DELIVERED' }); // O1: 10 Mar, 11:30 pm IST
  await sale({ variant: A, unit: 100_000, qty: 2, paidAt: ist('2019-03-11T00:10:00'), status: 'DELIVERED', shipping: 9_900 }); // O2: 11 Mar, 12:10 am IST
  const o3 = await sale({ variant: B, unit: 150_000, qty: 2, paidAt: ist('2019-03-11T10:00:00'), status: 'CANCELLED' }); // O3: cancelled + refunded in full
  const o4 = await sale({ variant: B, unit: 150_000, qty: 1, paidAt: ist('2019-03-11T15:00:00'), status: 'DELIVERED', igst: true }); // O4: other state
  await sale({ variant: A, unit: 100_000, qty: 1, paidAt: null, status: 'PENDING' }); // O5: never paid → not a sale
  await refund(o3, 300_000, ist('2019-03-12T12:00:00'));
  await refund(o4, 50_000, ist('2019-03-12T13:00:00'));
  await refund(o4, 10_000, null); // pending → not counted
});

beforeEach(() => {
  session = null;
});

afterAll(async () => {
  const products = await db.product.findMany({ where: { slug: { startsWith: tag } }, select: { id: true, variants: { select: { id: true } } } });
  const vids = products.flatMap((p) => p.variants.map((v) => v.id));
  const orders = await db.order.findMany({ where: { items: { some: { variantId: { in: vids } } } }, select: { id: true } });
  const ids = orders.map((o) => o.id);
  await db.refund.deleteMany({ where: { orderId: { in: ids } } });
  await db.payment.deleteMany({ where: { orderId: { in: ids } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: ids } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: vids } }, { actorId: { in: [admin.id, staff.id] }, entityId: 'csv' }] } });
  await db.stockMovement.deleteMany({ where: { variantId: { in: vids } } });
  await db.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } });
  await db.category.deleteMany({ where: { id: categoryId } });
  await db.color.deleteMany({ where: { id: colorId } });
  await cleanup();
});

describe('sales (paid orders minus processed refunds, India days)', () => {
  const march = dayRange('2019-03-10', '2019-03-12');

  it('by day: the 11:30 pm IST order is on the 10th, the 12:10 am order on the 11th; refunds on their processed day', async () => {
    const days = await reports.salesByDay(march);
    expect(days).toEqual([
      { day: '2019-03-10', orders: 1, gross: 100_000, refunds: 0, net: 100_000 },
      { day: '2019-03-11', orders: 3, gross: 209_900 + 300_000 + 150_000, refunds: 0, net: 659_900 },
      { day: '2019-03-12', orders: 0, gross: 0, refunds: 350_000, net: -350_000 },
    ]);
    expect(await reports.salesTotals(dayRange('2019-03-10', '2019-03-10'))).toMatchObject({ orders: 1, gross: 100_000 });
  });

  it('totals and average order value; unpaid orders and pending refunds never count', async () => {
    expect(await reports.salesTotals(march)).toEqual({ orders: 4, gross: 759_900, refunds: 350_000, net: 409_900, aov: 102_475 });
  });

  it('by product and category reconcile to net sales (cancelled orders not split by product)', async () => {
    const p = await reports.salesByProduct(march);
    expect(p.rows.map((r) => [r.name, r.units, r.sales])).toEqual([
      [`Tee ${RUN}`, 3, 300_000],
      [`Jacket ${RUN}`, 1, 150_000],
    ]);
    expect(p.recon).toEqual({ lines: 450_000, charges: 9_900, reversed: 300_000, refunds: 350_000, net: 409_900 });
    expect(p.recon.lines + p.recon.charges + p.recon.reversed - p.recon.refunds).toBe(p.recon.net);
    const c = await reports.salesByCategory(march);
    expect(c.rows).toEqual([expect.objectContaining({ name: `Inv ${RUN}`, units: 4, sales: 450_000 })]);
    expect(c.recon).toEqual(p.recon);
  });

  it('GST summary matches the orders’ own totals exactly', async () => {
    const g = await reports.gstSummary(march);
    const orders = await db.order.aggregate({
      where: { email: `${tag}@example.com`, paidAt: { not: null } },
      _sum: { taxTotal: true, cgstTotal: true, sgstTotal: true, igstTotal: true, grandTotal: true },
      _count: true,
    });
    expect(g.totals).toMatchObject({ gst: orders._sum.taxTotal, cgst: orders._sum.cgstTotal, sgst: orders._sum.sgstTotal, igst: orders._sum.igstTotal, invoiceValue: orders._sum.grandTotal, orders: 4 });
    expect(g.rows[0]).toMatchObject({ rate: 500, label: '5%' });
    expect(g.rows[0]!.cgst + g.rows[0]!.sgst + g.rows[0]!.igst).toBe(g.rows[0]!.gst);
    expect(g.rows.at(-1)).toMatchObject({ label: 'Shipping (no GST)', taxable: 9_900, gst: 0 });
    expect(g.refunds).toBe(350_000);
  });

  it('refunds report lists processed refunds in the range; CSV export is ADMIN only', async () => {
    const r = await reports.refundsReport(march);
    expect(r.processed.map((x) => x.amount)).toEqual([300_000, 50_000]);
    expect(r.total).toBe(350_000);

    const csv = await reportCsv('sales', march);
    expect(csv.rows.at(-1)).toEqual(['Total', 4, 7599, 3500, 4099]);

    const get = () => exportRoute.GET(new NextRequest('http://localhost/api/admin/reports/sales/export?from=2019-03-10&to=2019-03-12'), { params: Promise.resolve({ report: 'sales' }) });
    signIn(staff);
    expect((await get()).status).toBe(403);
    signIn(admin);
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('2019-03-10,1,1000,0,1000');
  });

  it('dashboard hides money without reports.view', async () => {
    expect((await loadDashboard({ money: false })).money).toBeNull();
    const d = await loadDashboard({ money: true });
    expect(d.money!.days).toHaveLength(30);
  });

  it('stock valuation: cost and selling price without GST', async () => {
    await db.productVariant.update({ where: { id: A.id }, data: { costPrice: 60_000 } });
    const row = (await reports.stockValuation()).rows.find((r) => r.variantId === A.id)!;
    expect(row).toMatchObject({ units: 10, costValue: 600_000, priceExGst: 95_238, priceValue: 952_380 });
  });
});

describe('stock adjustments', () => {
  it('adds and removes with a reason; StockMovement + audit; never below units held for unpaid orders', async () => {
    const before = (await stockOf(A.id)).stock;
    expect(await adjustStock(staff, { variantId: A.id, direction: 'add', quantity: '5', reason: 'RESTOCK', note: 'Invoice 42' })).toMatchObject({ ok: true, stock: before + 5 });
    await db.productVariant.update({ where: { id: A.id }, data: { reservedStock: 3 } });
    expect(await adjustStock(staff, { variantId: A.id, direction: 'remove', quantity: String(before + 5 - 2), reason: 'DAMAGED' })).toMatchObject({ ok: false, status: 409, field: 'quantity' });
    expect(await adjustStock(staff, { variantId: A.id, direction: 'remove', quantity: '1', reason: 'RESTOCK' })).toMatchObject({ ok: false, field: 'reason' });
    expect(await adjustStock(staff, { variantId: A.id, direction: 'remove', quantity: '0', reason: 'DAMAGED' })).toMatchObject({ ok: false, field: 'quantity' });
    expect(await adjustStock(staff, { variantId: A.id, direction: 'remove', quantity: '2', reason: 'DAMAGED', price: 1 })).toMatchObject({ ok: false, status: 400 });
    expect(await adjustStock(staff, { variantId: A.id, direction: 'remove', quantity: '2', reason: 'DAMAGED' })).toMatchObject({ ok: true });
    await db.productVariant.update({ where: { id: A.id }, data: { reservedStock: 0 } });

    expect((await stockOf(A.id)).stock).toBe(before + 3);
    const moves = await db.stockMovement.findMany({ where: { variantId: A.id, refType: 'Manual' }, orderBy: { createdAt: 'asc' } });
    expect(moves.map((m) => [m.reason, m.change, m.note, m.createdById])).toEqual([
      ['RESTOCK', 5, 'Invoice 42', staff.id],
      ['DAMAGED', -2, null, staff.id],
    ]);
    expect(await db.auditLog.count({ where: { entityId: A.id, action: 'inventory.adjust' } })).toBe(2);
  });

  it('customers and logged-out users are refused by the action; cost price is audited', async () => {
    signIn(customer);
    expect(await actions.adjustStockAction({}, fd({ variantId: A.id, direction: 'add', quantity: '1', reason: 'RESTOCK' }))).toMatchObject({ ok: false });
    signIn(null);
    expect(await actions.adjustStockAction({}, fd({ variantId: A.id, direction: 'add', quantity: '1', reason: 'RESTOCK' }))).toMatchObject({ ok: false });
    expect(await setCostPrice(staff, { variantId: B.id, cost: 'abc' })).toMatchObject({ ok: false });
    expect(await setCostPrice(staff, { variantId: B.id, cost: '700.50' })).toMatchObject({ ok: true });
    expect((await stockOf(B.id)).costPrice).toBe(70_050);
    expect(await db.auditLog.count({ where: { entityId: B.id, action: 'inventory.cost' } })).toBe(1);
  });
});

describe('CSV bulk update', () => {
  it('preview shows errors and changes; one bad row means nothing is applied', async () => {
    const a = await stockOf(A.id);
    const b = await stockOf(B.id);
    const bad = `sku,quantity,reason\n${A.sku},20,restock\nNOPE-${RUN},5,\n${B.sku},-1,\n`;
    const p = await previewStockCsv(bad);
    expect(p.ok).toBe(false);
    expect(p.errors.map((e) => e.line)).toEqual([3, 4]);
    expect(await applyStockCsv(staff, bad)).toMatchObject({ ok: false });
    expect(await stockOf(A.id)).toEqual(a);
    expect(await stockOf(B.id)).toEqual(b);
  });

  it('applies set + change + cost in one go, with movements and audit', async () => {
    const b = await stockOf(B.id);
    const good = `sku,quantity,reason,cost\n${A.sku},25,restock,610\n${B.sku},${b.stock},,\n`;
    const p = await previewStockCsv(good);
    expect(p).toMatchObject({ ok: true, changes: 1 });
    expect(p.rows[0]).toMatchObject({ sku: A.sku, next: 25 });
    expect(await applyStockCsv(staff, good)).toMatchObject({ ok: true, applied: 1 });
    expect(await stockOf(A.id)).toMatchObject({ stock: 25, costPrice: 61_000 });
    expect(await stockOf(B.id)).toEqual(b);
    expect(await db.stockMovement.count({ where: { variantId: A.id, refType: 'CsvImport' } })).toBe(1);
    expect(await db.auditLog.count({ where: { actorId: staff.id, action: 'inventory.bulk' } })).toBe(1);
  });

  it('re-checks at apply time: stock held after the preview blocks the whole file', async () => {
    const file = `sku,quantity\n${A.sku},1\n${B.sku},2\n`;
    expect((await previewStockCsv(file)).ok).toBe(true);
    await db.productVariant.update({ where: { id: A.id }, data: { reservedStock: 5 } }); // a customer started checkout
    const r = await applyStockCsv(staff, file);
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/changed since the preview/) });
    expect((await stockOf(A.id)).stock).toBe(25);
    await db.productVariant.update({ where: { id: A.id }, data: { reservedStock: 0 } });
  });
});
