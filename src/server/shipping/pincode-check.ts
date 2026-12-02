import { db } from '@/lib/db';
import { deliveryWindow, pincodeSchema, type PincodeResult } from '@/lib/shipping/delivery';
import { getSettings } from '@/server/settings';

/** Can we deliver to this pincode, and roughly when? (Used by the product page's pincode box.) */
export async function checkPincode(raw: unknown, now = new Date()): Promise<PincodeResult> {
  const parsed = pincodeSchema.safeParse(typeof raw === 'string' ? raw : '');
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message };
  const pincode = parsed.data;

  const [row, settings] = await Promise.all([
    db.serviceablePincode.findUnique({ where: { pincode }, select: { city: true, state: true, isActive: true, shippingCharge: true } }),
    getSettings(),
  ]);
  if (!row || !row.isActive) return { ok: true, serviceable: false, pincode };

  const { from, to } = deliveryWindow(now, settings['shipping.deliveryDaysMin'], settings['shipping.deliveryDaysMax']);
  return {
    ok: true,
    serviceable: true,
    pincode,
    city: row.city,
    state: row.state,
    from,
    to,
    shippingFee: row.shippingCharge ?? settings['shipping.flatFeePaise'],
    freeAbove: settings['shipping.freeAbovePaise'],
  };
}
