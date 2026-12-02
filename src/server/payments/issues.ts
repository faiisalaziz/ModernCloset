import type { Prisma, PaymentIssueKind } from '@/generated/prisma/client';
import { db } from '@/lib/db';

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
  if (issue.razorpayPaymentId) {
    await client.paymentIssue.upsert({
      where: { kind_razorpayPaymentId: { kind: issue.kind, razorpayPaymentId: issue.razorpayPaymentId } },
      create: data,
      update: {},
    });
  } else {
    await client.paymentIssue.create({ data });
  }
}
