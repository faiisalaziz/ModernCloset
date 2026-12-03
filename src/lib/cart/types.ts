// What the cart API returns. Every price and total here is worked out on the server from the
// database; the browser only displays it.

export type CartLineStatus = 'ok' | 'unavailable' | 'soldOut';

export type CartLine = {
  id: string;
  variantId: string;
  productName: string;
  slug: string;
  size: string;
  color: string;
  image: { url: string; alt: string } | null;
  /** Current price per unit (paise). */
  unitPrice: number;
  mrp: number;
  quantity: number;
  /** unitPrice × quantity, or 0 when the line can't be bought. */
  lineTotal: number;
  /** Highest quantity allowed right now (stock and the per-item limit), 0 when unavailable. */
  maxQuantity: number;
  /** Only N left (N ≤ 5), so the stepper can explain its limit; null when plenty. */
  lowStock: number | null;
  status: CartLineStatus;
  /** The price went up or down since the shopper last saw it. */
  priceChange: { from: number; to: number } | null;
  /** The server lowered the quantity because stock fell. */
  adjustedFrom: number | null;
  /** Plain-language problem for this line, if any. */
  message: string | null;
};

export type CartView = {
  lines: CartLine[];
  /** Units in the cart (all lines), for the header badge. */
  itemCount: number;
  subtotal: number;
  /** Coupon discount (paise), already checked on the server. */
  discount: number;
  /** The applied coupon; `note` explains anything still to be confirmed at checkout. */
  coupon: { code: string; discount: number; note: string | null } | null;
  /** A coupon was removed because it no longer applies (expired, minimum not met…). Shown once. */
  couponNotice: string | null;
  shipping: number;
  flatShippingFee: number;
  /** Order value for free shipping; null when shipping is never free. */
  freeShippingFrom: number | null;
  /** How much more to add for free shipping (0 when already free or never free). */
  amountToFreeShipping: number;
  pricesIncludeGst: boolean;
  total: number;
  maxQtyPerItem: number;
  /** False while any line has a problem (or the cart is empty). */
  canCheckout: boolean;
  /** Summary for the banner, e.g. "1 item is no longer available." */
  problems: string[];
  /** True when the problems can be cleared with "Got it" (price changes, lowered quantities). */
  needsAcknowledgement: boolean;
};

export const EMPTY_CART: CartView = {
  lines: [],
  itemCount: 0,
  subtotal: 0,
  discount: 0,
  coupon: null,
  couponNotice: null,
  shipping: 0,
  flatShippingFee: 0,
  freeShippingFrom: null,
  amountToFreeShipping: 0,
  pricesIncludeGst: true,
  total: 0,
  maxQtyPerItem: 5,
  canCheckout: false,
  problems: [],
  needsAcknowledgement: false,
};

export type CartResponse = { ok: true; cart: CartView } | { ok: false; error: string; cart?: CartView };
