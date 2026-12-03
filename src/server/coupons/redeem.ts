// A coupon use becomes a CouponRedemption only when its order is paid (markOrderPaid, same transaction).
// While the order waits for payment, the order itself holds the reservation (see coupons.ts).

import type { Prisma } from '@/generated/prisma/client';
import { usesSoFar } from './coupons';

type Tx = Prisma.TransactionClient;

/**
 * Records the redemption (once per order: orderId is unique). For a late payment the reservation had
 * lapsed; the customer still gets the price they paid, but if that took the coupon over its limit a
 * staff note on the order says so.
 */
export async function recordRedemption(tx: Tx, orderId: string, latePayment: boolean): Promise<void> {
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { couponId: true, couponCode: true, userId: true, email: true, discountTotal: true } });
  if (!o.couponId) return;
  const before = latePayment ? await usesSoFar(tx, o.couponId, new Date()) : 0;
  const { count } = await tx.couponRedemption.createMany({
    data: [{ couponId: o.couponId, orderId, userId: o.userId, email: o.email.toLowerCase(), discountAmount: o.discountTotal }],
    skipDuplicates: true,
  });
  if (!count || !latePayment) return;
  const coupon = await tx.coupon.findUnique({ where: { id: o.couponId }, select: { usageLimit: true } });
  if (coupon?.usageLimit !== null && coupon?.usageLimit !== undefined && before >= coupon.usageLimit) {
    await tx.orderNote.create({
      data: { orderId, body: `Coupon ${o.couponCode} had reached its usage limit when this late payment arrived. The customer kept the discounted price they paid.` },
    });
  }
}
