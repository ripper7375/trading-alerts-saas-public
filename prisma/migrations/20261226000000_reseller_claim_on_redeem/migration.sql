-- Reseller claim on redeem (Stage 1): a buyer registers a code before the reseller has paid for it
-- and PRO starts once the payment is confirmed. Also: the buyer's report of a suspect code and the
-- admin's raised unpaid-code ceiling.
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does (additive only): five nullable columns and one index on "ResellerCode", one nullable
-- column on "ResellerProfile", the new table "ResellerCodeReport", and named CHECK constraints. No
-- existing column or row changes. Code statuses do not change and the "reseller_code_guard" trigger
-- does not restrict the new columns.
--
-- money-service needs no change: it does not mirror the new columns, its table-level UPDATE on
-- "ResellerCode" already covers them, and it is granted nothing on "ResellerCodeReport".
--
-- Rollout order: apply this migration BEFORE deploying the monolith. The behaviour stays off until
-- the SystemConfig key "reseller_claim_enabled" is true.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the table is absent:
--   SELECT to_regclass('public."ResellerCodeReport"');   -- expect NULL
--
-- Rollback (loses claims and reports; deploy the previous monolith first):
--   DROP TABLE "ResellerCodeReport";
--   ALTER TABLE "ResellerCode" DROP CONSTRAINT "ResellerCode_claim_pair_chk",
--     DROP CONSTRAINT "ResellerCode_claimant_redeems_chk",
--     DROP COLUMN "claimedByUserId", DROP COLUMN "claimedAt", DROP COLUMN "claimedCountry",
--     DROP COLUMN "claimBlockedNotifiedAt", DROP COLUMN "claimClosedNotifiedAt";
--   ALTER TABLE "ResellerProfile" DROP CONSTRAINT "ResellerProfile_raised_cap_chk",
--     DROP COLUMN "raisedUnpaidCap";

-- AlterTable
ALTER TABLE "ResellerCode" ADD COLUMN     "claimedByUserId" TEXT,
ADD COLUMN     "claimedAt" TIMESTAMP(3),
ADD COLUMN     "claimedCountry" TEXT,
ADD COLUMN     "claimBlockedNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "claimClosedNotifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ResellerProfile" ADD COLUMN     "raisedUnpaidCap" INTEGER;

-- CreateTable
CREATE TABLE "ResellerCodeReport" (
    "id" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "enteredCode" TEXT,
    "codeLast4" TEXT,
    "codeId" TEXT,
    "resellerId" TEXT,
    "handle" TEXT,
    "sellerContact" TEXT NOT NULL,
    "channel" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResellerCodeReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResellerCode_claimedByUserId_idx" ON "ResellerCode"("claimedByUserId");

-- CreateIndex
CREATE INDEX "ResellerCodeReport_status_createdAt_idx" ON "ResellerCodeReport"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ResellerCodeReport_resellerId_idx" ON "ResellerCodeReport"("resellerId");

-- CreateIndex
CREATE INDEX "ResellerCodeReport_reporterUserId_idx" ON "ResellerCodeReport"("reporterUserId");

-- Constraints (hand-written: Prisma cannot express them)
ALTER TABLE "ResellerCode"
  ADD CONSTRAINT "ResellerCode_claim_pair_chk"
  CHECK (("claimedByUserId" IS NULL) = ("claimedAt" IS NULL)),
  ADD CONSTRAINT "ResellerCode_claimant_redeems_chk"
  CHECK (
    "status" <> 'REDEEMED'
    OR "claimedByUserId" IS NULL
    OR "claimedByUserId" = "redeemedByUserId"
  );

ALTER TABLE "ResellerProfile"
  ADD CONSTRAINT "ResellerProfile_raised_cap_chk"
  CHECK ("raisedUnpaidCap" IS NULL OR "raisedUnpaidCap" BETWEEN 1 AND 500);

ALTER TABLE "ResellerCodeReport"
  ADD CONSTRAINT "ResellerCodeReport_kind_chk"
  CHECK ("kind" IN ('NOT_FOUND', 'CANCELLED', 'USED_BY_ANOTHER')),
  ADD CONSTRAINT "ResellerCodeReport_status_chk"
  CHECK ("status" IN ('OPEN', 'UPHELD', 'DISMISSED'));
