-- Razorpay: payment failure details, and a review queue for payments that need a person.

-- CreateEnum
CREATE TYPE "PaymentIssueKind" AS ENUM ('AMOUNT_MISMATCH', 'UNKNOWN_ORDER', 'LATE_PAYMENT_REFUNDED', 'REFUND_FAILED', 'CAPTURE_FAILED');

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "capturedAt" TIMESTAMP(3),
ADD COLUMN     "errorCode" TEXT,
ADD COLUMN     "errorDescription" TEXT,
ADD COLUMN     "errorSource" TEXT,
ADD COLUMN     "failedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PaymentIssue" (
    "id" TEXT NOT NULL,
    "kind" "PaymentIssueKind" NOT NULL,
    "orderId" TEXT,
    "paymentId" TEXT,
    "razorpayOrderId" TEXT,
    "razorpayPaymentId" TEXT,
    "expectedAmount" INTEGER,
    "receivedAmount" INTEGER,
    "message" TEXT NOT NULL,
    "details" JSONB,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentIssue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentIssue_resolvedAt_createdAt_idx" ON "PaymentIssue"("resolvedAt", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentIssue_orderId_idx" ON "PaymentIssue"("orderId");

-- CreateIndex
CREATE INDEX "PaymentIssue_paymentId_idx" ON "PaymentIssue"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIssue_kind_razorpayPaymentId_key" ON "PaymentIssue"("kind", "razorpayPaymentId");

-- AddForeignKey
ALTER TABLE "PaymentIssue" ADD CONSTRAINT "PaymentIssue_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentIssue" ADD CONSTRAINT "PaymentIssue_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Amounts in the review queue are never negative.
ALTER TABLE "PaymentIssue" ADD CONSTRAINT "PaymentIssue_amounts_nonnegative"
  CHECK (("expectedAmount" IS NULL OR "expectedAmount" >= 0) AND ("receivedAmount" IS NULL OR "receivedAmount" >= 0));
