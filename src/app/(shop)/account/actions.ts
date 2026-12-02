'use server';

// Account actions. Each one starts with requireUser() and passes ONLY the logged-in user's id to the
// server functions, which scope every query by it. Ids from the form are never trusted on their own.

import { revalidatePath } from 'next/cache';
import { signOut } from '@/auth';
import { requireUser } from '@/server/auth/session';
import { deleteMyAddress, saveMyAddress, setMyDefaultAddress } from '@/server/account/addresses';
import { cancelMyOrder } from '@/server/account/cancel';
import { changeMyPassword, deleteMyAccount, updateMyProfile } from '@/server/account/profile';

/** `values`: what was typed, so a form that failed validation can be shown again filled in (React resets forms after an action). */
export type FormResult = { ok?: boolean; message?: string; fields?: Record<string, string>; values?: Record<string, string>; at?: number };

async function me() {
  try {
    return await requireUser();
  } catch {
    return null;
  }
}
const LOGGED_OUT: FormResult = { ok: false, message: 'Your session has ended. Please log in again.' };
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === 'string' ? v : '';
};

export async function cancelOrderAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await me();
  if (!user) return LOGGED_OUT;
  const orderNumber = str(fd, 'orderNumber');
  const r = await cancelMyOrder(user.id, { orderNumber, reason: str(fd, 'reason') || undefined });
  revalidatePath(`/account/orders/${orderNumber}`);
  revalidatePath('/account/orders');
  return { ok: r.ok, message: r.message, at: Date.now() };
}

export async function saveAddressAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await me();
  if (!user) return LOGGED_OUT;
  const id = str(fd, 'id') || null;
  const raw = {
    fullName: str(fd, 'fullName'),
    phone: str(fd, 'phone'),
    line1: str(fd, 'line1'),
    line2: str(fd, 'line2') || undefined,
    landmark: str(fd, 'landmark') || undefined,
    city: str(fd, 'city'),
    state: str(fd, 'state'),
    pincode: str(fd, 'pincode'),
  };
  const r = await saveMyAddress(user.id, id, raw, fd.get('isDefault') === 'on');
  if (r.ok) revalidatePath('/account/addresses');
  const values = { fullName: raw.fullName, phone: raw.phone, line1: raw.line1, line2: raw.line2 ?? '', landmark: raw.landmark ?? '', city: raw.city, state: raw.state, pincode: raw.pincode };
  return { ok: r.ok, message: r.message, fields: r.ok ? undefined : r.fields, values: r.ok ? undefined : values, at: Date.now() };
}

export async function deleteAddressAction(fd: FormData): Promise<void> {
  const user = await me();
  if (!user) return;
  await deleteMyAddress(user.id, str(fd, 'id'));
  revalidatePath('/account/addresses');
}

export async function setDefaultAddressAction(fd: FormData): Promise<void> {
  const user = await me();
  if (!user) return;
  await setMyDefaultAddress(user.id, str(fd, 'id'));
  revalidatePath('/account/addresses');
}

export async function updateProfileAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await me();
  if (!user) return LOGGED_OUT;
  const values = { name: str(fd, 'name'), phone: str(fd, 'phone') };
  const r = await updateMyProfile(user.id, values);
  if (r.ok) revalidatePath('/account', 'layout');
  return { ok: r.ok, message: r.message, fields: r.ok ? undefined : r.fields, values, at: Date.now() };
}

export async function changePasswordAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await me();
  if (!user) return LOGGED_OUT;
  const r = await changeMyPassword(user.id, { currentPassword: str(fd, 'currentPassword'), newPassword: str(fd, 'newPassword'), confirmPassword: str(fd, 'confirmPassword') });
  if (r.ok) await signOut({ redirectTo: '/login?notice=password-changed' }); // every session, this one too
  return { ok: r.ok, message: r.message, fields: r.ok ? undefined : r.fields, at: Date.now() };
}

export async function deleteAccountAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await me();
  if (!user) return LOGGED_OUT;
  const r = await deleteMyAccount(user.id, { password: str(fd, 'password'), confirmEmail: str(fd, 'confirmEmail') });
  if (r.ok) await signOut({ redirectTo: '/?notice=account-deleted' });
  return { ok: r.ok, message: r.message, fields: r.ok ? undefined : r.fields, at: Date.now() };
}

export async function logoutAction(): Promise<void> {
  await signOut({ redirectTo: '/' });
}
