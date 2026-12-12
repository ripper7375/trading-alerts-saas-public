-- Private monthly offer: a one-month PRO plan at a price only the invited user may buy.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it adds (one new table; no existing table is touched, no row is rewritten):
--   "PrivateOffer"  one row per offer sent to one user. "priceUsd" is the price copied from
--                   SystemConfig `private_monthly_offer_price` when the admin sent it, so a later
--                   change never reprices an offer that is already out. "status" is ACTIVE,
--                   REDEEMED, EXPIRED or REVOKED. No foreign key, by this schema's convention.
--   Two partial unique indexes (Prisma cannot express them, so they are plain SQL here):
--                   at most ONE ACTIVE and at most ONE REDEEMED offer per user.
--
-- Rollout order: apply this migration FIRST, then deploy money-service, then the monolith.
-- The feature is behind PRIVATE_OFFER_ENABLED (off by default), so nothing reads or writes this
-- table until that flag is turned on.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the table is absent:
--   SELECT table_name FROM information_schema.tables WHERE table_name = 'PrivateOffer';  -- ZERO rows
--
-- Rollback (safe while no offer exists; after an offer was redeemed this table is the only record
-- of it): DROP TABLE "PrivateOffer";  -- turn PRIVATE_OFFER_ENABLED off and roll the services back first.

-- CreateTable
CREATE TABLE "PrivateOffer" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "priceUsd" DECIMAL(10,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "redeemedAt" TIMESTAMP(3),
    "stripeSessionId" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrivateOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PrivateOffer_userId_status_idx" ON "PrivateOffer"("userId", "status");

-- CreateIndex
CREATE INDEX "PrivateOffer_batchId_idx" ON "PrivateOffer"("batchId");

-- One live offer and one redemption per user (partial unique indexes).
CREATE UNIQUE INDEX "PrivateOffer_one_active_per_user" ON "PrivateOffer"("userId") WHERE "status" = 'ACTIVE';

CREATE UNIQUE INDEX "PrivateOffer_one_redeemed_per_user" ON "PrivateOffer"("userId") WHERE "status" = 'REDEEMED';
