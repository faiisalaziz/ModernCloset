-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockMovementReason" ADD VALUE 'DAMAGED';
ALTER TYPE "StockMovementReason" ADD VALUE 'CORRECTION';
ALTER TYPE "StockMovementReason" ADD VALUE 'TRANSFER';

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "costPrice" INTEGER;

-- AlterTable
ALTER TABLE "Refund" ADD COLUMN     "processedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "note" TEXT;

-- CreateIndex
CREATE INDEX "Order_paidAt_idx" ON "Order"("paidAt");

-- CreateIndex
CREATE INDEX "Payment_failedAt_idx" ON "Payment"("failedAt");

-- CreateIndex
CREATE INDEX "Refund_processedAt_idx" ON "Refund"("processedAt");


-- ───────── Hand-written ─────────
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_costPrice_nonnegative" CHECK ("costPrice" IS NULL OR "costPrice" >= 0);
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_note_length" CHECK ("note" IS NULL OR char_length("note") <= 300);
-- Refunds processed before this column existed: their last update is when they were processed.
UPDATE "Refund" SET "processedAt" = "updatedAt" WHERE "status" = 'PROCESSED' AND "processedAt" IS NULL;
