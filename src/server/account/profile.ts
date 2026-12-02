// Profile: name and phone, change password, delete account. Each works only on the logged-in user.

import { z } from 'zod';
import { db } from '@/lib/db';
import { normalizePhone } from '@/lib/checkout/validation';
import { changePassword } from '@/server/auth/service';
import { verifyPassword } from '@/server/auth/passwords';

export type ProfileResult = { ok: true; message: string; loggedOut?: true } | { ok: false; message: string; fields?: Record<string, string> };

const profileSchema = z.strictObject({
  name: z.string().trim().min(1, { error: 'Enter your name.' }).max(80, { error: 'Use 80 characters or fewer.' }),
  phone: z
    .string()
    .trim()
    .max(20)
    .transform((v) => (v ? normalizePhone(v) : ''))
    .refine((v) => v === '' || /^[6-9]\d{9}$/.test(v), { error: 'Enter a 10-digit Indian mobile number, or leave it empty.' }),
});

export async function updateMyProfile(userId: string, raw: unknown): Promise<ProfileResult> {
  const p = profileSchema.safeParse(raw);
  if (!p.success) {
    const fields: Record<string, string> = {};
    for (const i of p.error.issues) fields[String(i.path[0] ?? 'form')] ??= i.message;
    return { ok: false, message: 'Please check the highlighted fields.', fields };
  }
  await db.user.update({ where: { id: userId }, data: { name: p.data.name, phone: p.data.phone || null } });
  return { ok: true, message: 'Profile saved.' };
}

/** Needs the current password. Logs out every session, this one included. */
export async function changeMyPassword(userId: string, raw: { currentPassword?: unknown; newPassword?: unknown; confirmPassword?: unknown }): Promise<ProfileResult> {
  const current = typeof raw.currentPassword === 'string' ? raw.currentPassword : '';
  const next = typeof raw.newPassword === 'string' ? raw.newPassword : '';
  if (next !== raw.confirmPassword) return { ok: false, message: 'The new passwords don’t match.', fields: { confirmPassword: 'The new passwords don’t match.' } };
  if (!current) return { ok: false, message: 'Enter your current password.', fields: { currentPassword: 'Enter your current password.' } };
  const r = await changePassword(userId, current, next);
  if (!r.ok) {
    const fields = 'errors' in r && r.errors ? (r.errors as Record<string, string>) : {};
    const mapped: Record<string, string> = {};
    for (const [k, v] of Object.entries(fields)) mapped[k === 'password' ? 'newPassword' : k] = v;
    return { ok: false, message: Object.values(mapped)[0] ?? 'Couldn’t change your password.', fields: mapped };
  }
  return { ok: true, message: 'Password changed. Please log in again with your new password.', loggedOut: true };
}

export async function hasPassword(userId: string): Promise<boolean> {
  return !!(await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } }))?.passwordHash;
}

// Orders still in progress: deleting the account now would leave the customer unable to follow them.
const ACTIVE = ['PENDING', 'PAID', 'PROCESSING', 'SHIPPED', 'RETURN_REQUESTED'] as const;

/**
 * Deletes the account: personal data is removed or anonymised; orders and invoices are kept (with
 * their address snapshots) because GST law requires keeping them. Logs out every session.
 * Confirm with the password, or (accounts without one, e.g. Google) by typing the email address.
 */
export async function deleteMyAccount(userId: string, raw: { password?: unknown; confirmEmail?: unknown }): Promise<ProfileResult> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, passwordHash: true, deletedAt: true } });
  if (!user || user.deletedAt) return { ok: false, message: 'Account not found.' };

  if (user.passwordHash) {
    const pw = typeof raw.password === 'string' ? raw.password : '';
    if (!pw || !(await verifyPassword(user.passwordHash, pw))) return { ok: false, message: 'Your password is incorrect.', fields: { password: 'Your password is incorrect.' } };
  } else {
    const typed = typeof raw.confirmEmail === 'string' ? raw.confirmEmail.trim().toLowerCase() : '';
    if (typed !== user.email) return { ok: false, message: 'Type your email address to confirm.', fields: { confirmEmail: 'Type your email address exactly to confirm.' } };
  }

  const active = await db.order.count({ where: { userId, status: { in: [...ACTIVE] } } });
  if (active > 0) {
    return { ok: false, message: `You have ${active === 1 ? 'an order' : `${active} orders`} still in progress. Please wait until ${active === 1 ? 'it is' : 'they are'} delivered or cancelled, then delete your account.` };
  }

  await db.$transaction(async (tx) => {
    await tx.address.deleteMany({ where: { userId } });
    await tx.cart.deleteMany({ where: { userId } });
    await tx.wishlistItem.deleteMany({ where: { userId } });
    await tx.backInStockRequest.deleteMany({ where: { OR: [{ userId }, { email: user.email }] } });
    await tx.authToken.deleteMany({ where: { userId } });
    await tx.oAuthAccount.deleteMany({ where: { userId } });
    await tx.user.update({
      where: { id: userId },
      data: {
        name: null,
        email: `deleted-${userId}@deleted.invalid`,
        phone: null,
        passwordHash: null,
        emailVerified: null,
        deletedAt: new Date(),
        sessionVersion: { increment: 1 }, // logs out every session
      },
    });
  });
  return { ok: true, message: 'Your account has been deleted.', loggedOut: true };
}
