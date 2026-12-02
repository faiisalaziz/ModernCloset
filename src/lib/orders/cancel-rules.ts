import type { OrderStatus } from './status';

// When a customer may cancel their own order: before payment, or after payment but before packing
// starts. Paid cancellations become a refund request for an admin to approve.

export function customerCanCancel(status: OrderStatus): boolean {
  return status === 'PENDING' || status === 'PAID';
}

export function cancelNeedsRefund(status: OrderStatus): boolean {
  return status === 'PAID';
}
