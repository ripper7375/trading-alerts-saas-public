-- Reseller program (Milestone 6b): the Binance TH crypto deposit / withdrawal ledger, loaded from
-- the .xlsx exports and reconciled against USDT settlements and View Bonus payouts.
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does (additive only): creates the one table "BinanceThLedgerEntry" with its unique key,
-- two indexes and three named CHECK constraints. No existing table, column, grant or row changes.
-- money_svc is granted NOTHING on the table (the admin console in the monolith is its only user),
-- and prisma/roles/roles.sql must stay that way.
--
-- Rollout order: apply this migration (after the Milestone 6a one) BEFORE deploying the monolith.
-- money-service needs no change and no redeploy.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the table is absent:
--   SELECT to_regclass('public."BinanceThLedgerEntry"');   -- expect NULL
--
-- Rollback (loses the imported ledger; the .xlsx exports can be uploaded again):
--   DROP TABLE "BinanceThLedgerEntry";

-- CreateTable
CREATE TABLE "BinanceThLedgerEntry" (
    "id" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "txDateUtc7" TIMESTAMP(3) NOT NULL,
    "coin" TEXT NOT NULL,
    "amount" DECIMAL(20,8) NOT NULL,
    "transactionFee" DECIMAL(20,8),
    "address" TEXT NOT NULL,
    "txid" TEXT NOT NULL,
    "sourceAddress" TEXT,
    "status" TEXT NOT NULL,
    "valueThb" DECIMAL(14,2),
    "feeValueThb" DECIMAL(14,2),
    "matchStatus" TEXT NOT NULL,
    "matchNote" TEXT,
    "matchedResellerId" TEXT,
    "matchedSettlementId" TEXT,
    "matchedBonusClaimId" TEXT,
    "importBatchId" TEXT NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BinanceThLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BinanceThLedgerEntry_matchStatus_txDateUtc7_idx" ON "BinanceThLedgerEntry"("matchStatus", "txDateUtc7");

-- CreateIndex
CREATE INDEX "BinanceThLedgerEntry_txDateUtc7_idx" ON "BinanceThLedgerEntry"("txDateUtc7");

-- CreateIndex
CREATE UNIQUE INDEX "BinanceThLedgerEntry_direction_txid_key" ON "BinanceThLedgerEntry"("direction", "txid");

-- ═══ Hand-written part (Prisma cannot express it) ═══

ALTER TABLE "BinanceThLedgerEntry"
  ADD CONSTRAINT "BinanceThLedgerEntry_direction_chk"
  CHECK ("direction" IN ('DEPOSIT', 'WITHDRAWAL')),
  ADD CONSTRAINT "BinanceThLedgerEntry_matchStatus_chk"
  CHECK ("matchStatus" IN ('MATCHED_SETTLEMENT', 'MATCHED_BONUS', 'UNMATCHED_PERSONAL', 'NEEDS_REVIEW')),
  -- one spelling per transfer, so the unique key sees a re-upload in any case
  ADD CONSTRAINT "BinanceThLedgerEntry_txid_chk"
  CHECK ("txid" ~ '^[0-9a-f]{64}$');
