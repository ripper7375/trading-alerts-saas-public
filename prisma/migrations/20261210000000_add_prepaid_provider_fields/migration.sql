-- WP-P1: provider-neutral prepaid plans (bank transfer and Skrill beside dLocal), and the money
-- timestamps a refund or a dispute needs.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it adds (purely additive; every column is nullable with no default, so no row is rewritten):
--   "Subscription"."billingProvider"  TEXT NULL          'DLOCAL' | 'BANK_TRANSFER' | 'SKRILL'. Null on a card plan.
--                                                        dLocal rows stay marked by "dLocalPaymentId".
--   "Subscription"."prepaidReference" TEXT NULL          the provider's own reference for the plan.
--   "Payment"."paidAt"                TIMESTAMP(3) NULL  when the money arrived.
--   "Payment"."refundedAt"            TIMESTAMP(3) NULL  when it went back.
--   "Invoice"."planType"              TEXT NULL          'MONTHLY' | 'FOUR_MONTH' | 'YEARLY', for revenue SQL.
--   "Invoice"."refundedAt"            TIMESTAMP(3) NULL
--   "Invoice"."disputedAt"            TIMESTAMP(3) NULL
-- No index and no constraint: nothing queries by these columns yet, and the prepaid crons already
-- filter on "status" and "expiresAt", which are indexed. No backfill: a dLocal row keeps working
-- through "dLocalPaymentId", and a NULL "billingProvider" is read as "not marked".
--
-- Rollout order: apply this migration FIRST, then deploy money-service, then the monolith
-- (operation-service is not affected: its "Subscription" model declares only four columns).
-- Not optional: the regenerated Prisma clients select the new columns in every read of these tables
-- that names no columns, so code deployed before the columns exist fails on those reads (the login
-- outage of 2026-10-19 with "User"."deletedAt" was the same mistake). The old code is safe against
-- the new schema (nullable columns nobody reads).
--
-- Before applying (read-only): `prisma migrate status`, and confirm the columns are absent:
--   SELECT table_name, column_name FROM information_schema.columns
--   WHERE (table_name = 'Subscription' AND column_name IN ('billingProvider', 'prepaidReference'))
--      OR (table_name = 'Payment'      AND column_name IN ('paidAt', 'refundedAt'))
--      OR (table_name = 'Invoice'      AND column_name IN ('planType', 'refundedAt', 'disputedAt'));
--   -- expect ZERO rows
--
-- Rollback (safe until a bank-transfer or Skrill plan exists; afterwards "billingProvider" is the only
-- record that such a row is prepaid, and dropping it would make the daily cron skip the row):
--   ALTER TABLE "Subscription" DROP COLUMN "billingProvider", DROP COLUMN "prepaidReference";
--   ALTER TABLE "Payment" DROP COLUMN "paidAt", DROP COLUMN "refundedAt";
--   ALTER TABLE "Invoice" DROP COLUMN "planType", DROP COLUMN "refundedAt", DROP COLUMN "disputedAt";
-- Roll the services back first: code that selects these columns fails once they are gone.

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "billingProvider" TEXT,
ADD COLUMN     "prepaidReference" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "refundedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "disputedAt" TIMESTAMP(3),
ADD COLUMN     "planType" TEXT,
ADD COLUMN     "refundedAt" TIMESTAMP(3);
