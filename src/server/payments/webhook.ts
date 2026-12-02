// Razorpay webhooks. Verified against the RAW body, processed once per event id, and safe in any
// order: a capture can arrive before or after the browser's verify call, a late "failed" never
// undoes a capture, and refund events can arrive before our own refund call returns.

import { createHash } from 'node:crypto';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { confirmPayment, paymentRowInclude, recordPaymentFailure } from './confirm';
import { flagPaymentIssue } from './issues';
import { razorpayConfig, safePayment, type RzpPayment, type RzpRefund } from './razorpay';
import { applyRefundEvent } from './refund';
import { webhookSignatureValid } from './signature';

export const HANDLED_EVENTS = ['payment.captured', 'payment.failed', 'order.paid', 'refund.processed', 'refund.failed'] as const;

type Envelope = {
  event?: string;
  payload?: { payment?: { entity?: RzpPayment }; refund?: { entity?: RzpRefund }; order?: { entity?: { id?: string } } };
};

export type WebhookResult = { status: 200 | 400 | 500; body: { ok: boolean; note?: string } };

export async function handleRazorpayWebhook(rawBody: string, signature: string | null, eventIdHeader: string | null): Promise<WebhookResult> {
  let secret: string;
  try {
    secret = razorpayConfig().webhookSecret;
  } catch {
    return { status: 500, body: { ok: false } };
  }
  if (!secret || !webhookSignatureValid(rawBody, signature, secret)) {
    console.warn('[payments] webhook with a bad signature rejected');
    return { status: 400, body: { ok: false } };
  }

  let env: Envelope;
  try {
    env = JSON.parse(rawBody) as Envelope;
  } catch {
    return { status: 400, body: { ok: false } };
  }
  const type = env.event ?? 'unknown';
  // Razorpay sends a unique x-razorpay-event-id; fall back to the body hash so a resend is still caught.
  const eventId = (eventIdHeader && eventIdHeader.length <= 100 ? eventIdHeader : null) ?? `sha256:${createHash('sha256').update(rawBody).digest('hex')}`;

  // Seen it before and finished it? Then do nothing. (Unfinished events are processed again.)
  const existing = await db.webhookEvent.findUnique({ where: { eventId } });
  if (existing?.processedAt) return { status: 200, body: { ok: true, note: 'duplicate' } };
  if (!existing) {
    try {
      await db.webhookEvent.create({ data: { eventId, type, payload: redact(env) as Prisma.InputJsonValue } });
    } catch {
      // Two deliveries at the same instant: the other one is handling it.
      return { status: 200, body: { ok: true, note: 'duplicate' } };
    }
  }

  try {
    const note = await dispatch(type, env);
    await db.webhookEvent.update({ where: { eventId }, data: { processedAt: new Date() } });
    return { status: 200, body: { ok: true, note } };
  } catch (e) {
    console.error('[payments] webhook', type, 'failed; Razorpay will retry:', e instanceof Error ? e.message : e);
    return { status: 500, body: { ok: false } };
  }
}

async function dispatch(type: string, env: Envelope): Promise<string> {
  switch (type) {
    case 'payment.captured':
    case 'order.paid':
    case 'payment.failed': {
      const p = env.payload?.payment?.entity;
      if (!p?.id) return 'no payment in payload';
      const row = p.order_id ? await db.payment.findUnique({ where: { razorpayOrderId: p.order_id }, include: paymentRowInclude }) : null;
      if (!row) {
        await flagPaymentIssue(db, {
          kind: 'UNKNOWN_ORDER',
          message: `Razorpay sent ${type} for order ${p.order_id ?? '(none)'}, which isn’t one of ours. Nothing was marked paid.`,
          razorpayOrderId: p.order_id,
          razorpayPaymentId: p.id,
          receivedAmount: p.amount,
          details: safePayment(p) as Prisma.InputJsonValue,
        });
        return 'unknown order';
      }
      if (type === 'payment.failed') {
        await recordPaymentFailure(row, p);
        return 'failure recorded';
      }
      const r = await confirmPayment(row, p);
      return r.result;
    }
    case 'refund.processed':
    case 'refund.failed': {
      const r = env.payload?.refund?.entity;
      if (!r?.id || !r.payment_id) return 'no refund in payload';
      const out = await applyRefundEvent(r, type === 'refund.processed' ? 'PROCESSED' : 'FAILED');
      if (out === 'unknownPayment') {
        await flagPaymentIssue(db, { kind: 'UNKNOWN_ORDER', message: `Razorpay sent ${type} for payment ${r.payment_id}, which isn’t one of ours.`, razorpayPaymentId: r.payment_id, receivedAmount: r.amount });
      }
      return out;
    }
    default:
      return 'ignored';
  }
}

/** Stored for audit; card, bank and UPI details are dropped. */
function redact(env: Envelope): Record<string, unknown> {
  const p = env.payload?.payment?.entity;
  const r = env.payload?.refund?.entity;
  return {
    event: env.event ?? null,
    payment: p ? safePayment(p) : null,
    refund: r ? { id: r.id, payment_id: r.payment_id, amount: r.amount, status: r.status } : null,
    order: env.payload?.order?.entity?.id ?? null,
  };
}
