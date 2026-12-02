'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/lib/db';
import { guardAction, isDenied } from '@/server/admin/guard';
import { logAudit } from '@/server/audit';

const idSchema = z.string().trim().min(1).max(40);

/** Marks a payment issue as handled (the admin refunded, contacted the customer, etc.). */
export async function resolvePaymentIssueAction(formData: FormData): Promise<void> {
  const actor = await guardAction('orders.manage');
  if (isDenied(actor)) return;
  const id = idSchema.safeParse(formData.get('id'));
  if (!id.success) return;
  await db.$transaction(async (tx) => {
    const before = await tx.paymentIssue.findUnique({ where: { id: id.data }, select: { id: true, kind: true, resolvedAt: true } });
    if (!before || before.resolvedAt) return;
    const after = await tx.paymentIssue.update({ where: { id: id.data }, data: { resolvedAt: new Date() }, select: { id: true, kind: true, resolvedAt: true } });
    await logAudit({ actor, action: 'paymentIssue.resolve', entity: 'PaymentIssue', entityId: id.data, before, after, tx });
  });
  revalidatePath('/admin/payment-issues');
}
