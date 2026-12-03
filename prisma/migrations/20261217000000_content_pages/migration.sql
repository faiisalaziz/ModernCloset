-- CreateEnum
CREATE TYPE "ContactStatus" AS ENUM ('NEW', 'HANDLED');

-- CreateTable
CREATE TABLE "Store" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "line1" TEXT NOT NULL,
    "line2" TEXT,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "pincode" TEXT NOT NULL,
    "phone" TEXT,
    "hours" TEXT,
    "mapUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Store_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactMessage" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "topic" TEXT NOT NULL,
    "orderNumber" TEXT,
    "message" TEXT NOT NULL,
    "userId" TEXT,
    "ipHash" TEXT,
    "status" "ContactStatus" NOT NULL DEFAULT 'NEW',
    "handledById" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContactMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NewsletterSignup" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "consentText" TEXT NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "ipHash" TEXT,
    "unsubscribedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NewsletterSignup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Store_isActive_sortOrder_idx" ON "Store"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "ContactMessage_status_createdAt_idx" ON "ContactMessage"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ContactMessage_userId_idx" ON "ContactMessage"("userId");

-- CreateIndex
CREATE INDEX "ContactMessage_handledById_idx" ON "ContactMessage"("handledById");

-- CreateIndex
CREATE UNIQUE INDEX "NewsletterSignup_email_key" ON "NewsletterSignup"("email");

-- CreateIndex
CREATE INDEX "NewsletterSignup_createdAt_idx" ON "NewsletterSignup"("createdAt");

-- AddForeignKey
ALTER TABLE "ContactMessage" ADD CONSTRAINT "ContactMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactMessage" ADD CONSTRAINT "ContactMessage_handledById_fkey" FOREIGN KEY ("handledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ───────────── Hand-written CHECKs ─────────────
ALTER TABLE "Store" ADD CONSTRAINT "Store_shape" CHECK (
  length("name") BETWEEN 1 AND 80
  AND length("line1") BETWEEN 1 AND 160
  AND ("line2" IS NULL OR length("line2") <= 160)
  AND length("city") BETWEEN 1 AND 60
  AND length("state") BETWEEN 1 AND 60
  AND "pincode" ~ '^[1-9][0-9]{5}$'
  AND ("phone" IS NULL OR length("phone") <= 20)
  AND ("hours" IS NULL OR length("hours") <= 300)
  AND ("mapUrl" IS NULL OR ("mapUrl" ~ '^https://' AND length("mapUrl") <= 500))
);

ALTER TABLE "ContactMessage" ADD CONSTRAINT "ContactMessage_shape" CHECK (
  length("name") BETWEEN 1 AND 80
  AND length("email") BETWEEN 3 AND 254
  AND ("phone" IS NULL OR length("phone") <= 20)
  AND length("topic") BETWEEN 1 AND 40
  AND ("orderNumber" IS NULL OR length("orderNumber") <= 30)
  AND length("message") BETWEEN 1 AND 3000
);
ALTER TABLE "ContactMessage" ADD CONSTRAINT "ContactMessage_handled" CHECK (
  ("status" = 'HANDLED') = ("handledAt" IS NOT NULL)
);

ALTER TABLE "NewsletterSignup" ADD CONSTRAINT "NewsletterSignup_email_lower" CHECK (
  "email" = lower("email") AND length("email") BETWEEN 3 AND 254
);
