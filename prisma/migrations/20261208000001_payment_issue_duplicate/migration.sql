-- A second payment captured for an order that is already paid (refunded automatically, kept for review).
ALTER TYPE "PaymentIssueKind" ADD VALUE 'DUPLICATE_PAYMENT';
