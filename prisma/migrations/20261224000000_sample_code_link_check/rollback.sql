-- Rollback of 20261224000000_sample_code_link_check.
--
-- NOT RUN by Prisma: apply it by hand, AFTER the code that reads these columns
-- has been rolled back. It deletes the collected link-check values only; codes,
-- redemptions and trials are untouched.
--
--   npx prisma db execute --file prisma/migrations/20261224000000_sample_code_link_check/rollback.sql
--   (production: add --config prisma.production.config.ts)
--
-- Then take the row out of the history so the migration can be applied again:
--   DELETE FROM "_prisma_migrations"
--    WHERE "migration_name" = '20261224000000_sample_code_link_check';

BEGIN;

DROP INDEX IF EXISTS "SampleCode_redeemerFpHash_redeemedAt_idx";

ALTER TABLE "SampleCode"
  DROP COLUMN IF EXISTS "redeemerFpHash",
  DROP COLUMN IF EXISTS "redeemerIpPrefixHash",
  DROP COLUMN IF EXISTS "redeemerOsFamily";

COMMIT;
