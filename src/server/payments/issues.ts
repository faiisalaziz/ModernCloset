import type { Prisma, PaymentIssueKind } from '@/generated/prisma/client';
import { db } from '@/lib/db';
import { siteUrl } from '@/lib/site';
import { kickEmails, queueAdminAlert } from '@/server/email/outbox';

type Client = Prisma.TransactionClient | typeof db;

export type IssueInput = {
  kind: PaymentIssueKind;
  message: string;
  orderId?: string | null;
  paymentId?: string | null;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  expectedAmount?: number | null;
  receivedAmount?: number | null;
  details?: Prisma.InputJsonValue;
};

/**
 * Puts a payment problem in the admin review queue (Admin › Payment issues) and logs it.
 * The same kind for the same Razorpay payment is recorded once, so repeated events don't pile up.
 * Never logs secrets: only ids, amounts and the message.
 */
export async function flagPaymentIssue(client: Client, issue: IssueInput): Promise<void> {
  console.error('[payments] needs review:', issue.kind, issue.message, {
    orderId: issue.orderId ?? null,
    razorpayOrderId: issue.razorpayOrderId ?? null,
    razorpayPaymentId: issue.razorpayPaymentId ?? null,
    expectedAmount: issue.expectedAmount ?? null,
    receivedAmount: issue.receivedAmount ?? null,
  });
  const data = {
    kind: issue.kind,
    message: issue.message,
    orderId: issue.orderId ?? null,
    paymentId: issue.paymentId ?? null,
    razorpayOrderId: issue.razorpayOrderId ?? null,
    razorpayPaymentId: issue.razorpayPaymentId ?? null,
    expectedAmount: issue.expectedAmount ?? null,
    receivedAmount: issue.receivedAmount ?? null,
    details: issue.details,
  };
  const saved = issue.razorpayPaymentId
    ? await client.paymentIssue.upsert({
        where: { kind_razorpayPaymentId: { kind: issue.kind, razorpayPaymentId: issue.razorpayPaymentId } },
        create: data,
        update: {},
      })
    : await client.paymentIssue.create({ data });

  // Admins get an email per issue (the key is the issue id, so a repeated event emails once).
  const order = issue.orderId ? await client.order.findUnique({ where: { id: issue.orderId }, select: { orderNumber: true } }) : null;
  await queueAdminAlert(client, {
    event: `payment.issue:${saved.id}`,
    template: 'adminPaymentIssue',
    props: { kind: issue.kind, message: issue.message, orderNumber: order?.orderNumber ?? null, adminLink: `${siteUrl()}/admin/payment-issues` },
  });
  if (client === db) await kickEmails(); // inside a transaction the send-emails job sends it after commit
}
