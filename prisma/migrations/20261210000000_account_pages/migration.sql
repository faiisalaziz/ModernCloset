-- Account pages: why orders were cancelled, refund requests for cancelled paid orders, account deletion.

-- CreateEnum
CREATE TYPE "CancelReason" AS ENUM ('EXPIRED', 'CUSTOMER', 'REPLACED', 'ADMIN');

-- CreateEnum
CREATE TYPE "RefundRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "cancelReason" "CancelReason";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "RefundRequest" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT,
    "status" "RefundRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RefundRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RefundRequest_orderId_idx" ON "RefundRequest"("orderId");

-- CreateIndex
CREATE INDEX "RefundRequest_status_createdAt_idx" ON "RefundRequest"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "RefundRequest" ADD CONSTRAINT "RefundRequest_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundRequest" ADD CONSTRAINT "RefundRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefundRequest" ADD CONSTRAINT "RefundRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Existing cancelled orders: replaced by a newer checkout if the history says so, otherwise expired.
UPDATE "Order" o SET "cancelReason" = CASE
  WHEN EXISTS (SELECT 1 FROM "OrderStatusHistory" h WHERE h."orderId" = o."id" AND h."toStatus" = 'CANCELLED' AND h."note" LIKE 'Replaced by a newer checkout%') THEN 'REPLACED'::"CancelReason"
  ELSE 'EXPIRED'::"CancelReason" END
WHERE o."status" = 'CANCELLED' AND o."cancelReason" IS NULL;

-- One open refund request per order; amounts are positive.
CREATE UNIQUE INDEX "RefundRequest_one_open_per_order" ON "RefundRequest"("orderId") WHERE "status" IN ('REQUESTED', 'APPROVED');
ALTER TABLE "RefundRequest" ADD CONSTRAINT "RefundRequest_amount_positive" CHECK ("amount" > 0);
