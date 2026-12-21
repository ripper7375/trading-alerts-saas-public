-- User-ban system (UB-1a), part 1 of 3: the account status of every user.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it adds (purely additive; on PostgreSQL 11+ a constant DEFAULT is a catalog change, no rewrite):
--   enum "AccountStatus" (ACTIVE, BANNED, TERMINATED);
--   "User"."accountStatus": NOT NULL DEFAULT 'ACTIVE'. Every account is ACTIVE until a ban case moves it,
--   so applying this changes nothing for anyone; no code reads the column before UB-2;
--   index "User_accountStatus_idx" (the admin lists and the sign-in gate filter on it). CREATE INDEX takes a
--   short lock that blocks writes to "User"; the table is small, apply it in a quiet minute.
--
-- Rollout order: apply this migration FIRST. Code that selects "accountStatus" (UB-2 onward) must not be
-- deployed before it exists (the same order as sessionVersion). The old code is safe against the new
-- column (defaulted, nobody reads it). Parts 2 and 3 are independent of the column and can come later.
--
-- Before applying (read-only): `prisma migrate status` and confirm the column and type are absent:
--   SELECT column_name FROM information_schema.columns
--   WHERE table_name = 'User' AND column_name = 'accountStatus';               -- expect ZERO rows
--   SELECT typname FROM pg_type WHERE typname = 'AccountStatus';              -- expect ZERO rows
--
-- Apply this one migration alone (`prisma migrate deploy` applies every pending one):
--   npx prisma db execute --file prisma/migrations/20261221030000_user_ban_account_status/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20261221030000_user_ban_account_status --config prisma.production.config.ts
--
-- Rollback (only while no account is BANNED or TERMINATED; revert the code first):
--   DROP INDEX "User_accountStatus_idx";
--   ALTER TABLE "User" DROP COLUMN "accountStatus";
--   DROP TYPE "AccountStatus";

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'BANNED', 'TERMINATED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "accountStatus" "AccountStatus" NOT NULL DEFAULT 'ACTIVE';

-- CreateIndex
CREATE INDEX "User_accountStatus_idx" ON "User"("accountStatus");
