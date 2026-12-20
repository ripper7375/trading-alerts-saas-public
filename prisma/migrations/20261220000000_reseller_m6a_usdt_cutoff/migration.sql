-- Reseller program (Milestone 6a): USDT/TRC-20 settlements and View Bonus payouts, the THB value of
-- a sale, and the 10:00 ICT activation batch.
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does (additive only; no row is rewritten, no column changes type, no money column is
-- widened, no grant changes):
--   "ResellerProfile"     + "registeredTronWallet", "payoutWalletTrc20"   (both nullable)
--   "ResellerSettlement"  + "cryptoNetwork", "txSourceAddress", "valueThb", "cutoffBatchDate"
--                           (all nullable)
--   "ResellerSettlement_method_chk" is replaced to also accept 'USDT_TRC20'.
--   Two CHECK constraints keep a stored wallet in TRON Base58 form.
--   One index for the activation queue.
-- money_svc holds table-level grants on both tables, so the new columns need no new grant.
--
-- Rollout order: apply this migration BEFORE deploying the monolith or money-service. Both Prisma
-- clients select every column of these tables and fail against a database without them.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the columns are absent:
--   SELECT column_name FROM information_schema.columns
--   WHERE table_name IN ('ResellerProfile', 'ResellerSettlement')
--     AND column_name IN ('registeredTronWallet', 'payoutWalletTrc20', 'cryptoNetwork',
--                         'txSourceAddress', 'valueThb', 'cutoffBatchDate');  -- expect ZERO rows
--
-- Rollback (only while no USDT_TRC20 settlement exists; otherwise the old CHECK cannot be
-- re-added and the columns are the only record of those transfers):
--   DROP INDEX "ResellerSettlement_status_cutoffBatchDate_idx";
--   ALTER TABLE "ResellerSettlement" DROP CONSTRAINT "ResellerSettlement_method_chk",
--     ADD CONSTRAINT "ResellerSettlement_method_chk"
--     CHECK ("paymentMethod" IN ('SKRILL', 'WISE', 'STRIPE_CHECKOUT'));
--   ALTER TABLE "ResellerSettlement" DROP COLUMN "cryptoNetwork", DROP COLUMN "txSourceAddress",
--     DROP COLUMN "valueThb", DROP COLUMN "cutoffBatchDate";
--   ALTER TABLE "ResellerProfile" DROP COLUMN "registeredTronWallet",
--     DROP COLUMN "payoutWalletTrc20";

-- AlterTable
ALTER TABLE "ResellerProfile"
  ADD COLUMN "registeredTronWallet" TEXT,
  ADD COLUMN "payoutWalletTrc20" TEXT;

-- AlterTable
ALTER TABLE "ResellerSettlement"
  ADD COLUMN "cryptoNetwork" TEXT,
  ADD COLUMN "txSourceAddress" TEXT,
  ADD COLUMN "valueThb" DECIMAL(12,2),
  ADD COLUMN "cutoffBatchDate" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "ResellerSettlement_status_cutoffBatchDate_idx"
  ON "ResellerSettlement" ("status", "cutoffBatchDate");

-- ═══ Hand-written part (Prisma cannot express it) ═══

ALTER TABLE "ResellerSettlement"
  DROP CONSTRAINT "ResellerSettlement_method_chk",
  ADD CONSTRAINT "ResellerSettlement_method_chk"
  CHECK ("paymentMethod" IN ('SKRILL', 'WISE', 'STRIPE_CHECKOUT', 'USDT_TRC20'));

ALTER TABLE "ResellerProfile"
  ADD CONSTRAINT "ResellerProfile_registered_tron_chk"
  CHECK ("registeredTronWallet" IS NULL
    OR "registeredTronWallet" ~ '^T[1-9A-HJ-NP-Za-km-z]{33}$'),
  ADD CONSTRAINT "ResellerProfile_payout_tron_chk"
  CHECK ("payoutWalletTrc20" IS NULL
    OR "payoutWalletTrc20" ~ '^T[1-9A-HJ-NP-Za-km-z]{33}$');
