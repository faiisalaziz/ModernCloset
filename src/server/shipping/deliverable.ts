import { db } from '@/lib/db';
import { findState } from '@/lib/india';
import { sameState } from '@/server/checkout/pricing';

// The one delivery check used by checkout and the address book: the pincode must be one we deliver
// to (active in ServiceablePincode) and, when a state is given, the pincode must be in that state.

export type Deliverable = { ok: true; city: string; state: string; shippingCharge: number | null } | { ok: false; code: 'UNSERVICEABLE' | 'STATE_MISMATCH'; message: string; field: 'pincode' | 'state'; fieldMessage: string };

export async function checkDeliverable(pincode: string, state?: string): Promise<Deliverable> {
  const row = await db.serviceablePincode.findUnique({ where: { pincode }, select: { city: true, state: true, isActive: true, shippingCharge: true } });
  if (!row || !row.isActive) {
    return { ok: false, code: 'UNSERVICEABLE', message: `Sorry, we don’t deliver to ${pincode} yet. Please use another address.`, field: 'pincode', fieldMessage: 'We don’t deliver here yet.' };
  }
  if (state && !sameState(state, row.state)) {
    return { ok: false, code: 'STATE_MISMATCH', message: `Pincode ${pincode} is in ${row.state}. Please check the state.`, field: 'state', fieldMessage: `Pincode ${pincode} is in ${row.state}.` };
  }
  return { ok: true, city: row.city, state: findState(row.state)?.name ?? row.state, shippingCharge: row.shippingCharge };
}
