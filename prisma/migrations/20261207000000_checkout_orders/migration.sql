-- Checkout: tax breakdown, idempotency, bag reuse and guest links on orders.

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "cartFingerprint" TEXT,
ADD COLUMN     "cgstTotal" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "guestAccessHash" TEXT,
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "igstTotal" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "placeOfSupply" TEXT,
ADD COLUMN     "pricesIncludeGst" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sgstTotal" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sourceCartId" TEXT,
ADD COLUMN     "taxableTotal" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "cgstAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "igstAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mrp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sgstAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "taxableValue" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "Order_idempotencyKey_key" ON "Order"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Order_guestAccessHash_key" ON "Order"("guestAccessHash");

-- CreateIndex
CREATE INDEX "Order_sourceCartId_status_idx" ON "Order"("sourceCartId", "status");


-- Money is never negative, and the tax parts always add up.
-- NOT VALID: checked for every new or changed row; older test rows from before this migration are left alone.
ALTER TABLE "Order" ADD CONSTRAINT "Order_tax_parts_nonnegative"
  CHECK ("taxableTotal" >= 0 AND "cgstTotal" >= 0 AND "sgstTotal" >= 0 AND "igstTotal" >= 0) NOT VALID;
ALTER TABLE "Order" ADD CONSTRAINT "Order_tax_parts_sum"
  CHECK ("cgstTotal" + "sgstTotal" + "igstTotal" = "taxTotal") NOT VALID;
ALTER TABLE "Order" ADD CONSTRAINT "Order_cgst_or_igst"
  CHECK ("igstTotal" = 0 OR ("cgstTotal" = 0 AND "sgstTotal" = 0)) NOT VALID;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_tax_parts_nonnegative"
  CHECK ("taxableValue" >= 0 AND "cgstAmount" >= 0 AND "sgstAmount" >= 0 AND "igstAmount" >= 0 AND "mrp" >= 0) NOT VALID;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_tax_parts_sum"
  CHECK ("cgstAmount" + "sgstAmount" + "igstAmount" = "gstAmount") NOT VALID;
