-- Reseller program (Milestone 6c): the public application form, its KYC document references,
-- contact verification and the 0-100 validation score.
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does (additive only): creates "ResellerApplication" and "ResellerApplicationUpload" with
-- their indexes, the named CHECK constraints and the partial unique index that allows one open
-- application per user. No existing table, column, grant or row changes. money_svc is granted
-- NOTHING on either table (only the monolith reads them), and prisma/roles/roles.sql must stay
-- that way.
--
-- Rollout order: apply this migration (after the Milestone 6b one) BEFORE deploying the monolith,
-- and set RESELLER_KYC_HMAC_KEY in the monolith's environment. money-service needs no change.
--
-- Before applying (read-only): `prisma migrate status`, and confirm both tables are absent:
--   SELECT to_regclass('public."ResellerApplication"'),
--          to_regclass('public."ResellerApplicationUpload"');   -- expect NULL, NULL
--
-- Rollback (loses every application; delete the reseller-kyc-* objects in R2 first):
--   DROP TABLE "ResellerApplicationUpload", "ResellerApplication";

-- CreateTable
CREATE TABLE "ResellerApplication" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "contactEmail" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "messagingChannel" TEXT NOT NULL,
    "messagingHandle" TEXT NOT NULL,
    "secondaryMessagingChannel" TEXT,
    "secondaryMessagingHandle" TEXT,
    "socialChannelUrls" TEXT[],
    "registeredTronWallet" TEXT NOT NULL,
    "publicDirectoryConsent" BOOLEAN NOT NULL DEFAULT false,
    "publicContactChannel" TEXT,
    "publicContactHandle" TEXT,
    "personalInfoEncrypted" TEXT,
    "phoneMasked" TEXT,
    "idNumberHmac" TEXT,
    "bankAccountHmac" TEXT,
    "phoneVerificationCode" TEXT NOT NULL,
    "phoneVerifiedAt" TIMESTAMP(3),
    "phoneVerifiedBy" TEXT,
    "phoneVerificationMethod" TEXT,
    "phoneVerificationNote" TEXT,
    "validationScore" INTEGER NOT NULL,
    "validationTier" TEXT NOT NULL,
    "hardGatesPassed" BOOLEAN NOT NULL DEFAULT false,
    "scoringVersion" TEXT NOT NULL,
    "verificationChecklist" JSONB NOT NULL,
    "docIntegrityFlags" JSONB NOT NULL,
    "idDocKey" TEXT,
    "idDocSha256" TEXT,
    "bankBookKey" TEXT,
    "bankBookSha256" TEXT,
    "proofOfAddressKey" TEXT,
    "proofOfAddressSha256" TEXT,
    "utilityBillIssuedOn" DATE NOT NULL,
    "pdpaConsentAccepted" BOOLEAN NOT NULL,
    "pdpaConsentVersion" TEXT NOT NULL,
    "pdpaConsentAt" TIMESTAMP(3) NOT NULL,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "rejectionReason" TEXT,
    "linkedResellerId" TEXT,
    "piiPurgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResellerApplicationUpload" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "editorFlags" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResellerApplicationUpload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResellerApplication_userId_idx" ON "ResellerApplication"("userId");

-- CreateIndex
CREATE INDEX "ResellerApplication_status_createdAt_idx" ON "ResellerApplication"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ResellerApplication_validationTier_idx" ON "ResellerApplication"("validationTier");

-- CreateIndex
CREATE INDEX "ResellerApplication_idNumberHmac_idx" ON "ResellerApplication"("idNumberHmac");

-- CreateIndex
CREATE INDEX "ResellerApplication_bankAccountHmac_idx" ON "ResellerApplication"("bankAccountHmac");

-- CreateIndex
CREATE INDEX "ResellerApplication_registeredTronWallet_idx" ON "ResellerApplication"("registeredTronWallet");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerApplicationUpload_objectKey_key" ON "ResellerApplicationUpload"("objectKey");

-- CreateIndex
CREATE INDEX "ResellerApplicationUpload_userId_idx" ON "ResellerApplicationUpload"("userId");

-- CreateIndex
CREATE INDEX "ResellerApplicationUpload_createdAt_idx" ON "ResellerApplicationUpload"("createdAt");


-- ═══ Hand-written part (Prisma cannot express it) ═══

-- One open application per user; a decided one does not block a new one.
CREATE UNIQUE INDEX "ResellerApplication_open_per_user_key"
  ON "ResellerApplication"("userId")
  WHERE "status" IN ('SUBMITTED', 'UNDER_REVIEW');

ALTER TABLE "ResellerApplication"
  ADD CONSTRAINT "ResellerApplication_status_chk"
  CHECK ("status" IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED')),
  ADD CONSTRAINT "ResellerApplication_messagingChannel_chk"
  CHECK ("messagingChannel" IN ('LINE', 'TELEGRAM', 'WHATSAPP', 'ZALO', 'MESSENGER')),
  ADD CONSTRAINT "ResellerApplication_secondaryChannel_chk"
  CHECK ("secondaryMessagingChannel" IS NULL
         OR "secondaryMessagingChannel" IN ('LINE', 'TELEGRAM', 'WHATSAPP', 'ZALO', 'MESSENGER')),
  ADD CONSTRAINT "ResellerApplication_publicChannel_chk"
  CHECK ("publicContactChannel" IS NULL
         OR "publicContactChannel" IN ('LINE', 'TELEGRAM', 'WHATSAPP', 'ZALO', 'MESSENGER')),
  ADD CONSTRAINT "ResellerApplication_country_chk"
  CHECK ("country" ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT "ResellerApplication_wallet_chk"
  CHECK ("registeredTronWallet" ~ '^T[1-9A-HJ-NP-Za-km-z]{33}$'),
  ADD CONSTRAINT "ResellerApplication_phoneCode_chk"
  CHECK ("phoneVerificationCode" ~ '^DT-KYC-[2-9A-HJKMNP-Z]{4}$'),
  ADD CONSTRAINT "ResellerApplication_phoneMethod_chk"
  CHECK ("phoneVerificationMethod" IS NULL
         OR "phoneVerificationMethod" IN ('WHATSAPP_CODE', 'LINE_CODE', 'ZALO_CODE', 'TELEGRAM_CODE',
                                          'MESSENGER_CODE', 'VOICE_CALL', 'VIDEO_KYC',
                                          'MANUAL_BILL', 'SMS_OTP')),
  ADD CONSTRAINT "ResellerApplication_phoneVerified_chk"
  CHECK ("phoneVerifiedAt" IS NULL
         OR ("phoneVerifiedBy" IS NOT NULL AND "phoneVerificationMethod" IS NOT NULL)),
  ADD CONSTRAINT "ResellerApplication_score_chk"
  CHECK ("validationScore" BETWEEN 0 AND 100),
  ADD CONSTRAINT "ResellerApplication_tier_chk"
  CHECK ("validationTier" IN ('BLOCKED', 'STRONG', 'REVIEW', 'HOLD'));

ALTER TABLE "ResellerApplicationUpload"
  ADD CONSTRAINT "ResellerApplicationUpload_kind_chk"
  CHECK ("kind" IN ('ID', 'BANK', 'POA'));
