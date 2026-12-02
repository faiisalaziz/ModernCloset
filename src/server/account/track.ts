// Guest order tracking: order number + the email or phone used. Shows the status and dates only:
// no items, address or amounts. "Not found" looks the same whichever detail is wrong.

import { z } from 'zod';
import { db } from '@/lib/db';
import { normalizePhone } from '@/lib/checkout/validation';
import { STATUS_LABELS, type OrderStatus } from '@/lib/orders/status';
import { trackingLink } from '@/lib/shipping/couriers';
import { enforceLimits, LIMITS, RateLimitError } from '@/server/auth/rate-limit';

export const trackSchema = z.strictObject({
  orderNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^WEB-\d{4}-\d{6,}$/, { error: 'Enter your order number, e.g. WEB-2026-000123.' }),
  contact: z.string().trim().min(5, { error: 'Enter the email or phone number used for the order.' }).max(254),
});

export type TrackResult =
  | { ok: true; orderNumber: string; status: string; placedAt: Date; timeline: { status: string; at: Date }[]; tracking: { courier: string; number: string; url: string | null } | null }
  | { ok: false; message: string; field?: 'orderNumber' | 'contact'; values?: { orderNumber: string; contact: string } };

const NOT_FOUND = 'We couldn’t find an order with those details. Check the order number and the email or phone you used.';

export async function trackOrder(raw: unknown, ip: string): Promise<TrackResult> {
  const input = trackSchema.safeParse(raw);
  if (!input.success) {
    const i = input.error.issues[0]!;
    return { ok: false, message: i.message, field: i.path[0] === 'contact' ? 'contact' : 'orderNumber' };
  }
  const { orderNumber, contact } = input.data;
  try {
    await enforceLimits(LIMITS.trackIp(ip), LIMITS.trackOrder(orderNumber));
  } catch (e) {
    if (e instanceof RateLimitError) return { ok: false, message: 'Too many attempts. Please try again in a few minutes.' };
    throw e;
  }

  const order = await db.order.findUnique({
    where: { orderNumber },
    select: {
      orderNumber: true,
      email: true,
      phone: true,
      status: true,
      placedAt: true,
      courierName: true,
      trackingNumber: true,
      statusHistory: { orderBy: { createdAt: 'asc' }, select: { toStatus: true, createdAt: true } },
    },
  });
  const email = contact.toLowerCase();
  const phone = normalizePhone(contact);
  const matches = !!order && (order.email === email || (/^[6-9]\d{9}$/.test(phone) && order.phone === phone));
  if (!order || !matches) return { ok: false, message: NOT_FOUND };

  const link = trackingLink(order.courierName, order.trackingNumber);
  return {
    ok: true,
    orderNumber: order.orderNumber,
    status: STATUS_LABELS[order.status as OrderStatus],
    placedAt: order.placedAt,
    timeline: order.statusHistory.map((h) => ({ status: STATUS_LABELS[h.toStatus as OrderStatus], at: h.createdAt })),
    tracking: order.trackingNumber && order.courierName ? { courier: link?.name ?? order.courierName, number: order.trackingNumber, url: link?.url ?? null } : null,
  };
}
