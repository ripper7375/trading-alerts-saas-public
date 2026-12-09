-- WP-B1: the record of who had a free trial, and the verified identity behind a no-card trial.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it adds (two new tables; no existing table is touched, no row is rewritten):
--   "TrialGrant"        one row per user who ever started a trial. "userId" is unique, so a second
--                       start cannot create a second grant. "path" is 'card' or 'no_card'.
--                       "excluded" marks staff and testers out of the ad-test counts.
--   "VerifiedIdentity"  a keyed HMAC of a LINE subject ("subjectHash", unique) and the account it was
--                       used for ("userId", nullable). No foreign key: deleting an account must not
--                       delete the row that remembers the trial was used.
--
-- Rollout order: apply this migration FIRST, then deploy money-service, then the monolith.
-- Optional for old code (nothing reads these tables yet), but the new code writes "TrialGrant" from the
-- card checkout webhook as soon as it is deployed, and that write fails without the table.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the tables are absent:
--   SELECT table_name FROM information_schema.tables
--   WHERE table_name IN ('TrialGrant', 'VerifiedIdentity');   -- expect ZERO rows
--
-- Rollback (safe until a no-card trial has started; afterwards "VerifiedIdentity" is the only record
-- that a LINE account already had its trial, and dropping it lets that person take a second one):
--   DROP TABLE "VerifiedIdentity";
--   DROP TABLE "TrialGrant";
-- Roll the services back first: code that writes these tables fails once they are gone.

-- CreateTable
CREATE TABLE "TrialGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "excluded" TEXT,
    "country" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrialGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerifiedIdentity" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "subjectHash" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerifiedIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TrialGrant_userId_key" ON "TrialGrant"("userId");

-- CreateIndex
CREATE INDEX "TrialGrant_path_endsAt_idx" ON "TrialGrant"("path", "endsAt");

-- CreateIndex
CREATE INDEX "TrialGrant_startedAt_idx" ON "TrialGrant"("startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "VerifiedIdentity_subjectHash_key" ON "VerifiedIdentity"("subjectHash");

-- CreateIndex
CREATE INDEX "VerifiedIdentity_userId_idx" ON "VerifiedIdentity"("userId");
