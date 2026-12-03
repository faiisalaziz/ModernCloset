import { formatINR } from '@/lib/money';
import { siteUrl } from '@/lib/site';
import { getEmailService } from '@/server/email';
import { guestOrderToken } from '@/server/orders/access';

type OrderForEmail = { id: string; orderNumber: string; email: string; grandTotal: number; userId: string | null };

function orderLink(o: OrderForEmail) {
  return `${siteUrl()}/order/${o.orderNumber}${o.userId ? '' : `?t=${guestOrderToken(o.id)}`}`;
}

/** Sent after a payment is confirmed. Failures are logged, never thrown (the order is already paid). */
export async function sendOrderConfirmation(o: OrderForEmail, invoiceNumber: string | null) {
  try {
    await getEmailService().send({
      to: o.email,
      subject: `Order ${o.orderNumber} confirmed`,
      text: [
        'Thank you for shopping with Modern Closet.',
        '',
        `We’ve received your payment of ${formatINR(o.grandTotal)} for order ${o.orderNumber}.`,
        invoiceNumber ? `Invoice number: ${invoiceNumber}` : '',
        '',
        `View your order: ${orderLink(o)}`,
        '',
        'We’ll email you again when it ships.',
      ]
        .filter((l) => l !== null)
        .join('\n'),
    });
  } catch (e) {
    console.error('[payments] confirmation email failed for', o.orderNumber, e instanceof Error ? e.message : e);
  }
}

/** Late payment that couldn't be fulfilled: the money is on its way back. */
export async function sendLatePaymentRefund(o: OrderForEmail, amount: number, why: 'soldOut' | 'cancelled' = 'soldOut') {
  try {
    await getEmailService().send({
      to: o.email,
      subject: `Refund for order ${o.orderNumber}`,
      text: [
        why === 'cancelled'
          ? `A payment for order ${o.orderNumber} reached us after the order had been cancelled, so we haven’t charged you for it.`
          : `Your payment for order ${o.orderNumber} reached us after the time we could hold your items, and some of them have since sold out.`,
        '',
        `We’ve started a full refund of ${formatINR(amount)} to your original payment method. Banks usually take 5–7 working days to show it.`,
        '',
        `Order details: ${orderLink(o)}`,
        '',
        'Sorry for the trouble. You’re welcome to place the order again from your bag.',
      ].join('\n'),
    });
  } catch (e) {
    console.error('[payments] refund email failed for', o.orderNumber, e instanceof Error ? e.message : e);
  }
}

async function sendSafely(o: OrderForEmail, subject: string, lines: string[]) {
  try {
    await getEmailService().send({ to: o.email, subject, text: lines.join('\n') });
  } catch (e) {
    console.error('[orders] email failed for', o.orderNumber, e instanceof Error ? e.message : e);
  }
}

/** The parcel has left: courier and AWB (with a tracking link when we know the courier). */
export async function sendOrderShipped(o: OrderForEmail, courier: string, awb: string, trackUrl: string | null) {
  await sendSafely(o, `Order ${o.orderNumber} has shipped`, [
    `Good news: order ${o.orderNumber} is on its way.`,
    '',
    `Courier: ${courier}`,
    `Tracking number: ${awb}`,
    trackUrl ? `Track it: ${trackUrl}` : '',
    '',
    `Order details: ${orderLink(o)}`,
  ]);
}

/** The store cancelled the order. */
export async function sendOrderCancelledByStore(o: OrderForEmail, paid: boolean) {
  await sendSafely(o, `Order ${o.orderNumber} has been cancelled`, [
    `We’re sorry: we had to cancel order ${o.orderNumber}.`,
    '',
    paid ? 'You’ll get a separate email when your refund is on its way.' : 'You haven’t been charged for it.',
    '',
    `Order details: ${orderLink(o)}`,
  ]);
}

/** A refund (full or partial) issued by the store. */
export async function sendRefundIssued(o: OrderForEmail, amount: number) {
  await sendSafely(o, `Refund for order ${o.orderNumber}`, [
    `We’ve started a refund of ${formatINR(amount)} for order ${o.orderNumber} to your original payment method.`,
    'Banks usually take 5–7 working days to show it.',
    '',
    `Order details: ${orderLink(o)}`,
  ]);
}
