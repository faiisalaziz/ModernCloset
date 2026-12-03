-- CreateEnum
CREATE TYPE "TileTone" AS ENUM ('SAND', 'ACCENT', 'INK', 'STONE');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'HIDDEN');

-- CreateEnum
CREATE TYPE "FitFeedback" AS ENUM ('RUNS_SMALL', 'TRUE_TO_SIZE', 'RUNS_LARGE');

-- DropIndex
DROP INDEX "Review_productId_isApproved_createdAt_idx";

-- DropIndex
DROP INDEX "Review_userId_idx";

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "ratingCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ratingSum" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "showBeforeLaunch" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "fit" "FitFeedback",
ADD COLUMN     "hiddenReason" TEXT,
ADD COLUMN     "moderatedAt" TIMESTAMP(3),
ADD COLUMN     "moderatedById" TEXT,
ADD COLUMN     "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING';
-- Keep existing approvals, then drop the old flag.
UPDATE "Review" SET "status" = 'APPROVED' WHERE "isApproved" = true;
ALTER TABLE "Review" DROP COLUMN "isApproved";

-- CreateTable
CREATE TABLE "Announcement" (
    "id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "linkUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HeroBanner" (
    "id" TEXT NOT NULL,
    "eyebrow" TEXT,
    "heading1" TEXT NOT NULL,
    "heading2" TEXT,
    "lede" TEXT,
    "ctaLabel" TEXT NOT NULL,
    "ctaUrl" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HeroBanner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeaturedCollection" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "linkUrl" TEXT NOT NULL,
    "imageUrl" TEXT,
    "imagePublicId" TEXT,
    "imageAlt" TEXT,
    "usePuffer" BOOLEAN NOT NULL DEFAULT false,
    "tone" "TileTone" NOT NULL DEFAULT 'SAND',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeaturedCollection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Announcement_isActive_sortOrder_idx" ON "Announcement"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "HeroBanner_isActive_sortOrder_idx" ON "HeroBanner"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "FeaturedCollection_isActive_sortOrder_idx" ON "FeaturedCollection"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "Review_productId_status_createdAt_idx" ON "Review"("productId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Review_status_createdAt_idx" ON "Review"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Review_userId_productId_key" ON "Review"("userId", "productId");

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_moderatedById_fkey" FOREIGN KEY ("moderatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ───────── Hand-written ─────────
ALTER TABLE "Review" ADD CONSTRAINT "Review_text_lengths" CHECK (char_length(coalesce("title", '')) <= 120 AND char_length(coalesce("body", '')) <= 3000);
ALTER TABLE "Product" ADD CONSTRAINT "Product_rating_totals" CHECK ("ratingCount" >= 0 AND "ratingSum" >= "ratingCount" AND "ratingSum" <= 5 * "ratingCount");
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_shape" CHECK (char_length("text") BETWEEN 1 AND 160 AND ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt"));
ALTER TABLE "HeroBanner" ADD CONSTRAINT "HeroBanner_shape" CHECK (char_length("heading1") BETWEEN 1 AND 40 AND ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt"));
ALTER TABLE "FeaturedCollection" ADD CONSTRAINT "FeaturedCollection_shape" CHECK (char_length("title") BETWEEN 1 AND 40 AND ("startsAt" IS NULL OR "endsAt" IS NULL OR "endsAt" > "startsAt"));
-- Links on the homepage: a page on this site ("/…", not "//") or an https address. Never javascript: and the like.
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_link_safe" CHECK ("linkUrl" IS NULL OR "linkUrl" ~ '^(/[^/]|/$|https://)');
ALTER TABLE "HeroBanner" ADD CONSTRAINT "HeroBanner_link_safe" CHECK ("ctaUrl" ~ '^(/[^/]|/$|https://)');
ALTER TABLE "FeaturedCollection" ADD CONSTRAINT "FeaturedCollection_link_safe" CHECK ("linkUrl" ~ '^(/[^/]|/$|https://)');
