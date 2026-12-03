-- AlterTable
ALTER TABLE "Cart" ADD COLUMN     "couponId" TEXT;

-- AlterTable
ALTER TABLE "Coupon" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "excludeDiscounted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "firstOrderOnly" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "couponId" TEXT;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "discountAmount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "CouponCategory" (
    "couponId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,

    CONSTRAINT "CouponCategory_pkey" PRIMARY KEY ("couponId","categoryId")
);

-- CreateTable
CREATE TABLE "CouponProduct" (
    "couponId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,

    CONSTRAINT "CouponProduct_pkey" PRIMARY KEY ("couponId","productId")
);

-- CreateIndex
CREATE INDEX "CouponCategory_categoryId_idx" ON "CouponCategory"("categoryId");

-- CreateIndex
CREATE INDEX "CouponProduct_productId_idx" ON "CouponProduct"("productId");

-- CreateIndex
CREATE INDEX "Order_couponId_status_idx" ON "Order"("couponId", "status");

-- AddForeignKey
ALTER TABLE "Cart" ADD CONSTRAINT "Cart_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponCategory" ADD CONSTRAINT "CouponCategory_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponCategory" ADD CONSTRAINT "CouponCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponProduct" ADD CONSTRAINT "CouponProduct_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CouponProduct" ADD CONSTRAINT "CouponProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ───────── Hand-written ─────────
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_code_format" CHECK ("code" = upper("code") AND "code" ~ '^[A-Z0-9][A-Z0-9_-]{2,19}$');
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_limits_positive"
  CHECK ("minOrderTotal" >= 0 AND ("maxDiscount" IS NULL OR "maxDiscount" > 0)
     AND ("usageLimit" IS NULL OR "usageLimit" > 0) AND ("perUserLimit" IS NULL OR "perUserLimit" > 0));
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_dates_order" CHECK ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt");
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_discount_range" CHECK ("discountAmount" >= 0 AND "discountAmount" <= "lineTotal");
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_amount_nonnegative" CHECK ("discountAmount" >= 0);

-- The line discounts of an order always add up to its discountTotal. Checked at COMMIT (deferred),
-- so an order and its lines can be written in any order inside one transaction.
CREATE OR REPLACE FUNCTION order_discount_matches() RETURNS trigger AS $$
DECLARE
  oid TEXT := CASE WHEN TG_TABLE_NAME = 'Order' THEN NEW."id" ELSE NEW."orderId" END;
  total INTEGER;
  lines INTEGER;
BEGIN
  SELECT "discountTotal" INTO total FROM "Order" WHERE "id" = oid;
  SELECT COALESCE(SUM("discountAmount"), 0) INTO lines FROM "OrderItem" WHERE "orderId" = oid;
  IF total IS NOT NULL AND total <> lines THEN
    RAISE EXCEPTION 'Order % discountTotal % does not equal the sum of its line discounts %', oid, total, lines
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "Order_discount_matches_lines"
  AFTER INSERT OR UPDATE OF "discountTotal" ON "Order"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION order_discount_matches();
CREATE CONSTRAINT TRIGGER "OrderItem_discount_matches_order"
  AFTER INSERT OR UPDATE OF "discountAmount" ON "OrderItem"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION order_discount_matches();
