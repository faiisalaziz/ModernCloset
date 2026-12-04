// Customer returns and size exchanges: what can be returned, the photo upload permission, and
// creating a request. Everything is checked here, with the order row locked, so a double submit or
// two tabs can never ask to return more than was bought.

import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { imageProblem } from '@/lib/catalog/image-rules';
import { db } from '@/lib/db';
import { RETURNABLE_ORDER_STATUSES, isFinalSale, remainingToReturn, returnDeadline, returnValue, withinReturnWindow } from '@/lib/returns/rules';
import type { OrderStatus } from '@/lib/orders/status';
import { siteUrl } from '@/lib/site';
import { logAudit } from '@/server/audit';
import { cloudinaryFolder, getCloudinary, type SignedUpload } from '@/server/cloudinary';
import { kickEmails, queueAdminAlert, queueEmail } from '@/server/email/outbox';
import { tokenMatches } from '@/server/orders/access';
import { ORDER_NUMBER_PATTERN } from '@/server/orders/number';
import { changeOrderStatus } from '@/server/orders/transitions';
import { orderLink } from '@/server/payments/emails';
import { getSettings } from '@/server/settings';

type Tx = Prisma.TransactionClient;
type Client = Tx | typeof db;

/** Who is asking: the logged-in owner, or a guest with the order's secret link. */
export type ReturnViewer = { userId: string | null; token: string | null };

export const MAX_RETURN_PHOTOS = 3;
export const returnPhotoFolder = (orderId: string) => cloudinaryFolder(`returns/${orderId}`);

const yearFmt = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', year: 'numeric' });

