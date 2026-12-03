// Everything printed on a GST invoice, read from the order's snapshots only (never live prices,
// the live address or today's settings, except as a fallback for invoices issued before the seller
// snapshot existed). Pure `buildInvoice` is unit-tested; `loadInvoice` reads the database.

import { findState } from '@/lib/india';
import { db } from '@/lib/db';
import { getSettings } from '@/server/settings';
import { amountInWords } from './words';

export type InvoiceParty = { name: string; lines: string[]; gstin?: string; state?: string; stateCode?: string; phone?: string; email?: string };

export type InvoiceLine = {
  description: string;
  hsn: string;
  quantity: number;
  unitPrice: number; // paise, list price per piece
  /** Coupon discount on this line (paise); taxable value and GST are on the discounted amount. */
  discount: number;
  taxableValue: number;
  rate: number; // basis points
  cgst: number;
  sgst: number;
  igst: number;
  total: number; // taxable + GST
};

export type InvoiceDoc = {
  invoiceNumber: string;
  /** Coupon code and total discount, when the order had one. */
  coupon: { code: string; discount: number } | null;
  issuedAt: Date;
  orderNumber: string;
  placedAt: Date;
  seller: InvoiceParty;
  billTo: InvoiceParty;
  shipTo: InvoiceParty;
  placeOfSupply: string;
  intraState: boolean;
  pricesIncludeGst: boolean;
  lines: InvoiceLine[];
  totals: { taxable: number; cgst: number; sgst: number; igst: number; tax: number; grand: number };
  amountInWords: string;
};

type Snapshot = { fullName?: string; phone?: string; line1?: string; line2?: string | null; landmark?: string | null; city?: string; state?: string; pincode?: string };
const asSnapshot = (v: unknown): Snapshot => (v && typeof v === 'object' ? (v as Snapshot) : {});

export type InvoiceSource = {
  invoice: { invoiceNumber: string; issuedAt: Date; seller: unknown };
  order: {
    orderNumber: string;
    placedAt: Date;
    email: string;
    phone: string;
    shippingAddress: unknown;
    billingAddress: unknown;
    placeOfSupply: string | null;
    pricesIncludeGst: boolean;
    shippingTotal: number;
    discountTotal: number;
    couponCode: string | null;
    taxableTotal: number;
    cgstTotal: number;
    sgstTotal: number;
    igstTotal: number;
    taxTotal: number;
    grandTotal: number;
  };
  items: { productName: string; colorName: string; size: string; sku: string; hsnCode: string | null; unitPrice: number; quantity: number; lineTotal: number; discountAmount: number; gstRate: number; gstAmount: number; taxableValue: number; cgstAmount: number; sgstAmount: number; igstAmount: number }[];
  /** Seller details from today's settings, used only when the invoice has no snapshot. */
  fallbackSeller: { name: string; gstin: string; address: string; state: string };
};

function party(a: Snapshot, extra: { email?: string; phone?: string } = {}): InvoiceParty {
  const st = a.state ? findState(a.state) : null;
  return {
    name: a.fullName ?? '',
    lines: [a.line1, a.line2, a.landmark, [a.city, a.pincode].filter(Boolean).join(' - ')].filter((x): x is string => !!x && !!x.trim()),
    state: st?.name ?? a.state,
    stateCode: st?.code,
    phone: a.phone ?? extra.phone,
    email: extra.email,
  };
}

export function buildInvoice(src: InvoiceSource): InvoiceDoc {
  const { order, items } = src;
  const s = (src.invoice.seller && typeof src.invoice.seller === 'object' ? src.invoice.seller : src.fallbackSeller) as InvoiceSource['fallbackSeller'];
  const sellerState = findState(s.state ?? '');
  const seller: InvoiceParty = {
    name: s.name,
    lines: (s.address ?? '').split(/\r?\n|,\s*(?=\S)/).map((x) => x.trim()).filter(Boolean),
    gstin: s.gstin || undefined,
    state: sellerState?.name ?? s.state,
    stateCode: sellerState?.code,
  };
  const ship = asSnapshot(order.shippingAddress);
  const bill = asSnapshot(order.billingAddress);
  // The order's own tax split decides (it was computed at checkout); for a zero-tax order, compare states.
  const intraState = order.igstTotal > 0 ? false : order.cgstTotal > 0 || (!!sellerState && findState(ship.state ?? '')?.code === sellerState.code);

  const lines: InvoiceLine[] = items.map((i) => ({
    description: `${i.productName} (${i.colorName}, ${i.size})`,
    hsn: i.hsnCode ?? '',
    quantity: i.quantity,
    unitPrice: i.unitPrice,
    discount: i.discountAmount,
    taxableValue: i.taxableValue,
    rate: i.gstRate,
    cgst: i.cgstAmount,
    sgst: i.sgstAmount,
    igst: i.igstAmount,
    total: i.taxableValue + i.gstAmount,
  }));

  // Shipping: whatever GST the order has beyond its items belongs to shipping (0 unless the
  // "GST on shipping" setting was on when the order was placed).
  if (order.shippingTotal > 0) {
    const sum = (f: (i: InvoiceSource['items'][number]) => number) => items.reduce((t, i) => t + f(i), 0);
    const cgst = order.cgstTotal - sum((i) => i.cgstAmount);
    const sgst = order.sgstTotal - sum((i) => i.sgstAmount);
    const igst = order.igstTotal - sum((i) => i.igstAmount);
    const gst = cgst + sgst + igst;
    const taxable = order.pricesIncludeGst ? order.shippingTotal - gst : order.shippingTotal;
    const rate = gst > 0 && taxable > 0 ? Math.round((gst / taxable) * 100) * 100 : 0; // whole %, in bps
    lines.push({ description: 'Shipping and handling', hsn: '', quantity: 1, unitPrice: order.shippingTotal, discount: 0, taxableValue: taxable, rate, cgst, sgst, igst, total: taxable + gst });
  }

  const totals = {
    taxable: lines.reduce((t, l) => t + l.taxableValue, 0),
    cgst: order.cgstTotal,
    sgst: order.sgstTotal,
    igst: order.igstTotal,
    tax: order.taxTotal,
    grand: order.grandTotal,
  };

  const pos = findState(order.placeOfSupply ?? ship.state ?? '');
  return {
    invoiceNumber: src.invoice.invoiceNumber,
    coupon: order.discountTotal > 0 ? { code: order.couponCode ?? 'Discount', discount: order.discountTotal } : null,
    issuedAt: src.invoice.issuedAt,
    orderNumber: order.orderNumber,
    placedAt: order.placedAt,
    seller,
    billTo: party(bill.fullName ? bill : ship, { email: order.email, phone: order.phone }),
    shipTo: party(ship),
    placeOfSupply: pos ? `${pos.name} (${pos.code})` : (order.placeOfSupply ?? ''),
    intraState,
    pricesIncludeGst: order.pricesIncludeGst,
    lines,
    totals,
    amountInWords: amountInWords(order.grandTotal),
  };
}

/** The invoice for an order, or null when it has none yet (unpaid orders have no invoice). */
export async function loadInvoice(orderId: string): Promise<InvoiceDoc | null> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { invoice: true, items: { orderBy: { createdAt: 'asc' } } },
  });
  if (!order?.invoice) return null;
  const settings = await getSettings();
  return buildInvoice({
    invoice: order.invoice,
    order,
    items: order.items,
    fallbackSeller: { name: settings['business.name'], gstin: settings['business.gstin'], address: settings['business.address'], state: settings['business.state'] },
  });
}
