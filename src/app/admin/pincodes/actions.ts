'use server';

import { MAX_IMPORT_BYTES } from '@/lib/shipping/pincode-csv';
import { guardAction, isDenied } from '@/server/admin/guard';
import * as pincodes from '@/server/shipping/pincodes';

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const tooBig = (text: string) => text.length > MAX_IMPORT_BYTES * 2; // cheap guard before parsing

export type AddPincodeState = { ok?: boolean; message?: string; errors?: Record<string, string>; at?: number };

export async function addPincodeAction(_prev: AddPincodeState, formData: FormData): Promise<AddPincodeState> {
  const user = await guardAction('settings.manage');
  if (isDenied(user)) return user;
  const r = await pincodes.createPincode(
    { pincode: str(formData.get('pincode')), city: str(formData.get('city')), state: str(formData.get('state')), shippingCharge: str(formData.get('shippingCharge')), isActive: true },
    user,
  );
  if (!r.ok) return { ok: false, message: r.message ?? 'Please fix the highlighted fields.', errors: r.errors, at: Date.now() };
  return { ok: true, message: `Added ${str(formData.get('pincode'))}.`, at: Date.now() };
}

export async function updatePincodeAction(id: string, change: { isActive?: boolean; shippingCharge?: string }) {
  const user = await guardAction('settings.manage');
  if (isDenied(user)) return user;
  const input: Record<string, unknown> = {};
  if (typeof change?.isActive === 'boolean') input.isActive = change.isActive;
  if (typeof change?.shippingCharge === 'string') input.shippingCharge = change.shippingCharge;
  return pincodes.updatePincode(str(id), input, user);
}

export async function previewImportAction(text: string) {
  const user = await guardAction('settings.manage');
  if (isDenied(user)) return user;
  if (tooBig(str(text))) return { ok: false as const, message: 'The file is larger than 1 MB.' };
  const preview = await pincodes.previewPincodeImport(str(text));
  return {
    ok: true as const,
    creates: preview.creates,
    updates: preview.updates,
    errors: preview.errors.slice(0, 500),
    errorCount: preview.errors.length,
    sample: preview.rows.slice(0, 20),
    total: preview.rows.length,
  };
}

export async function importPincodesAction(text: string) {
  const user = await guardAction('settings.manage');
  if (isDenied(user)) return user;
  if (tooBig(str(text))) return { ok: false as const, message: 'The file is larger than 1 MB.' };
  return pincodes.importPincodes(str(text), user);
}
