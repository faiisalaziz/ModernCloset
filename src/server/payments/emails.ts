// Order, payment and stock emails. Each one is QUEUED (src/server/email/outbox.ts) inside the caller's
// transaction with an event key that makes it unique, and sent in the background. Nothing here sends
// directly, so a provider outage can never break checkout, payment or an admin action.
// Every email is built from the order's own snapshots (never live prices or the current address).

import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { istYmd } from '@/lib/ist';
import { siteUrl } from '@/lib/site';
import { trackingLink } from '@/lib/shipping/couriers';
import { queueAdminAlert, queueEmail } from '@/server/email/outbox';
import type { OrderEmail } from '@/server/email/templates';
import { guestOrderToken } from '@/server/orders/access';
import { getSettings } from '@/server/settings';
import { loadShopCategories, visibleProductWhere } from '@/server/shop/visibility';

type Client = Prisma.TransactionClient | typeof db;

/** Owners open the order in their account; guests need their secret link. */
export function orderLink(o: { id: string; orderNumber: string; userId: string | null }) {
  return `${siteUrl()}/order/${o.orderNumber}${o.userId ? '' : `?t=${guestOrderToken(o.id)}`}`;
}

type Snapshot = { fullName?: string; phone?: string; line1?: string; line2?: string | null; landmark?: string | null; city?: string; state?: string; pincode?: string };

async function loadOrder(client: Client, orderId: string) {
  return client.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: { orderBy: { createdAt: 'asc' } }, invoice: { select: { invoiceNumber: true } } },
  });
}
type LoadedOrder = Awaited<ReturnType<typeof loadOrder>>;

export function orderEmailProps(o: LoadedOrder): OrderEmail {
  const a = (o.shippingAddress ?? {}) as Snapshot;
  return {
    orderNumber: o.orderNumber,
    link: orderLink(o),
    items: o.items.map((i) => ({ name: i.productName, variant: `${i.colorName} · ${i.size}`, qty: i.quantity, lineTotal: i.lineTotal, imageUrl: i.imageUrl })),
    totals: {
      subtotal: o.subtotal,
      discount: o.discountTotal,
      shipping: o.shippingTotal,
      cgst: o.cgstTotal,
      sgst: o.sgstTotal,
      igst: o.igstTotal,
      pricesIncludeGst: o.pricesIncludeGst,
      total: o.grandTotal,
    },
    address: {
      fullName: a.fullName ?? '',
      lines: [[a.line1, a.line2].filter(Boolean).join(', '), a.landmark ? `Near ${a.landmark}` : '', `${a.city ?? ''}, ${a.state ?? ''} ${a.pincode ?? ''}`.trim()].filter(Boolean),
      phone: a.phone,
    },
    invoiceNumber: o.invoice?.invoiceNumber ?? null,
  };
}

/** Paid: the customer's confirmation and the admins' "new order" alert. */
export async function queueOrderPaid(client: Client, orderId: string) {
  const o = await loadOrder(client, orderId);
  const props = orderEmailProps(o);
  await queueEmail(client, { event: `order.confirmed:${o.orderNumber}`, template: 'orderConfirmation', to: o.email, props });
  const a = (o.shippingAddress ?? {}) as Snapshot;
  await queueAdminAlert(client, {
    event: `admin.order:${o.orderNumber}`,
    template: 'adminNewOrder',
    props: { orderNumber: o.orderNumber, adminLink: `${siteUrl()}/admin/orders/${o.orderNumber}`, total: o.grandTotal, lines: o.items.length, customer: a.fullName ?? o.email, city: a.city ?? '' },
  });
}

export async function queueOrderShipped(client: Client, orderId: string) {
  const o = await loadOrder(client, orderId);
  if (!o.courierName || !o.trackingNumber) return;
  const p = orderEmailProps(o);
  await queueEmail(client, {
    event: `order.shipped:${o.orderNumber}`,
    template: 'orderShipped',
    to: o.email,
    props: { orderNumber: o.orderNumber, link: p.link, courier: o.courierName, awb: o.trackingNumber, trackUrl: trackingLink(o.courierName, o.trackingNumber)?.url ?? null, items: p.items },
  });
}

export async function queueOrderDelivered(client: Client, orderId: string) {
  const o = await client.order.findUniqueOrThrow({ where: { id: orderId }, select: { id: true, orderNumber: true, userId: true, email: true } });
  await queueEmail(client, { event: `order.delivered:${o.orderNumber}`, template: 'orderDelivered', to: o.email, props: { orderNumber: o.orderNumber, link: orderLink(o) } });
}

