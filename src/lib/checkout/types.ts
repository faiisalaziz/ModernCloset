import type { CartView } from '@/lib/cart/types';

export type QuoteLine = {
  variantId: string;
  productName: string;
  size: string;
  color: string;
  image: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  gstRate: number;
};

/** Totals for the checkout page, worked out on the server. */
export type CheckoutQuote = {
  lines: QuoteLine[];
  subtotal: number;
  discount: number;
  shipping: number;
  taxableTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  taxTotal: number;
  grandTotal: number;
  pricesIncludeGst: boolean;
  intraState: boolean;
  placeOfSupply: string;
  delivery: { city: string; state: string; from: string; to: string };
  /** Sent back when placing the order; a mismatch means "the total changed, please confirm". */
  fingerprint: string;
};

export type CheckoutErrorCode =
  | 'INVALID' // form errors
  | 'EMPTY' // nothing in the bag
  | 'CART_PROBLEM' // flagged lines (sold out, unavailable, price changed) must be sorted in the bag
  | 'PRICE_CHANGED' // totals differ from what was shown: confirm the new quote
  | 'OUT_OF_STOCK' // stock ran out while checking out
  | 'UNSERVICEABLE'
  | 'STATE_MISMATCH'
  | 'VERIFY_EMAIL'
  | 'BLOCKED'
  | 'SETUP' // store tax settings incomplete
  | 'RATE_LIMITED'
  | 'CONFLICT';

export type CheckoutError = {
  ok: false;
  code: CheckoutErrorCode;
  error: string;
  fields?: Record<string, string>;
  quote?: CheckoutQuote;
  cart?: CartView;
};

export type QuoteResponse = { ok: true; quote: CheckoutQuote } | CheckoutError;
export type CreateOrderResponse = { ok: true; orderNumber: string; url: string; reused: boolean } | CheckoutError;
