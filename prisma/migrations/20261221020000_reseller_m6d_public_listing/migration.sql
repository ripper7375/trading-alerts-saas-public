-- Reseller program (Milestone 6d): the opt-in row behind the public Authorized Reseller Directory
-- (/reseller/directory).
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does (additive only): creates "ResellerPublicListing" (1:1 with "ResellerProfile", ON
-- DELETE CASCADE) with its unique index and the named CHECK constraints. No existing table, column,
-- grant or row changes, and "ResellerProfile" gains no column (money-service mirrors that table).
-- money_svc is granted NOTHING on the new table (only the monolith reads and writes it), and
-- prisma/roles/roles.sql must stay that way. The table never holds a legal name, e-mail, address,
-- payout detail or validation score: only a public brand name and one public business chat handle.
--
-- Two guards live in the database, not only in the code:
--   * a row can be published only after the reseller's consent was recorded ("consentedAt");
--   * the public chat channel and handle come as a pair, and the handle is never a URL.
--
-- Rollout order: apply this migration (after the Milestone 6c one and the payout-wallet grant)
-- BEFORE deploying the monolith. money-service needs no change. Nothing is published until an Admin
-- switches a listing on, so the directory starts empty.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the table is absent:
--   SELECT to_regclass('public."ResellerPublicListing"');   -- expect NULL
--
-- Rollback (loses every listing; the directory then shows only the verifier for known handles):
--   DROP TABLE "ResellerPublicListing";

-- CreateTable
CREATE TABLE "ResellerPublicListing" (
    "id" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "displayName" TEXT,
    "publicContactChannel" TEXT,
    "publicContactHandle" TEXT,
    "consentedAt" TIMESTAMP(3),
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerPublicListing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResellerPublicListing_resellerId_key" ON "ResellerPublicListing"("resellerId");

-- CreateIndex
CREATE INDEX "ResellerPublicListing_isPublished_idx" ON "ResellerPublicListing"("isPublished");

-- AddForeignKey
ALTER TABLE "ResellerPublicListing" ADD CONSTRAINT "ResellerPublicListing_resellerId_fkey"
  FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ResellerPublicListing"
  ADD CONSTRAINT "ResellerPublicListing_channel_chk"
  CHECK ("publicContactChannel" IS NULL
         OR "publicContactChannel" IN ('LINE', 'TELEGRAM', 'WHATSAPP', 'ZALO', 'MESSENGER')),
  ADD CONSTRAINT "ResellerPublicListing_contactPair_chk"
  CHECK (("publicContactChannel" IS NULL) = ("publicContactHandle" IS NULL)),
  ADD CONSTRAINT "ResellerPublicListing_handle_chk"
  CHECK ("publicContactHandle" IS NULL
         OR (char_length("publicContactHandle") BETWEEN 1 AND 100
             AND "publicContactHandle" !~ '://'
             AND "publicContactHandle" !~ '\s')),
  ADD CONSTRAINT "ResellerPublicListing_displayName_chk"
  CHECK ("displayName" IS NULL OR char_length("displayName") BETWEEN 1 AND 100),
  ADD CONSTRAINT "ResellerPublicListing_consent_chk"
  CHECK ("isPublished" = false OR "consentedAt" IS NOT NULL);
