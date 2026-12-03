-- Order management: HSN codes, internal notes, admin refund keys, seller snapshot on invoices.

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "seller" JSONB;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "hsnCode" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "hsnCode" TEXT;

-- AlterTable
ALTER TABLE "Refund" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "idempotencyKey" TEXT;

-- CreateTable
CREATE TABLE "OrderNote" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderNote_orderId_createdAt_idx" ON "OrderNote"("orderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_idempotencyKey_key" ON "Refund"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- HSN codes are 4, 6 or 8 digits.
ALTER TABLE "Product" ADD CONSTRAINT "Product_hsn_format" CHECK ("hsnCode" IS NULL OR "hsnCode" ~ '^([0-9]{4}|[0-9]{6}|[0-9]{8})$');
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_hsn_format" CHECK ("hsnCode" IS NULL OR "hsnCode" ~ '^([0-9]{4}|[0-9]{6}|[0-9]{8})$');
ALTER TABLE "OrderNote" ADD CONSTRAINT "OrderNote_body_length" CHECK (char_length("body") BETWEEN 1 AND 2000);
