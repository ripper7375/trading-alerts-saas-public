-- ═══════════════════════════════════════════════════════════════════════════
-- Reseller View Bonus v2, Milestone 4: monthly Wise payout batches
-- (davintrade-reseller-program/reseller-view-bonus-v2-architecture-addendum.md §3.4)
--
-- NOT APPLIED by the Executor. Davin applies it, after 20261222020000, together
-- with 20261222040000_grant_money_svc_reseller_view_bonus_m4.
--
-- What it does:
--   1. Four new tables, separate from the Affiliate payout tables:
--      ResellerWiseRecipient, ResellerPayoutBatch, ResellerPayoutItem,
--      ResellerWiseTransfer. No bank detail is stored.
--   2. ResellerViewBonusClaim gains payoutItemId (NULL = not in a batch),
--      ON DELETE RESTRICT.
--   3. Rebuilds ResellerViewBonusClaim_payout_ref_unique_idx (review R5): one
--      Wise transfer pays several claims, so the one-claim-per-reference rule now
--      covers only claims outside a batch. Manual Skrill / Wise / USDT payments
--      keep it.
--
-- Grants: none here; see the next migration. money_svc already has table-level
-- SELECT / UPDATE on ResellerViewBonusClaim, which covers the new column.
--
-- Rollout order: apply this migration and the grant migration BEFORE deploying
-- money-service or the monolith of M4 (both Prisma clients select
-- ResellerViewBonusClaim.payoutItemId, so the old database would break the claim
-- decision and the admin screens). RESELLER_WISE_PAYOUT_ENABLED stays unset
-- until Pre-M4 (Wise Business can fund USD batch groups) is confirmed.
--
-- Before applying (read-only), for the record:
--   SELECT to_regclass('public."ResellerPayoutBatch"');   -- expect NULL
--   SELECT "payoutReference", count(*) FROM "ResellerViewBonusClaim"
--    WHERE "payoutReference" IS NOT NULL GROUP BY 1 HAVING count(*) > 1;  -- expect none
--
-- Rollback (only while the four tables are empty; roll the code back first):
--   DROP INDEX "ResellerViewBonusClaim_payout_ref_unique_idx";
--   CREATE UNIQUE INDEX "ResellerViewBonusClaim_payout_ref_unique_idx"
--     ON "ResellerViewBonusClaim" ("payoutReference")
--     WHERE "payoutReference" IS NOT NULL;
--   ALTER TABLE "ResellerViewBonusClaim" DROP COLUMN "payoutItemId";
--   DROP TABLE "ResellerWiseTransfer", "ResellerPayoutItem",
--     "ResellerPayoutBatch", "ResellerWiseRecipient";
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Wise recipient of a reseller (mirrors AffiliateWiseRecipient).
CREATE TABLE "ResellerWiseRecipient" (
    "id" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "wiseRecipientId" TEXT,
    "wiseProfileId" TEXT NOT NULL,
    "accountHolderName" TEXT NOT NULL,
    "targetCurrency" TEXT NOT NULL,
    "recipientCountry" TEXT NOT NULL,
    "legalType" TEXT NOT NULL,
    "requirementsType" TEXT NOT NULL,
    "accountTail" TEXT,
    "detailsFingerprint" TEXT,
    "detailsChangedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "lastValidatedAt" TIMESTAMP(3),
    "invalidReason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerWiseRecipient_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ResellerWiseRecipient_status_chk"
      CHECK ("status" IN ('DRAFT', 'PENDING_DETAILS', 'ACTIVE', 'INVALID', 'ARCHIVED'))
);

-- 2. One monthly run. (method, periodKey) is unique: the database, not the Redis
--    cron lock, makes a second run for the same month impossible (review R16).
CREATE TABLE "ResellerPayoutBatch" (
    "id" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "wiseBatchGroupId" TEXT,
    "wiseVersion" INTEGER,
    "payInDetails" JSONB,
    "totalUsd" DECIMAL(10,2) NOT NULL,
    "itemCount" INTEGER NOT NULL,
    "fundingSource" TEXT,
    "fundedAt" TIMESTAMP(3),
    "fundedByUserId" TEXT,
    "fundingEvidence" JSONB,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerPayoutBatch_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ResellerPayoutBatch_method_chk" CHECK ("method" IN ('WISE')),
    CONSTRAINT "ResellerPayoutBatch_status_chk"
      CHECK ("status" IN ('DRAFT', 'NEW', 'AWAITING_MANUAL_FUNDING', 'FUNDED', 'CANCELLED')),
    CONSTRAINT "ResellerPayoutBatch_period_chk"
      CHECK ("periodKey" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT "ResellerPayoutBatch_totals_chk" CHECK ("totalUsd" >= 0 AND "itemCount" >= 0)
);

-- 3. One reseller's share of a batch.
CREATE TABLE "ResellerPayoutItem" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "resellerWiseRecipientId" TEXT,
    "payoutMethod" TEXT NOT NULL,
    "amountUsd" DECIMAL(10,2) NOT NULL,
    "claimIds" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "payoutReference" TEXT,
    "paidAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerPayoutItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ResellerPayoutItem_method_chk"
      CHECK ("payoutMethod" IN ('SKRILL', 'WISE', 'USDT_TRC20')),
    CONSTRAINT "ResellerPayoutItem_status_chk"
      CHECK ("status" IN ('PENDING', 'PROCESSING', 'PAID', 'FAILED', 'REVERSED', 'CANCELLED')),
    CONSTRAINT "ResellerPayoutItem_amount_chk" CHECK ("amountUsd" > 0),
    CONSTRAINT "ResellerPayoutItem_paid_chk"
      CHECK ("status" <> 'PAID' OR ("paidAt" IS NOT NULL AND "payoutReference" IS NOT NULL))
);

