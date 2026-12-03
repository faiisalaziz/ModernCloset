// The one place that says which order status changes are allowed. Anything not listed is rejected.

export const ORDER_STATUSES = ['PENDING', 'PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'FAILED', 'REFUNDED', 'RETURN_REQUESTED', 'RETURNED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  // Waiting for payment: paid, or given up (cancelled by the shopper, payment window expired, payment failed).
  PENDING: ['PAID', 'CANCELLED', 'FAILED'],
  PAID: ['PROCESSING', 'CANCELLED', 'REFUNDED'],
  PROCESSING: ['SHIPPED', 'CANCELLED', 'REFUNDED'],
  SHIPPED: ['DELIVERED', 'RETURN_REQUESTED'],
  DELIVERED: ['RETURN_REQUESTED'],
  RETURN_REQUESTED: ['RETURNED', 'DELIVERED'],
  RETURNED: ['REFUNDED'],
  // A failed payment can still be retried and paid.
  FAILED: ['PAID', 'CANCELLED'],
  // PAID only for a late payment: captured after the reservation expired, with the stock still
  // available (see src/server/payments/mark-paid.ts). Otherwise the payment is refunded.
  CANCELLED: ['PAID', 'REFUNDED'],
  REFUNDED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export class InvalidTransitionError extends Error {
  constructor(
    public from: OrderStatus,
    public to: OrderStatus,
  ) {
    super(`An order can’t go from ${from} to ${to}.`);
    this.name = 'InvalidTransitionError';
  }
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

/** Wording for shoppers. */
export const STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: 'Awaiting payment',
  PAID: 'Paid',
  PROCESSING: 'Being packed',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  FAILED: 'Payment failed',
  REFUNDED: 'Refunded',
  RETURN_REQUESTED: 'Return requested',
  RETURNED: 'Returned',
};

// ───────── Staff actions ─────────
// The status changes staff may make by hand, and the permission each needs. Every one must also be in
// ALLOWED_TRANSITIONS (a unit test checks). PAID and REFUNDED are never set by hand: only a verified
// payment makes an order PAID, and only processed refunds make it REFUNDED.

export type StaffPermission = 'orders.manage' | 'returns.manage';

export type StaffTransition = {
  from: OrderStatus;
  to: OrderStatus;
  permission: StaffPermission;
  label: string;
  /** SHIPPED needs a courier and a tracking (AWB) number. */
  needsTracking?: boolean;
};

export const STAFF_TRANSITIONS: readonly StaffTransition[] = [
  { from: 'PAID', to: 'PROCESSING', permission: 'orders.manage', label: 'Start packing' },
  { from: 'PROCESSING', to: 'SHIPPED', permission: 'orders.manage', label: 'Mark shipped', needsTracking: true },
  { from: 'SHIPPED', to: 'DELIVERED', permission: 'orders.manage', label: 'Mark delivered' },
  // Cancelling releases (unpaid) or restocks (paid) the items; a paid order then needs a refund.
  { from: 'PENDING', to: 'CANCELLED', permission: 'orders.manage', label: 'Cancel order' },
  { from: 'PAID', to: 'CANCELLED', permission: 'orders.manage', label: 'Cancel order' },
  { from: 'PROCESSING', to: 'CANCELLED', permission: 'orders.manage', label: 'Cancel order' },
  { from: 'SHIPPED', to: 'RETURN_REQUESTED', permission: 'returns.manage', label: 'Return requested' },
  { from: 'DELIVERED', to: 'RETURN_REQUESTED', permission: 'returns.manage', label: 'Return requested' },
  { from: 'RETURN_REQUESTED', to: 'RETURNED', permission: 'returns.manage', label: 'Return received' },
  { from: 'RETURN_REQUESTED', to: 'DELIVERED', permission: 'returns.manage', label: 'Reject return' },
];

export function staffTransition(from: OrderStatus, to: OrderStatus): StaffTransition | undefined {
  return STAFF_TRANSITIONS.find((t) => t.from === from && t.to === to);
}

export function staffTransitionsFrom(from: OrderStatus): StaffTransition[] {
  return STAFF_TRANSITIONS.filter((t) => t.from === from);
}

/** Courier and AWB rules (the AWB goes into tracking links, so only safe characters). */
export const COURIER_PATTERN = /^[\p{L}\p{N} .&'()-]{2,60}$/u;
export const TRACKING_PATTERN = /^[A-Za-z0-9-]{4,40}$/;
