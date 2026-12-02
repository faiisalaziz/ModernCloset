-- Background jobs: a run log for Admin > Jobs, and a review kind for reconciliation mismatches.

-- CreateEnum
CREATE TYPE "JobTrigger" AS ENUM ('CRON', 'MANUAL', 'SCRIPT');

-- AlterEnum
ALTER TYPE "PaymentIssueKind" ADD VALUE 'RECONCILE_MISMATCH';

-- CreateTable
CREATE TABLE "JobRun" (
    "id" TEXT NOT NULL,
    "job" TEXT NOT NULL,
    "trigger" "JobTrigger" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "ok" BOOLEAN,
    "counts" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobRun_job_startedAt_idx" ON "JobRun"("job", "startedAt");