-- 4. The Wise transfer of one item.
CREATE TABLE "ResellerWiseTransfer" (
    "id" TEXT NOT NULL,
    "payoutItemId" TEXT NOT NULL,
    "resellerWiseRecipientId" TEXT,
    "wiseTransferId" TEXT NOT NULL,
    "wiseQuoteId" TEXT NOT NULL,
    "customerTransactionId" TEXT NOT NULL,
    "reference" TEXT,
    "sourceCurrency" TEXT NOT NULL,
    "sourceValue" DECIMAL(65,30) NOT NULL,
    "targetCurrency" TEXT NOT NULL,
    "targetValue" DECIMAL(65,30) NOT NULL,
    "rate" DECIMAL(65,30) NOT NULL,
    "feeAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "feeBearer" TEXT NOT NULL,
    "currentState" TEXT NOT NULL DEFAULT 'created',
    "previousState" TEXT,
    "lastEventOccurredAt" TIMESTAMP(3),
    "stateHistory" JSONB,
    "payoutFailureCode" TEXT,
    "payoutFailureDescription" TEXT,
    "hasActiveIssues" BOOLEAN NOT NULL DEFAULT false,
    "paidAppliedAt" TIMESTAMP(3),
    "paidRevertedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerWiseTransfer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ResellerWiseTransfer_fee_bearer_chk" CHECK ("feeBearer" = 'PLATFORM')
);

CREATE UNIQUE INDEX "ResellerWiseRecipient_resellerId_key" ON "ResellerWiseRecipient"("resellerId");
CREATE UNIQUE INDEX "ResellerWiseRecipient_wiseRecipientId_key" ON "ResellerWiseRecipient"("wiseRecipientId");
CREATE INDEX "ResellerWiseRecipient_status_idx" ON "ResellerWiseRecipient"("status");

CREATE UNIQUE INDEX "ResellerPayoutBatch_batchNumber_key" ON "ResellerPayoutBatch"("batchNumber");
CREATE UNIQUE INDEX "ResellerPayoutBatch_wiseBatchGroupId_key" ON "ResellerPayoutBatch"("wiseBatchGroupId");
CREATE UNIQUE INDEX "ResellerPayoutBatch_method_periodKey_key" ON "ResellerPayoutBatch"("method", "periodKey");
CREATE INDEX "ResellerPayoutBatch_status_idx" ON "ResellerPayoutBatch"("status");

CREATE UNIQUE INDEX "ResellerPayoutItem_batchId_resellerId_key" ON "ResellerPayoutItem"("batchId", "resellerId");
CREATE INDEX "ResellerPayoutItem_resellerId_status_idx" ON "ResellerPayoutItem"("resellerId", "status");

CREATE UNIQUE INDEX "ResellerWiseTransfer_payoutItemId_key" ON "ResellerWiseTransfer"("payoutItemId");
CREATE UNIQUE INDEX "ResellerWiseTransfer_wiseTransferId_key" ON "ResellerWiseTransfer"("wiseTransferId");
CREATE UNIQUE INDEX "ResellerWiseTransfer_customerTransactionId_key" ON "ResellerWiseTransfer"("customerTransactionId");
CREATE INDEX "ResellerWiseTransfer_currentState_idx" ON "ResellerWiseTransfer"("currentState");

ALTER TABLE "ResellerWiseRecipient" ADD CONSTRAINT "ResellerWiseRecipient_resellerId_fkey"
  FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ResellerPayoutItem" ADD CONSTRAINT "ResellerPayoutItem_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "ResellerPayoutBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ResellerPayoutItem" ADD CONSTRAINT "ResellerPayoutItem_resellerId_fkey"
  FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ResellerPayoutItem" ADD CONSTRAINT "ResellerPayoutItem_resellerWiseRecipientId_fkey"
  FOREIGN KEY ("resellerWiseRecipientId") REFERENCES "ResellerWiseRecipient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ResellerWiseTransfer" ADD CONSTRAINT "ResellerWiseTransfer_payoutItemId_fkey"
  FOREIGN KEY ("payoutItemId") REFERENCES "ResellerPayoutItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ResellerWiseTransfer" ADD CONSTRAINT "ResellerWiseTransfer_resellerWiseRecipientId_fkey"
  FOREIGN KEY ("resellerWiseRecipientId") REFERENCES "ResellerWiseRecipient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 5. The claim's link to its payout item.
ALTER TABLE "ResellerViewBonusClaim" ADD COLUMN "payoutItemId" TEXT;
CREATE INDEX "ResellerViewBonusClaim_payoutItemId_idx" ON "ResellerViewBonusClaim"("payoutItemId");
ALTER TABLE "ResellerViewBonusClaim" ADD CONSTRAINT "ResellerViewBonusClaim_payoutItemId_fkey"
  FOREIGN KEY ("payoutItemId") REFERENCES "ResellerPayoutItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 6. Review R5: one reference per claim only outside a payout batch.
DROP INDEX "ResellerViewBonusClaim_payout_ref_unique_idx";
CREATE UNIQUE INDEX "ResellerViewBonusClaim_payout_ref_unique_idx"
  ON "ResellerViewBonusClaim" ("payoutReference")
  WHERE "payoutReference" IS NOT NULL AND "payoutItemId" IS NULL;
