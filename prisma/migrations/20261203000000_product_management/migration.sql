-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "defaultMrp" INTEGER,
ADD COLUMN     "defaultPrice" INTEGER,
ADD COLUMN     "sizeGuideId" TEXT,
ADD COLUMN     "sizeGuideNote" TEXT,
ADD COLUMN     "skuNumber" INTEGER;

-- AlterTable
ALTER TABLE "ProductImage" ADD COLUMN     "bytes" INTEGER,
ADD COLUMN     "format" TEXT,
ADD COLUMN     "height" INTEGER,
ADD COLUMN     "width" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "Product_skuNumber_key" ON "Product"("skuNumber");

-- CreateIndex
CREATE INDEX "Product_sizeGuideId_idx" ON "Product"("sizeGuideId");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_sizeGuideId_fkey" FOREIGN KEY ("sizeGuideId") REFERENCES "SizeGuide"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written checks
ALTER TABLE "Product"
  ADD CONSTRAINT "Product_default_prices_valid"
    CHECK (("defaultMrp" IS NULL OR "defaultMrp" > 0)
       AND ("defaultPrice" IS NULL OR "defaultPrice" > 0)
       AND ("defaultMrp" IS NULL OR "defaultPrice" IS NULL OR "defaultPrice" <= "defaultMrp"));

ALTER TABLE "ProductImage"
  ADD CONSTRAINT "ProductImage_position_nonnegative" CHECK ("position" >= 0);
