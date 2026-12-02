-- Cart: remember the price the shopper last saw (to flag price changes) and the quantity the
-- server lowered when stock fell. Totals never use priceSeen; they always read ProductVariant.price.

-- AlterTable (nullable first so existing rows can be filled in)
ALTER TABLE "CartItem" ADD COLUMN "adjustedFrom" INTEGER,
ADD COLUMN "priceSeen" INTEGER;

-- Existing cart lines: treat today's price as the one they saw.
UPDATE "CartItem" ci SET "priceSeen" = v."price" FROM "ProductVariant" v WHERE v."id" = ci."variantId";

ALTER TABLE "CartItem" ALTER COLUMN "priceSeen" SET NOT NULL;

ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_priceSeen_nonnegative" CHECK ("priceSeen" >= 0);
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_adjustedFrom_positive" CHECK ("adjustedFrom" IS NULL OR "adjustedFrom" > 0);
