// Facts the policy pages and FAQ quote, read from Settings so the wording never drifts from how the
// store actually behaves (return window, shipping fee, delivery days, business details).
import { formatINR } from '@/lib/money';
import { getSettings } from '@/server/settings';

export type PolicyFacts = Awaited<ReturnType<typeof policyFacts>>;

export async function policyFacts() {
  const s = await getSettings();
  const free = s['shipping.freeAbovePaise'];
  return {
    businessName: s['business.name'],
    address: s['business.address'],
    gstin: s['business.gstin'],
    state: s['business.state'],
    email: s['contact.email'],
    phone: s['contact.phone'],
    hours: s['contact.hours'],
    grievanceName: s['legal.grievanceName'],
    grievanceEmail: s['legal.grievanceEmail'],
    flatFee: formatINR(s['shipping.flatFeePaise']),
    freeShippingFrom: free === null ? null : formatINR(free),
    daysMin: s['shipping.deliveryDaysMin'],
    daysMax: s['shipping.deliveryDaysMax'],
    returnDays: s['returns.windowDays'],
    refundShipping: s['returns.refundShipping'],
    expiryMinutes: s['orders.expiryMinutes'],
    maxQty: s['cart.maxQtyPerItem'],
  };
}
