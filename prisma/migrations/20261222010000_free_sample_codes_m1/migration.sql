-- ═══════════════════════════════════════════════════════════════════════════
-- Free sample codes, Milestone 1: batches and codes
-- (free sample code redemption blueprint §5, plus Davin's P-1 CHECKs)
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does: creates "SampleCodeBatch" and "SampleCode". Additive only: no
-- existing table, column, index or row is touched. "SampleCode" holds no price
-- and no settlement; a free code is born ACTIVE and EXPIRED is derived from
-- "expiresAt", never stored. No foreign key to "User" (logical ids), status is
-- TEXT + CHECK (never a PG enum).
--
-- Grants: none. money_svc does not read either table (it reads TrialGrant,
-- which it can already read).
--
-- Rollout order: apply this migration FIRST, then deploy the monolith. Code
-- from before this change never touches these tables, and the program ships
-- switched off (sample_code_program_enabled).
--
-- Rollback (roll the code back first; this deletes every issued code):
--   DROP TABLE "SampleCode";
--   DROP TABLE "SampleCodeBatch";
-- ═══════════════════════════════════════════════════════════════════════════

-- CreateTable
CREATE TABLE "SampleCodeBatch" (
    "id" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "holderType" TEXT NOT NULL,
    "holderUserId" TEXT NOT NULL,
    "holderResellerId" TEXT,
    "codeCount" INTEGER NOT NULL,
    "trialDays" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "campaign" TEXT,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SampleCodeBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SampleCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "sequenceLabel" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "holderType" TEXT NOT NULL,
    "holderUserId" TEXT NOT NULL,
    "holderResellerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "trialDays" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "handedOutAt" TIMESTAMP(3),
    "handedOutNote" TEXT,
    "redeemedByUserId" TEXT,
    "redeemedAt" TIMESTAMP(3),
    "redeemerCountry" TEXT,
    "redeemerIpHash" TEXT,
    "redeemerDeviceHash" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,
    "revokeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampleCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SampleCodeBatch_batchNumber_key" ON "SampleCodeBatch"("batchNumber");

-- CreateIndex
CREATE INDEX "SampleCodeBatch_holderResellerId_createdAt_idx" ON "SampleCodeBatch"("holderResellerId", "createdAt");

-- CreateIndex
CREATE INDEX "SampleCodeBatch_holderUserId_createdAt_idx" ON "SampleCodeBatch"("holderUserId", "createdAt");

-- CreateIndex
CREATE INDEX "SampleCodeBatch_createdAt_idx" ON "SampleCodeBatch"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SampleCode_code_key" ON "SampleCode"("code");

-- CreateIndex
CREATE UNIQUE INDEX "SampleCode_sequenceLabel_key" ON "SampleCode"("sequenceLabel");

-- CreateIndex
CREATE INDEX "SampleCode_batchId_idx" ON "SampleCode"("batchId");

-- CreateIndex
CREATE INDEX "SampleCode_holderResellerId_status_idx" ON "SampleCode"("holderResellerId", "status");

-- CreateIndex
CREATE INDEX "SampleCode_holderUserId_status_idx" ON "SampleCode"("holderUserId", "status");

-- CreateIndex
CREATE INDEX "SampleCode_redeemerDeviceHash_idx" ON "SampleCode"("redeemerDeviceHash");

-- CreateIndex
CREATE INDEX "SampleCode_redeemerIpHash_redeemedAt_idx" ON "SampleCode"("redeemerIpHash", "redeemedAt");

-- AddForeignKey
ALTER TABLE "SampleCode" ADD CONSTRAINT "SampleCode_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "SampleCodeBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── Hand-written: CHECKs and the partial unique index (Prisma cannot express them) ──

ALTER TABLE "SampleCode" ADD CONSTRAINT "SampleCode_format_chk"
  CHECK ("code" ~ '^FREE-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}$');

ALTER TABLE "SampleCode" ADD CONSTRAINT "SampleCode_status_chk"
  CHECK ("status" IN ('ACTIVE', 'REDEEMED', 'REVOKED'));

ALTER TABLE "SampleCode" ADD CONSTRAINT "SampleCode_holder_chk"
  CHECK ("holderType" IN ('ADMIN', 'RESELLER')
         AND ("holderType" = 'RESELLER') = ("holderResellerId" IS NOT NULL));

ALTER TABLE "SampleCode" ADD CONSTRAINT "SampleCode_redeemed_chk"
  CHECK (("status" = 'REDEEMED')
         = ("redeemedByUserId" IS NOT NULL AND "redeemedAt" IS NOT NULL));

ALTER TABLE "SampleCode" ADD CONSTRAINT "SampleCode_revoked_chk"
  CHECK (("status" = 'REVOKED') = ("revokedAt" IS NOT NULL));

ALTER TABLE "SampleCode" ADD CONSTRAINT "SampleCode_trialDays_chk"
  CHECK ("trialDays" BETWEEN 1 AND 30);

-- one sample per account, ever
CREATE UNIQUE INDEX "SampleCode_one_per_user"
  ON "SampleCode" ("redeemedByUserId") WHERE "redeemedByUserId" IS NOT NULL;

ALTER TABLE "SampleCodeBatch" ADD CONSTRAINT "SampleCodeBatch_holder_chk"
  CHECK ("holderType" IN ('ADMIN', 'RESELLER')
         AND ("holderType" = 'RESELLER') = ("holderResellerId" IS NOT NULL));

ALTER TABLE "SampleCodeBatch" ADD CONSTRAINT "SampleCodeBatch_codeCount_chk"
  CHECK ("codeCount" > 0);

ALTER TABLE "SampleCodeBatch" ADD CONSTRAINT "SampleCodeBatch_trialDays_chk"
  CHECK ("trialDays" BETWEEN 1 AND 30);