async function nextReturnNumber(tx: Tx, now: Date) {
  const year = yearFmt.format(now);
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("key", "value", "createdAt", "updatedAt") VALUES (${`return:${year}`}, 1, now(), now())
    ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1, "updatedAt" = now()
    RETURNING "value"`;
  return `RET-${year}-${String(rows[0]!.value).padStart(6, '0')}`;
}

/** The order, only if this viewer may see it (owner, or a guest with the right link). */
async function viewerOrder(client: Client, orderNumber: string, viewer: ReturnViewer) {
  if (!ORDER_NUMBER_PATTERN.test(orderNumber)) return null;
  const o = await client.order.findUnique({ where: { orderNumber }, select: { id: true, userId: true, guestAccessHash: true, kind: true } });
  if (!o || o.kind !== 'ORDER') return null;
  const owner = !!o.userId && o.userId === viewer.userId;
  if (!owner && !tokenMatches(viewer.token, o.guestAccessHash)) return null;
  return o;
}

/** Category id → is it (or any parent) final sale. */
async function finalSaleCategories(client: Client): Promise<Map<string, boolean>> {
  const cats = await client.category.findMany({ select: { id: true, parentId: true, nonReturnable: true } });
  const byId = new Map(cats.map((c) => [c.id, c]));
  const out = new Map<string, boolean>();
  for (const c of cats) {
    const chain: { nonReturnable: boolean }[] = [];
    let cur: typeof c | undefined = c;
    for (let i = 0; cur && i < 10; i++) {
      chain.push(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    out.set(c.id, isFinalSale(false, chain));
  }
  return out;
}

/** Units of each order line already in requests that weren't rejected. */
async function unitsInRequests(client: Client, orderId: string): Promise<Map<string, number>> {
  const rows = await client.returnItem.groupBy({
    by: ['orderItemId'],
    where: { returnRequest: { orderId, status: { not: 'REJECTED' } } },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [r.orderItemId, r._sum.quantity ?? 0]));
}

const itemSelect = {
  id: true,
  productName: true,
  size: true,
  colorName: true,
  imageUrl: true,
  quantity: true,
  lineTotal: true,
  discountAmount: true,
  taxableValue: true,
  gstAmount: true,
  cgstAmount: true,
  sgstAmount: true,
  igstAmount: true,
  variant: { select: { id: true, colorId: true, product: { select: { id: true, nonReturnable: true, categoryId: true } } } },
} satisfies Prisma.OrderItemSelect;

export type ReturnOptions = Awaited<ReturnType<typeof returnOptions>>;

/** What this viewer can return from the order right now (null = not their order / not found). */
export async function returnOptions(orderNumber: string, viewer: ReturnViewer, now = new Date()) {
  const o = await viewerOrder(db, orderNumber, viewer);
  if (!o) return null;
  const settings = await getSettings();
  const order = await db.order.findUniqueOrThrow({
    where: { id: o.id },
    select: { id: true, orderNumber: true, status: true, deliveredAt: true, items: { select: itemSelect, orderBy: { createdAt: 'asc' } } },
  });
  const finalCats = await finalSaleCategories(db);
  const used = await unitsInRequests(db, order.id);
  const windowDays = settings['returns.windowDays'];
  const deadline = order.deliveredAt ? returnDeadline(order.deliveredAt, windowDays) : null;
  const statusOk = (RETURNABLE_ORDER_STATUSES as readonly string[]).includes(order.status);
  const inWindow = withinReturnWindow(order.deliveredAt, windowDays, now);
  const closedReason = !statusOk
    ? order.status === 'SHIPPED' || order.status === 'PROCESSING' || order.status === 'PAID'
      ? 'Returns and exchanges open once your order is delivered.'
      : 'This order can’t be returned.'
    : !inWindow
      ? `The ${windowDays}-day return window for this order has closed.`
      : null;

  // Other sizes in the same colour that can be bought now (for exchanges).
  const productIds = [...new Set(order.items.map((i) => i.variant.product.id))];
  const siblings = await db.productVariant.findMany({
    where: { productId: { in: productIds }, isActive: true },
    select: { id: true, productId: true, colorId: true, size: true, stock: true, reservedStock: true },
    orderBy: { createdAt: 'asc' },
  });

  const items = order.items.map((i) => {
    const finalSale = isFinalSale(i.variant.product.nonReturnable, [{ nonReturnable: finalCats.get(i.variant.product.categoryId) ?? false }]);
    const remaining = remainingToReturn(i.quantity, used.get(i.id) ?? 0);
    const exchangeSizes = siblings
      .filter((v) => v.productId === i.variant.product.id && v.colorId === i.variant.colorId && v.id !== i.variant.id && v.stock - v.reservedStock > 0)
      .map((v) => ({ variantId: v.id, size: v.size, available: v.stock - v.reservedStock }));
    return {
      orderItemId: i.id,
      name: i.productName,
      size: i.size,
      color: i.colorName,
      image: i.imageUrl,
      quantity: i.quantity,
      remaining,
      finalSale,
      /** What one more unit is worth (shown to the customer as a guide). */
      unitValue: remaining > 0 ? returnValue(i, i.quantity - remaining, 1).value : 0,
      exchangeSizes,
    };
  });
  const returns = await db.returnRequest.findMany({
    where: { orderId: order.id },
    orderBy: { createdAt: 'desc' },
    select: { number: true, type: true, status: true, createdAt: true, rejectReason: true, refundAmount: true, items: { select: { quantity: true, orderItem: { select: { productName: true, size: true } }, exchangeVariant: { select: { size: true } } } } },
  });
  return {
    orderNumber: order.orderNumber,
    open: closedReason === null && items.some((i) => i.remaining > 0 && !i.finalSale),
    closedReason,
    deadline,
    windowDays,
    reasons: settings['returns.reasons'],
    photosEnabled: getCloudinary().configured(),
    items,
    returns,
  };
}

/** Permission to upload one photo for a return on this order (straight to Cloudinary). */
export async function requestReturnUpload(orderNumber: string, viewer: ReturnViewer): Promise<{ ok: true; upload: SignedUpload } | { ok: false; message: string }> {
  const cloudinary = getCloudinary();
  if (!cloudinary.configured()) return { ok: false, message: 'Photo uploads aren’t available right now. You can send the request without photos.' };
  const o = await viewerOrder(db, orderNumber, viewer);
  if (!o) return { ok: false, message: 'Order not found.' };
  return { ok: true, upload: cloudinary.signUpload(returnPhotoFolder(o.id)) };
}

export const createReturnSchema = z.strictObject({
  orderNumber: z.string().regex(ORDER_NUMBER_PATTERN),
  type: z.enum(['REFUND', 'EXCHANGE'], { error: 'Choose a refund or an exchange.' }),
  reason: z.string().trim().min(2).max(40),
  note: z.string().trim().max(500, { error: 'Keep the note under 500 characters.' }).optional().transform((v) => v || null),
  items: z
    .array(
      z.strictObject({
        orderItemId: z.string().trim().min(1).max(40),
        quantity: z.number().int().min(1).max(99),
        exchangeVariantId: z.string().trim().min(1).max(40).optional(),
      }),
    )
    .min(1, { error: 'Choose at least one item.' })
    .max(50),
  photos: z
    .array(z.strictObject({ publicId: z.string().min(1).max(300), version: z.union([z.string(), z.number()]), signature: z.string().min(1).max(100) }))
    .max(MAX_RETURN_PHOTOS, { error: `At most ${MAX_RETURN_PHOTOS} photos.` })
    .default([]),
});

export type CreateReturnResult = { ok: true; number: string } | { ok: false; status: number; message: string; field?: string };

export async function createReturnRequest(viewer: ReturnViewer, raw: unknown, now = new Date()): Promise<CreateReturnResult> {
  const parsed = createReturnSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, status: 400, message: issue?.message ?? 'Invalid request.', field: issue?.path[0]?.toString() };
  }
  const input = parsed.data;
  const settings = await getSettings();
  if (!settings['returns.reasons'].some((r) => r.code === input.reason)) return { ok: false, status: 400, field: 'reason', message: 'Choose a reason.' };
  if (new Set(input.items.map((i) => i.orderItemId)).size !== input.items.length) return { ok: false, status: 400, message: 'Each item can be listed once.' };
  if (input.type === 'EXCHANGE' && input.items.some((i) => !i.exchangeVariantId)) return { ok: false, status: 400, field: 'items', message: 'Choose the new size for each item.' };
  if (input.type === 'REFUND' && input.items.some((i) => i.exchangeVariantId)) return { ok: false, status: 400, message: 'Invalid request.' };

  const o = await viewerOrder(db, input.orderNumber, viewer);
  if (!o) return { ok: false, status: 404, message: 'Order not found.' };

  // Photos: our account, this order's folder, and really a JPG/PNG/WebP of at most 5 MB (asked from Cloudinary).
  const cloudinary = getCloudinary();
  const photos: { url: string; publicId: string; bytes: number; format: string }[] = [];
  for (const p of input.photos) {
    if (!cloudinary.configured() || !cloudinary.verifyUploadSignature(p.publicId, p.version, p.signature) || !p.publicId.startsWith(`${returnPhotoFolder(o.id)}/`)) {
      return { ok: false, status: 400, field: 'photos', message: 'A photo couldn’t be verified. Please upload it again.' };
    }
    const asset = await cloudinary.getAsset(p.publicId);
    const problem = asset ? imageProblem(asset) : 'A photo couldn’t be found. Please upload it again.';
    if (problem || !asset) {
      if (asset) await cloudinary.destroy(p.publicId).catch(() => {});
      return { ok: false, status: 400, field: 'photos', message: problem ?? 'Invalid photo.' };
    }
    photos.push({ url: asset.secureUrl, publicId: p.publicId, bytes: asset.bytes, format: asset.format });
  }

  const result = await db.$transaction(async (tx): Promise<CreateReturnResult & { id?: string }> => {
    // The order row is locked: a second request (double click, other tab) waits and then sees this one.
    const locked = await tx.$queryRaw<{ id: string; status: OrderStatus; deliveredAt: Date | null; email: string; userId: string | null }[]>`
      SELECT "id", "status", "deliveredAt", "email", "userId" FROM "Order" WHERE "id" = ${o.id} FOR UPDATE`;
    const order = locked[0]!;
    if (!(RETURNABLE_ORDER_STATUSES as readonly string[]).includes(order.status)) return { ok: false, status: 409, message: 'This order can’t be returned yet: returns open once it is delivered.' };
    if (!withinReturnWindow(order.deliveredAt, settings['returns.windowDays'], now)) {
      return { ok: false, status: 409, message: `The ${settings['returns.windowDays']}-day return window for this order has closed.` };
    }
    const lines = new Map((await tx.orderItem.findMany({ where: { orderId: order.id }, select: itemSelect })).map((i) => [i.id, i]));
    const used = await unitsInRequests(tx, order.id);
    const finalCats = await finalSaleCategories(tx);

    const rows: Prisma.ReturnItemCreateWithoutReturnRequestInput[] = [];
    for (const it of input.items) {
      const line = lines.get(it.orderItemId);
      if (!line) return { ok: false, status: 400, message: 'That item isn’t part of this order.' };
      if (isFinalSale(line.variant.product.nonReturnable, [{ nonReturnable: finalCats.get(line.variant.product.categoryId) ?? false }])) {
        return { ok: false, status: 409, message: `${line.productName} is final sale and can’t be returned or exchanged.` };
      }
      const already = used.get(line.id) ?? 0;
      const left = remainingToReturn(line.quantity, already);
      if (it.quantity > left) {
        return {
          ok: false,
          status: 409,
          message: left === 0 ? `${line.productName} (${line.size}) is already in a return request.` : `You can return at most ${left} more of ${line.productName} (${line.size}).`,
        };
      }
      if (it.exchangeVariantId) {
        const v = await tx.productVariant.findUnique({ where: { id: it.exchangeVariantId }, select: { id: true, productId: true, colorId: true, isActive: true, stock: true, reservedStock: true, size: true } });
        if (!v || v.productId !== line.variant.product.id || v.colorId !== line.variant.colorId || v.id === line.variant.id || !v.isActive) {
          return { ok: false, status: 400, message: 'Choose one of the sizes offered for the exchange.' };
        }
        if (v.stock - v.reservedStock < it.quantity) return { ok: false, status: 409, message: `Sorry, size ${v.size} just sold out. Choose another size or a refund.` };
      }
      const money = returnValue(line, already, it.quantity);
      rows.push({
        orderItem: { connect: { id: line.id } },
        quantity: it.quantity,
        ...money,
        ...(it.exchangeVariantId ? { exchangeVariant: { connect: { id: it.exchangeVariantId } } } : {}),
      });
    }

    const number = await nextReturnNumber(tx, now);
    const req = await tx.returnRequest.create({
      data: {
        number,
        orderId: order.id,
        userId: order.userId,
        type: input.type,
        reason: input.reason,
        customerNote: input.note,
        items: { create: rows },
        photos: { create: photos },
      },
    });
    if (order.status !== 'RETURN_REQUESTED') {
      await changeOrderStatus(tx, { id: order.id, status: order.status }, 'RETURN_REQUESTED', { changedById: viewer.userId, note: `${input.type === 'EXCHANGE' ? 'Exchange' : 'Return'} ${number} requested.` });
    }
    await logAudit({ actor: viewer.userId, action: 'return.request', entity: 'ReturnRequest', entityId: req.id, after: { number, orderId: order.id, type: input.type, reason: input.reason, items: input.items }, tx });
    await queueReturnEmail(tx, req.id, 'returnRequested');
    const reasonLabel = settings['returns.reasons'].find((r) => r.code === input.reason)?.label ?? input.reason;
    const orderNumber = input.orderNumber;
    await queueAdminAlert(tx, {
      event: `admin.return:${number}`,
      template: 'adminNewReturn',
      props: { returnNumber: number, orderNumber, type: input.type, reason: reasonLabel, lines: rows.length, adminLink: `${siteUrl()}/admin/returns/${req.id}` },
    });
    return { ok: true, number, id: req.id };
  });
  if (result.ok) await kickEmails();
  return result.ok ? { ok: true, number: result.number } : result;
}

// ───────── Emails ─────────

export type ReturnEmailTemplate = 'returnRequested' | 'returnApproved' | 'returnRejected' | 'returnReceived';

/** Queues one of the return emails to the order's email (once per return and step). */
export async function queueReturnEmail(client: Client, returnId: string, template: ReturnEmailTemplate, extra: { reason?: string; address?: string | null } = {}) {
  const r = await client.returnRequest.findUniqueOrThrow({
    where: { id: returnId },
    select: {
      number: true,
      type: true,
      method: true,
      order: { select: { id: true, orderNumber: true, userId: true, email: true } },
      items: { select: { quantity: true, orderItem: { select: { productName: true, colorName: true, size: true } }, exchangeVariant: { select: { size: true, color: { select: { name: true } } } } } },
    },
  });
  const base = {
    returnNumber: r.number,
    orderNumber: r.order.orderNumber,
    link: orderLink(r.order),
    type: r.type,
    items: r.items.map((i) => ({
      name: i.orderItem.productName,
      variant: `${i.orderItem.colorName} · ${i.orderItem.size}`,
      qty: i.quantity,
      exchangeTo: i.exchangeVariant ? `${i.exchangeVariant.color.name} · ${i.exchangeVariant.size}` : null,
    })),
  };
  const event = `return.${template.replace('return', '').toLowerCase()}:${r.number}`;
  if (template === 'returnApproved') {
    await queueEmail(client, { event, template, to: r.order.email, props: { ...base, method: r.method ?? 'CUSTOMER_SHIPS', address: extra.address ?? null } });
  } else if (template === 'returnRejected') {
    await queueEmail(client, { event, template, to: r.order.email, props: { ...base, reason: extra.reason ?? '' } });
  } else {
    await queueEmail(client, { event, template, to: r.order.email, props: base });
  }
}