export async function queueOrderCancelled(client: Client, orderId: string, opts: { paid: boolean; byStore: boolean }) {
  const o = await client.order.findUniqueOrThrow({ where: { id: orderId }, select: { id: true, orderNumber: true, userId: true, email: true } });
  await queueEmail(client, { event: `order.cancelled:${o.orderNumber}`, template: 'orderCancelled', to: o.email, props: { orderNumber: o.orderNumber, link: orderLink(o), ...opts } });
}

/**
 * A refund. Queued when Razorpay confirms it (any refund), and for automatic refunds of late or
 * double payments also when it starts (so the customer hears at once). Same key: sent once.
 */
export async function queueRefundEmail(client: Client, refundId: string, why: 'soldOut' | 'cancelled' | null = null) {
  const r = await client.refund.findUniqueOrThrow({
    where: { id: refundId },
    include: { payment: { select: { amount: true } }, order: { select: { id: true, orderNumber: true, userId: true, email: true } } },
  });
  await queueEmail(client, {
    event: `refund:${r.id}`,
    template: 'refundProcessed',
    to: r.order.email,
    props: { orderNumber: r.order.orderNumber, link: orderLink(r.order), amount: r.amount, full: r.amount >= r.payment.amount, why },
  });
}

/** A failed attempt on an order still waiting for payment: tell the customer they can retry. */
export async function queuePaymentFailed(client: Client, paymentRowId: string) {
  const p = await client.payment.findUnique({
    where: { id: paymentRowId },
    include: { order: { select: { id: true, orderNumber: true, userId: true, email: true, status: true, grandTotal: true, expiresAt: true } } },
  });
  if (!p || p.status !== 'FAILED' || p.order.status !== 'PENDING') return;
  await queueEmail(client, {
    event: `payment.failed:${p.id}`,
    template: 'paymentFailed',
    to: p.order.email,
    props: { orderNumber: p.order.orderNumber, total: p.order.grandTotal, retryLink: orderLink(p.order), reason: p.errorDescription, expiresAt: p.order.expiresAt?.toISOString() ?? null },
  });
}

/** After a sale: variants that are now at or below the low-stock level (one alert per variant per day). */
export async function queueLowStockAlerts(client: Client, variantIds: string[], now = new Date()) {
  if (!variantIds.length) return;
  const threshold = (await getSettings())['inventory.lowStockThreshold'];
  const vs = await client.productVariant.findMany({
    where: { id: { in: variantIds }, isActive: true },
    select: { id: true, sku: true, size: true, stock: true, reservedStock: true, color: { select: { name: true } }, product: { select: { name: true } } },
  });
  const low = vs.filter((v) => v.stock - v.reservedStock <= threshold);
  for (const v of low) {
    await queueAdminAlert(client, {
      event: `admin.lowstock:${v.id}:${istYmd(now)}`,
      template: 'adminLowStock',
      props: { threshold, items: [{ sku: v.sku, product: v.product.name, variant: `${v.color.name} · ${v.size}`, available: v.stock - v.reservedStock, link: `${siteUrl()}/admin/inventory/${v.id}` }] },
    });
  }
}

/**
 * Back-in-stock requests whose variant can be bought again (active, available, product visible).
 * Each request is emailed once (event key = request id) and marked notified. Run by the send-emails job,
 * so it catches every way stock comes back (restock, CSV, cancelled orders, released holds).
 */
export async function queueBackInStock(limit = 200): Promise<number> {
  const categories = await loadShopCategories();
  const requests = await db.backInStockRequest.findMany({
    // Visible AND launched: a Coming-soon product waits for its launch time.
    where: { notifiedAt: null, variant: { isActive: true, product: { AND: [visibleProductWhere(new Date(), categories.map((c) => c.id)), { OR: [{ launchAt: null }, { launchAt: { lte: new Date() } }] }] } } },
    take: limit,
    orderBy: { createdAt: 'asc' },
    include: {
      variant: {
        select: { stock: true, reservedStock: true, size: true, colorId: true, color: { select: { name: true } }, product: { select: { name: true, slug: true, images: { orderBy: { position: 'asc' }, take: 4, select: { url: true, colorId: true } } } } },
      },
    },
  });
  let n = 0;
  for (const r of requests) {
    const v = r.variant;
    if (v.stock - v.reservedStock <= 0) continue;
    const image = v.product.images.find((i) => i.colorId === v.colorId) ?? v.product.images[0];
    await db.$transaction(async (tx) => {
      const claimed = await tx.backInStockRequest.updateMany({ where: { id: r.id, notifiedAt: null }, data: { notifiedAt: new Date() } });
      if (!claimed.count) return;
      await queueEmail(tx, {
        event: `stock.back:${r.id}`,
        template: 'backInStock',
        to: r.email,
        props: { productName: v.product.name, variant: `${v.color.name} · ${v.size}`, link: `${siteUrl()}/product/${v.product.slug}`, imageUrl: image?.url ?? null },
      });
      n++;
    });
  }
  return n;
}
