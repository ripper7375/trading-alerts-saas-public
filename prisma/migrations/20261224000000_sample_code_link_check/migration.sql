-- ═══════════════════════════════════════════════════════════════════════════
-- Free sample codes: three columns for the redemption link check
--
-- NOT APPLIED by the Executor. Davin applies it (staging, then production).
--
-- What it does: adds "redeemerFpHash", "redeemerOsFamily" and
-- "redeemerIpPrefixHash" to "SampleCode" (all nullable, no default, so no row is
-- rewritten) and one index on ("redeemerFpHash", "redeemedAt"). Additive only:
-- no existing column, index or row is touched. The values are keyed hashes and
-- an operating-system family; they are purged after 90 days with the other two
-- redeemer hashes. No foreign key, no CHECK.
--
-- Grants: none. money_svc does not read "SampleCode", and the table-level
-- privileges of the monolith's role cover new columns.
--
-- Rollout order: apply this migration FIRST, then deploy the monolith (its
-- Prisma client reads every column of "SampleCode" on the admin screens). The
-- check ships switched off (sample_code_link_check_enabled and
-- sample_code_link_check_enforce), so nothing is collected by deploying.
--
-- Rollback (roll the code back first; only the collected values are lost):
-- see rollback.sql in this folder.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- AlterTable
ALTER TABLE "SampleCode" ADD COLUMN     "redeemerFpHash" TEXT,
ADD COLUMN     "redeemerIpPrefixHash" TEXT,
ADD COLUMN     "redeemerOsFamily" TEXT;

-- CreateIndex
CREATE INDEX "SampleCode_redeemerFpHash_redeemedAt_idx" ON "SampleCode"("redeemerFpHash", "redeemedAt");

COMMIT;
