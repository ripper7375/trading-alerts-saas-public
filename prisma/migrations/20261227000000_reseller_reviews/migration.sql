-- Reseller ratings and customer reviews (Stage 2): a customer who claimed or redeemed a reseller's
-- code, or who tried a genuine code of theirs that could not be used, can rate that reseller.
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does (additive only): the tables "ResellerReview" and "ResellerCodeAttempt", three rating
-- columns on "ResellerProfile" (default 0, so every existing row is valid), indexes and named CHECK
-- constraints. No existing column or row changes.
--
-- money-service and operation-service need no change: neither reads or writes the new tables or
-- columns. No grant is added: money_svc can already read "ResellerProfile" as a whole, so it can
-- see the three new columns; it gets nothing on the two new tables.
--
-- Rollout order: apply this migration BEFORE deploying the monolith. Everything a customer can see
-- stays off until the SystemConfig key "reseller_reviews_enabled" is true.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the tables are absent:
--   SELECT to_regclass('public."ResellerReview"'), to_regclass('public."ResellerCodeAttempt"');
--   -- expect NULL, NULL
--
-- Rollback (loses reviews and recorded attempts; deploy the previous monolith first):
--   DROP TABLE "ResellerReview";
--   DROP TABLE "ResellerCodeAttempt";
--   ALTER TABLE "ResellerProfile" DROP CONSTRAINT "ResellerProfile_rating_chk",
--     DROP COLUMN "ratingCount", DROP COLUMN "ratingSum", DROP COLUMN "ratingRank";

-- AlterTable
ALTER TABLE "ResellerProfile" ADD COLUMN     "ratingCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ratingSum" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ratingRank" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ResellerReview" (
    "id" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "codeId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "body" TEXT,
    "authorDisplay" TEXT,
    "authorCountry" TEXT,
    "status" TEXT NOT NULL,
    "basis" TEXT NOT NULL DEFAULT 'BUYER',
    "replyBody" TEXT,
    "repliedAt" TIMESTAMP(3),
    "hiddenBy" TEXT,
    "hiddenAt" TIMESTAMP(3),
    "hiddenReason" TEXT,
    "hiddenNote" TEXT,
    "reportedAt" TIMESTAMP(3),
    "reportReason" TEXT,
    "reportNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResellerCodeAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeId" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "country" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResellerCodeAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResellerReview_resellerId_authorUserId_key" ON "ResellerReview"("resellerId", "authorUserId");

-- CreateIndex
CREATE INDEX "ResellerReview_resellerId_status_createdAt_idx" ON "ResellerReview"("resellerId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ResellerReview_status_createdAt_idx" ON "ResellerReview"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ResellerReview_authorUserId_idx" ON "ResellerReview"("authorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerCodeAttempt_userId_codeId_key" ON "ResellerCodeAttempt"("userId", "codeId");

-- CreateIndex
CREATE INDEX "ResellerCodeAttempt_resellerId_userId_idx" ON "ResellerCodeAttempt"("resellerId", "userId");

-- CreateIndex
CREATE INDEX "ResellerCodeAttempt_codeId_idx" ON "ResellerCodeAttempt"("codeId");

-- Constraints (hand-written: Prisma cannot express them)
ALTER TABLE "ResellerReview"
  ADD CONSTRAINT "ResellerReview_rating_chk"
  CHECK ("rating" BETWEEN 1 AND 5),
  ADD CONSTRAINT "ResellerReview_status_chk"
  CHECK ("status" IN ('PUBLISHED', 'HELD', 'HIDDEN', 'DELETED')),
  ADD CONSTRAINT "ResellerReview_basis_chk"
  CHECK ("basis" IN ('BUYER', 'FAILED_CODE')),
  ADD CONSTRAINT "ResellerReview_length_chk"
  CHECK (
    ("body" IS NULL OR char_length("body") <= 500)
    AND ("replyBody" IS NULL OR char_length("replyBody") <= 500)
  ),
  -- There is no reason for "negative": a review is hidden only for one of the four.
  ADD CONSTRAINT "ResellerReview_hidden_chk"
  CHECK (
    "status" <> 'HIDDEN'
    OR (
      "hiddenBy" IS NOT NULL
      AND "hiddenAt" IS NOT NULL
      AND "hiddenReason" IS NOT NULL
      AND "hiddenReason" IN ('PERSONAL_DATA', 'ABUSE', 'OFF_TOPIC', 'FAKE')
    )
  ),
  ADD CONSTRAINT "ResellerReview_report_chk"
  CHECK ("reportReason" IS NULL OR "reportReason" IN ('PERSONAL_DATA', 'ABUSE', 'OFF_TOPIC', 'FAKE'));

ALTER TABLE "ResellerCodeAttempt"
  ADD CONSTRAINT "ResellerCodeAttempt_answer_chk"
  CHECK ("answer" IN ('UNAVAILABLE', 'USED'));

ALTER TABLE "ResellerProfile"
  ADD CONSTRAINT "ResellerProfile_rating_chk"
  CHECK ("ratingCount" >= 0 AND "ratingSum" >= 0 AND "ratingRank" BETWEEN 0 AND 500);
