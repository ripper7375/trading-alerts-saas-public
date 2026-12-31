-- Reseller problem cases (steps 4.5 and 6.5): a buyer whose reseller code is locked, fake, used or
-- cancelled attaches the payment slip, appeals to the admin after a fixed date, and receives a
-- DavinTrade replacement code when the appeal is accepted. The reseller's debt is recorded here.
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does (additive only): the new table "ResellerProblemCase", its indexes and named CHECK
-- constraints. No existing table, column, row or trigger changes: the settlement ledger and the
-- "reseller_code_guard" trigger are untouched.
--
-- money-service and operation-service need no change to their schemas: neither mirrors the table.
--
-- Rollout order: apply this migration BEFORE deploying the monolith. No case is opened until the
-- SystemConfig key "reseller_claim_enabled" is true.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the table is absent:
--   SELECT to_regclass('public."ResellerProblemCase"');   -- expect NULL
--
-- Rollback (loses cases, DavinTrade codes not yet redeemed and the debt records; deploy the previous
-- monolith first):
--   DROP TABLE "ResellerProblemCase";

-- CreateTable
CREATE TABLE "ResellerProblemCase" (
    "id" TEXT NOT NULL,
    "buyerUserId" TEXT NOT NULL,
    "resellerId" TEXT,
    "kind" TEXT NOT NULL,
    "codeId" TEXT,
    "codeLast4" TEXT,
    "handle" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appealFrom" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByCodeId" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "slipKey" TEXT,
    "slipSha256" TEXT,
    "slipUploadedAt" TIMESTAMP(3),
    "slipPurgedAt" TIMESTAMP(3),
    "appealMessage" TEXT,
    "appealedAt" TIMESTAMP(3),
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "replacementCode" TEXT,
    "replacementDays" INTEGER,
    "replacementRedeemedAt" TIMESTAMP(3),
    "debtUsd" DECIMAL(10,2),
    "debtSettledAt" TIMESTAMP(3),
    "debtSettledBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerProblemCase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResellerProblemCase_replacementCode_key" ON "ResellerProblemCase"("replacementCode");

-- CreateIndex
CREATE INDEX "ResellerProblemCase_buyerUserId_status_idx" ON "ResellerProblemCase"("buyerUserId", "status");

-- CreateIndex
CREATE INDEX "ResellerProblemCase_resellerId_status_idx" ON "ResellerProblemCase"("resellerId", "status");

-- CreateIndex
CREATE INDEX "ResellerProblemCase_status_appealedAt_idx" ON "ResellerProblemCase"("status", "appealedAt");

-- Constraints and the partial index (hand-written: Prisma cannot express them)
CREATE UNIQUE INDEX "ResellerProblemCase_one_open_key"
  ON "ResellerProblemCase"("buyerUserId", "resellerId")
  WHERE "status" IN ('OPEN', 'APPEALED');

ALTER TABLE "ResellerProblemCase"
  ADD CONSTRAINT "ResellerProblemCase_kind_chk"
  CHECK ("kind" IN ('LOCKED', 'NOT_FOUND', 'CANCELLED', 'USED_BY_ANOTHER')),
  ADD CONSTRAINT "ResellerProblemCase_status_chk"
  CHECK ("status" IN ('OPEN', 'APPEALED', 'RESOLVED', 'GRANTED', 'REJECTED')),
  ADD CONSTRAINT "ResellerProblemCase_code_chk"
  CHECK (("status" = 'GRANTED') = ("replacementCode" IS NOT NULL)),
  ADD CONSTRAINT "ResellerProblemCase_debt_chk"
  CHECK ("debtUsd" IS NULL OR ("status" = 'GRANTED' AND "resellerId" IS NOT NULL));
