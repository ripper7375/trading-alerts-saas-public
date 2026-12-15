-- Reseller program (Milestone 1): eight tables for authorized creators/resellers who sell
-- single-use 30-day PRO activation codes that stay inactive until DavinTrade has been paid.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it adds (eight new tables; no existing table is touched, no row is rewritten, no
-- existing column changes, and there is NO foreign key to "User" or "Subscription"):
--   "ResellerProfile"          one row per reseller (userId is a logical reference, unique).
--   "ResellerContract"         a fixed-term agreement. Every Schedule A figure is copied onto it
--                              and SEALED by a trigger once it leaves DRAFT.
--   "ResellerCodeBatch"        one issue of 5..10 codes.
--   "ResellerCode"             one activation code. PENDING_PAYMENT -> ACTIVE only through a
--                              CONFIRMED "ResellerSettlement" at the same unit price.
--   "ResellerSettlement"       one wholesale remittance; unit price and total sealed on creation.
--   "ResellerVideoSubmission"  a draft video for pre-publish compliance review.
--   "ResellerViewBonusClaim"   a Day-30 View Bonus claim.
--   "ResellerAuditLog"         append-only audit trail.
--   Statuses are TEXT with named CHECK constraints (no PostgreSQL enum type), so no later
--   status needs an ALTER TYPE. No commercial column has a DEFAULT: every figure is copied in.
--   Prisma cannot express what follows the generated tables, so it is plain SQL here:
--   7 partial unique indexes, 2 composite foreign keys, the CHECK constraints, and 4 guard
--   functions with 5 triggers (append-only audit, sealed contract terms, sealed settlement
--   price, code unlock gate).
--
-- Rollout order: apply this migration FIRST, then deploy the monolith. Nothing reads or writes
-- these tables until the program is switched on: the settings page ships dark
-- (SystemConfig `reseller_program_enabled` is absent = false, and env RESELLER_PROGRAM_ENABLED=false
-- is a kill switch), and money-service / operation-service neither mirror nor query them in this
-- milestone. No money_svc grant is part of this migration; grants ship with the milestone whose
-- code needs them (never GRANT ALL, and never by re-running prisma/roles/roles.sql).
--
-- Before applying (read-only): `prisma migrate status`, and confirm the tables are absent:
--   SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'Reseller%';  -- expect ZERO rows
--
-- Rollback (safe while no reseller data exists; afterwards these tables are the only record of
-- the contracts, payments and codes, so take a dump first). Turn the program off, then:
--   DROP TABLE "ResellerAuditLog", "ResellerViewBonusClaim", "ResellerVideoSubmission",
--     "ResellerCode", "ResellerSettlement", "ResellerCodeBatch", "ResellerContract", "ResellerProfile";
--   DROP FUNCTION "reseller_audit_append_only"(), "reseller_contract_guard"(),
--     "reseller_settlement_guard"(), "reseller_code_guard"();

-- CreateTable
CREATE TABLE "ResellerProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "partnerHandle" TEXT NOT NULL,
    "nextCodeSequence" INTEGER NOT NULL DEFAULT 0,
    "fullLegalName" TEXT NOT NULL,
    "entityName" TEXT,
    "country" TEXT NOT NULL,
    "primaryChannelUrl" TEXT NOT NULL,
    "primaryPlatform" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "messagingChannel" TEXT NOT NULL,
    "messagingHandle" TEXT NOT NULL,
    "utmUrl" TEXT NOT NULL,
    "payoutMethod" TEXT NOT NULL,
    "payoutDetailsEncrypted" TEXT,
    "payoutDetailsUpdatedAt" TIMESTAMP(3),
    "taxDocStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "taxIdEncrypted" TEXT,
    "taxDocKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING_ONBOARDING',
    "complianceStrikes" INTEGER NOT NULL DEFAULT 0,
    "suspendedAt" TIMESTAMP(3),
    "suspensionReason" TEXT,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResellerContract" (
    "id" TEXT NOT NULL,
    "contractNumber" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "pricingMode" TEXT NOT NULL,
    "wholesalePriceUsd" DECIMAL(10,2) NOT NULL,
    "retailPriceUsd" DECIMAL(10,2) NOT NULL,
    "codeDurationDays" INTEGER NOT NULL,
    "initialBatchSize" INTEGER NOT NULL,
    "maxUnpaidCodes" INTEGER NOT NULL,
    "pendingCodeTtlDays" INTEGER NOT NULL,
    "remittanceSlaHours" INTEGER NOT NULL,
    "viewBonusRatePer1kUsd" DECIMAL(10,2) NOT NULL,
    "viewBonusCapUsd" DECIMAL(10,2) NOT NULL,
    "viewBonusWindowDays" INTEGER NOT NULL,
    "minGeoSharePct" DECIMAL(5,2) NOT NULL,
    "eligibleCountries" JSONB NOT NULL,
    "governingJurisdiction" TEXT NOT NULL,
    "localCourtVenue" TEXT NOT NULL,
    "agreementTemplateVersion" TEXT NOT NULL,
    "agreementLanguage" TEXT NOT NULL,
    "scheduleASha256" TEXT NOT NULL,
    "signerName" TEXT,
    "signerEmail" TEXT,
    "signedAt" TIMESTAMP(3),
    "signedDocumentKey" TEXT,
    "compProGrantedAt" TIMESTAMP(3),
    "compProRevokedAt" TIMESTAMP(3),
    "renewedFromContractId" TEXT,
    "addendumRef" TEXT,
    "activatedAt" TIMESTAMP(3),
    "activatedBy" TEXT,
    "terminationNoticeAt" TIMESTAMP(3),
    "terminationEffectiveAt" TIMESTAMP(3),
    "terminatingParty" TEXT,
    "terminatedAt" TIMESTAMP(3),
    "terminatedBy" TEXT,
    "terminationReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResellerCodeBatch" (
    "id" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "batchLabel" TEXT NOT NULL,
    "codeCount" INTEGER NOT NULL,
    "issuedBy" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResellerCodeBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResellerCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "sequenceLabel" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
    "durationDays" INTEGER NOT NULL,
    "pendingExpiresAt" TIMESTAMP(3) NOT NULL,
    "soldReportedAt" TIMESTAMP(3),
    "settlementId" TEXT,
    "settledWholesalePriceUsd" DECIMAL(10,2),
    "retailReferencePriceUsd" DECIMAL(10,2),
    "unlockedAt" TIMESTAMP(3),
    "unlockedBy" TEXT,
    "redeemedByUserId" TEXT,
    "redeemedAt" TIMESTAMP(3),
    "redeemerCountry" TEXT,
    "subscriptionId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,
    "revokeReason" TEXT,
    "expiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResellerSettlement" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "externalTransactionRef" TEXT,
    "codeCount" INTEGER NOT NULL,
    "unitWholesalePriceUsd" DECIMAL(10,2) NOT NULL,
    "totalAmountUsd" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "priceSource" TEXT NOT NULL,
    "priceResolvedAt" TIMESTAMP(3) NOT NULL,
    "overrideReason" TEXT,
    "overrideApprovedBy" TEXT,
    "addendumRef" TEXT,
    "amountReceivedUsd" DECIMAL(10,2),
    "receivedCurrency" TEXT,
    "receivedAmountMinor" INTEGER,
    "fxRateToUsd" DECIMAL(18,8),
    "providerFeeUsd" DECIMAL(10,2),
    "remittedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "needsReviewReason" TEXT,
    "proofSlipKey" TEXT,
    "proofSlipSha256" TEXT,
    "retentionPurgedAt" TIMESTAMP(3),
    "stripeCheckoutSessionId" TEXT,
    "stripePaymentIntentId" TEXT,
    "paidAt" TIMESTAMP(3),
    "verifiedBy" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "refundedAt" TIMESTAMP(3),
    "refundedBy" TEXT,
    "refundReason" TEXT,
    "refundNotes" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResellerVideoSubmission" (
    "id" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "captionText" TEXT,
    "draftUrl" TEXT,
    "publishedUrl" TEXT,
    "publishedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'DRAFT_SUBMITTED',
    "prePublishApproved" BOOLEAN NOT NULL DEFAULT false,
    "checkEducationalFraming" BOOLEAN NOT NULL DEFAULT false,
    "checkNoProfitGuarantee" BOOLEAN NOT NULL DEFAULT false,
    "checkNoExactSlCalls" BOOLEAN NOT NULL DEFAULT false,
    "checkNoFakeBalancesOrAi" BOOLEAN NOT NULL DEFAULT false,
    "checkCommercialDisclosed" BOOLEAN NOT NULL DEFAULT false,
    "checkAge18PlusTargeted" BOOLEAN NOT NULL DEFAULT false,
    "checkUtmLinkPlaced" BOOLEAN NOT NULL DEFAULT false,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "sparkAdsRequestedAt" TIMESTAMP(3),
    "sparkAdsAuthCodeEncrypted" TEXT,
    "sparkAdsExpiresAt" TIMESTAMP(3),
    "metaPartnershipCodeEncrypted" TEXT,
    "metaPartnershipExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerVideoSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResellerViewBonusClaim" (
    "id" TEXT NOT NULL,
    "videoSubmissionId" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "analyticsCapturedAt" TIMESTAMP(3) NOT NULL,
    "screenshotKey" TEXT,
    "screenshotSha256" TEXT NOT NULL,
    "retentionPurgedAt" TIMESTAMP(3),
    "reportedOrganicViews" INTEGER NOT NULL,
    "verifiedOrganicViews" INTEGER,
    "targetGeoSharePct" DECIMAL(5,2),
    "geoVerified" BOOLEAN NOT NULL DEFAULT false,
    "botCheckPassed" BOOLEAN NOT NULL DEFAULT false,
    "ratePer1kUsd" DECIMAL(10,2) NOT NULL,
    "capUsd" DECIMAL(10,2) NOT NULL,
    "calculatedBonusUsd" DECIMAL(10,2),
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "payoutDueAt" TIMESTAMP(3),
    "payoutMethod" TEXT,
    "payoutReference" TEXT,
    "paidAt" TIMESTAMP(3),
    "paidBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerViewBonusClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResellerAuditLog" (
    "id" TEXT NOT NULL,
    "resellerId" TEXT,
    "actorId" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" JSONB,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResellerAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResellerProfile_userId_key" ON "ResellerProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerProfile_partnerHandle_key" ON "ResellerProfile"("partnerHandle");

-- CreateIndex
CREATE INDEX "ResellerProfile_status_idx" ON "ResellerProfile"("status");

-- CreateIndex
CREATE INDEX "ResellerProfile_country_idx" ON "ResellerProfile"("country");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerContract_contractNumber_key" ON "ResellerContract"("contractNumber");

-- CreateIndex
CREATE INDEX "ResellerContract_resellerId_status_idx" ON "ResellerContract"("resellerId", "status");

-- CreateIndex
CREATE INDEX "ResellerContract_status_endDate_idx" ON "ResellerContract"("status", "endDate");

-- CreateIndex
CREATE INDEX "ResellerContract_status_terminationEffectiveAt_idx" ON "ResellerContract"("status", "terminationEffectiveAt");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerContract_id_resellerId_key" ON "ResellerContract"("id", "resellerId");

-- CreateIndex
CREATE INDEX "ResellerCodeBatch_resellerId_idx" ON "ResellerCodeBatch"("resellerId");

-- CreateIndex
CREATE INDEX "ResellerCodeBatch_contractId_idx" ON "ResellerCodeBatch"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerCode_code_key" ON "ResellerCode"("code");

-- CreateIndex
CREATE INDEX "ResellerCode_resellerId_status_idx" ON "ResellerCode"("resellerId", "status");

-- CreateIndex
CREATE INDEX "ResellerCode_contractId_status_idx" ON "ResellerCode"("contractId", "status");

-- CreateIndex
CREATE INDEX "ResellerCode_batchId_idx" ON "ResellerCode"("batchId");

-- CreateIndex
CREATE INDEX "ResellerCode_settlementId_idx" ON "ResellerCode"("settlementId");

-- CreateIndex
CREATE INDEX "ResellerCode_redeemedByUserId_idx" ON "ResellerCode"("redeemedByUserId");

-- CreateIndex
CREATE INDEX "ResellerCode_status_pendingExpiresAt_idx" ON "ResellerCode"("status", "pendingExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerCode_resellerId_sequenceLabel_key" ON "ResellerCode"("resellerId", "sequenceLabel");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerSettlement_reference_key" ON "ResellerSettlement"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerSettlement_stripeCheckoutSessionId_key" ON "ResellerSettlement"("stripeCheckoutSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerSettlement_stripePaymentIntentId_key" ON "ResellerSettlement"("stripePaymentIntentId");

-- CreateIndex
CREATE INDEX "ResellerSettlement_resellerId_status_idx" ON "ResellerSettlement"("resellerId", "status");

-- CreateIndex
CREATE INDEX "ResellerSettlement_contractId_idx" ON "ResellerSettlement"("contractId");

-- CreateIndex
CREATE INDEX "ResellerSettlement_status_paidAt_idx" ON "ResellerSettlement"("status", "paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "ResellerSettlement_id_unitWholesalePriceUsd_key" ON "ResellerSettlement"("id", "unitWholesalePriceUsd");

-- CreateIndex
CREATE INDEX "ResellerVideoSubmission_resellerId_status_idx" ON "ResellerVideoSubmission"("resellerId", "status");

-- CreateIndex
CREATE INDEX "ResellerVideoSubmission_contractId_idx" ON "ResellerVideoSubmission"("contractId");

-- CreateIndex
CREATE INDEX "ResellerVideoSubmission_publishedAt_idx" ON "ResellerVideoSubmission"("publishedAt");

-- CreateIndex
CREATE INDEX "ResellerViewBonusClaim_resellerId_status_idx" ON "ResellerViewBonusClaim"("resellerId", "status");

-- CreateIndex
CREATE INDEX "ResellerViewBonusClaim_status_payoutDueAt_idx" ON "ResellerViewBonusClaim"("status", "payoutDueAt");

-- CreateIndex
CREATE INDEX "ResellerAuditLog_resellerId_createdAt_idx" ON "ResellerAuditLog"("resellerId", "createdAt");

-- CreateIndex
CREATE INDEX "ResellerAuditLog_entityType_entityId_idx" ON "ResellerAuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "ResellerAuditLog_action_createdAt_idx" ON "ResellerAuditLog"("action", "createdAt");

-- AddForeignKey
ALTER TABLE "ResellerContract" ADD CONSTRAINT "ResellerContract_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerCodeBatch" ADD CONSTRAINT "ResellerCodeBatch_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerCodeBatch" ADD CONSTRAINT "ResellerCodeBatch_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ResellerContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerCode" ADD CONSTRAINT "ResellerCode_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerCode" ADD CONSTRAINT "ResellerCode_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ResellerContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerCode" ADD CONSTRAINT "ResellerCode_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ResellerCodeBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerCode" ADD CONSTRAINT "ResellerCode_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "ResellerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerSettlement" ADD CONSTRAINT "ResellerSettlement_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerSettlement" ADD CONSTRAINT "ResellerSettlement_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ResellerContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerVideoSubmission" ADD CONSTRAINT "ResellerVideoSubmission_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerVideoSubmission" ADD CONSTRAINT "ResellerVideoSubmission_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ResellerContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerViewBonusClaim" ADD CONSTRAINT "ResellerViewBonusClaim_videoSubmissionId_fkey" FOREIGN KEY ("videoSubmissionId") REFERENCES "ResellerVideoSubmission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerViewBonusClaim" ADD CONSTRAINT "ResellerViewBonusClaim_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerViewBonusClaim" ADD CONSTRAINT "ResellerViewBonusClaim_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "ResellerContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResellerAuditLog" ADD CONSTRAINT "ResellerAuditLog_resellerId_fkey" FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ═══ Hand-written part (Prisma cannot express it) ═══

-- Partial unique indexes: one ACTIVE and one SCHEDULED contract per reseller; a payment
-- reference, slip hash, claim and screenshot hash can be re-submitted once the earlier one was
-- REJECTED, but never used twice while it stands.
CREATE UNIQUE INDEX "ResellerContract_one_active_per_reseller_idx"
  ON "ResellerContract" ("resellerId") WHERE "status" = 'ACTIVE';

CREATE UNIQUE INDEX "ResellerContract_one_scheduled_per_reseller_idx"
  ON "ResellerContract" ("resellerId") WHERE "status" = 'SCHEDULED';

CREATE UNIQUE INDEX "ResellerSettlement_method_ref_unique_idx"
  ON "ResellerSettlement" ("paymentMethod", "externalTransactionRef")
  WHERE "externalTransactionRef" IS NOT NULL AND "status" <> 'REJECTED';

CREATE UNIQUE INDEX "ResellerSettlement_slip_sha_unique_idx"
  ON "ResellerSettlement" ("proofSlipSha256")
  WHERE "proofSlipSha256" IS NOT NULL AND "status" <> 'REJECTED';

CREATE UNIQUE INDEX "ResellerViewBonusClaim_one_active_per_video_idx"
  ON "ResellerViewBonusClaim" ("videoSubmissionId")
  WHERE "status" <> 'REJECTED';

CREATE UNIQUE INDEX "ResellerViewBonusClaim_screenshot_sha_unique_idx"
  ON "ResellerViewBonusClaim" ("screenshotSha256")
  WHERE "status" <> 'REJECTED';

CREATE UNIQUE INDEX "ResellerViewBonusClaim_payout_ref_unique_idx"
  ON "ResellerViewBonusClaim" ("payoutReference")
  WHERE "payoutReference" IS NOT NULL;

-- Composite foreign keys: a code's contract must belong to the code's reseller, and a code bound
-- to a settlement must carry that settlement's unit price (MATCH SIMPLE: not checked while the
-- code has no settlement).
ALTER TABLE "ResellerCode"
  ADD CONSTRAINT "ResellerCode_contract_reseller_fk"
  FOREIGN KEY ("contractId", "resellerId")
  REFERENCES "ResellerContract" ("id", "resellerId")
  ON DELETE RESTRICT;

ALTER TABLE "ResellerCode"
  ADD CONSTRAINT "ResellerCode_settlement_price_fk"
  FOREIGN KEY ("settlementId", "settledWholesalePriceUsd")
  REFERENCES "ResellerSettlement" ("id", "unitWholesalePriceUsd")
  ON DELETE RESTRICT;

-- Domain and status CHECK constraints.
ALTER TABLE "ResellerProfile"
  ADD CONSTRAINT "ResellerProfile_status_chk"
  CHECK ("status" IN ('PENDING_ONBOARDING', 'ACTIVE', 'SUSPENDED', 'TERMINATED')),
  ADD CONSTRAINT "ResellerProfile_handle_chk"
  CHECK ("partnerHandle" ~ '^[A-Z0-9]{2,12}$');

ALTER TABLE "ResellerContract"
  ADD CONSTRAINT "ResellerContract_status_chk"
  CHECK ("status" IN ('DRAFT', 'ACTIVE', 'SCHEDULED', 'EXPIRED', 'TERMINATED_CONVENIENCE', 'TERMINATED_BREACH')),
  ADD CONSTRAINT "ResellerContract_pricing_mode_chk"
  CHECK ("pricingMode" = 'CONTRACT_LOCKED'),
  ADD CONSTRAINT "ResellerContract_end_after_start_chk"
  CHECK ("endDate" > "startDate"),
  ADD CONSTRAINT "ResellerContract_prices_chk"
  CHECK ("wholesalePriceUsd" > 0 AND "wholesalePriceUsd" <= "retailPriceUsd"),
  ADD CONSTRAINT "ResellerContract_bounds_chk"
  CHECK (
    "codeDurationDays" BETWEEN 1 AND 365
    AND "initialBatchSize" BETWEEN 5 AND 10
    AND "maxUnpaidCodes" BETWEEN 5 AND 50
    AND "maxUnpaidCodes" >= "initialBatchSize"
    AND "pendingCodeTtlDays" BETWEEN 14 AND 365
    AND "remittanceSlaHours" BETWEEN 1 AND 168
    AND "viewBonusRatePer1kUsd" >= 0
    AND "viewBonusCapUsd" >= 0
    AND "viewBonusWindowDays" BETWEEN 1 AND 90
    AND "minGeoSharePct" BETWEEN 50.00 AND 100.00
  ),
  ADD CONSTRAINT "ResellerContract_active_signed_chk"
  CHECK (
    "status" NOT IN ('ACTIVE', 'SCHEDULED')
    OR ("signedAt" IS NOT NULL AND "signedDocumentKey" IS NOT NULL)
  ),
  ADD CONSTRAINT "ResellerContract_termination_notice_chk"
  CHECK (
    ("terminationNoticeAt" IS NULL AND "terminationEffectiveAt" IS NULL)
    OR ("terminationNoticeAt" IS NOT NULL AND "terminationEffectiveAt" IS NOT NULL)
  ),
  ADD CONSTRAINT "ResellerContract_convenience_notice_chk"
  CHECK (
    "status" <> 'TERMINATED_CONVENIENCE'
    OR (
      "terminationNoticeAt" IS NOT NULL
      AND "terminationEffectiveAt" IS NOT NULL
      AND "terminationEffectiveAt" >= "terminationNoticeAt" + INTERVAL '7 days'
    )
  ),
  ADD CONSTRAINT "ResellerContract_breach_reason_chk"
  CHECK (
    "status" <> 'TERMINATED_BREACH'
    OR ("terminationReason" IS NOT NULL AND "terminatedBy" IS NOT NULL)
  );

ALTER TABLE "ResellerCode"
  ADD CONSTRAINT "ResellerCode_status_chk"
  CHECK ("status" IN ('PENDING_PAYMENT', 'ACTIVE', 'REDEEMED', 'REVOKED', 'EXPIRED')),
  ADD CONSTRAINT "ResellerCode_duration_chk"
  CHECK ("durationDays" BETWEEN 1 AND 365),
  ADD CONSTRAINT "ResellerCode_format_chk"
  CHECK ("code" ~ '^DAVIN-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}$'),
  ADD CONSTRAINT "ResellerCode_active_requires_settlement_chk"
  CHECK (
    "status" NOT IN ('ACTIVE', 'REDEEMED')
    OR ("settlementId" IS NOT NULL AND "settledWholesalePriceUsd" IS NOT NULL AND "unlockedAt" IS NOT NULL)
  ),
  ADD CONSTRAINT "ResellerCode_redeemed_fields_chk"
  CHECK (
    "status" <> 'REDEEMED'
    OR ("redeemedByUserId" IS NOT NULL AND "redeemedAt" IS NOT NULL)
  );

ALTER TABLE "ResellerSettlement"
  ADD CONSTRAINT "ResellerSettlement_status_chk"
  CHECK ("status" IN ('PENDING_VERIFICATION', 'CONFIRMED', 'REJECTED', 'REFUNDED', 'NEEDS_REVIEW')),
  ADD CONSTRAINT "ResellerSettlement_method_chk"
  CHECK ("paymentMethod" IN ('SKRILL', 'WISE', 'STRIPE_CHECKOUT')),
  ADD CONSTRAINT "ResellerSettlement_positive_totals_chk"
  CHECK (
    "codeCount" > 0
    AND "unitWholesalePriceUsd" > 0
    AND "totalAmountUsd" = ("codeCount" * "unitWholesalePriceUsd")
  ),
  ADD CONSTRAINT "ResellerSettlement_confirmed_reconciled_chk"
  CHECK (
    "status" <> 'CONFIRMED'
    OR (
      "amountReceivedUsd" IS NOT NULL
      AND "amountReceivedUsd" >= "totalAmountUsd"
      AND "paidAt" IS NOT NULL
      AND "verifiedBy" IS NOT NULL
      AND ("externalTransactionRef" IS NOT NULL OR "proofSlipSha256" IS NOT NULL OR "stripeCheckoutSessionId" IS NOT NULL)
    )
  ),
  ADD CONSTRAINT "ResellerSettlement_override_chk"
  CHECK (
    "priceSource" <> 'ADDENDUM_OVERRIDE'
    OR ("overrideReason" IS NOT NULL AND "overrideApprovedBy" IS NOT NULL AND "addendumRef" IS NOT NULL)
  );

ALTER TABLE "ResellerVideoSubmission"
  ADD CONSTRAINT "ResellerVideoSubmission_status_chk"
  CHECK ("status" IN ('DRAFT_SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'REJECTED', 'COMPLIANCE_STRIKE')),
  ADD CONSTRAINT "ResellerVideoSubmission_published_approved_chk"
  CHECK (
    "publishedAt" IS NULL
    OR ("prePublishApproved" = true AND "reviewedAt" IS NOT NULL AND "publishedAt" >= "reviewedAt")
  );

ALTER TABLE "ResellerViewBonusClaim"
  ADD CONSTRAINT "ResellerViewBonusClaim_status_chk"
  CHECK ("status" IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PAID', 'REJECTED')),
  ADD CONSTRAINT "ResellerViewBonusClaim_cap_chk"
  CHECK ("calculatedBonusUsd" IS NULL OR ("calculatedBonusUsd" >= 0 AND "calculatedBonusUsd" <= "capUsd")),
  ADD CONSTRAINT "ResellerViewBonusClaim_paid_chk"
  CHECK ("status" <> 'PAID' OR ("paidAt" IS NOT NULL AND "payoutReference" IS NOT NULL));

-- Append-only audit log: refuses UPDATE, DELETE and TRUNCATE. The one change it lets through is
-- the ON DELETE SET NULL of "resellerId" (every other column identical).
CREATE FUNCTION "reseller_audit_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD."resellerId" IS NOT NULL
           AND NEW."resellerId" IS NULL
           AND (to_jsonb(NEW) - 'resellerId') = (to_jsonb(OLD) - 'resellerId') THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'ResellerAuditLog is append-only: % refused', TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "reseller_audit_append_only_rows"
    BEFORE UPDATE OR DELETE ON "ResellerAuditLog"
    FOR EACH ROW EXECUTE FUNCTION "reseller_audit_append_only"();

CREATE TRIGGER "reseller_audit_no_truncate"
    BEFORE TRUNCATE ON "ResellerAuditLog"
    FOR EACH STATEMENT EXECUTE FUNCTION "reseller_audit_append_only"();

-- Contract: every Schedule A term and the signature are sealed once the row leaves DRAFT, and
-- the status moves only along legal edges.
CREATE FUNCTION "reseller_contract_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."status" <> 'DRAFT' THEN
        IF NEW."resellerId" IS DISTINCT FROM OLD."resellerId"
           OR NEW."startDate" IS DISTINCT FROM OLD."startDate"
           OR NEW."endDate" IS DISTINCT FROM OLD."endDate"
           OR NEW."pricingMode" IS DISTINCT FROM OLD."pricingMode"
           OR NEW."wholesalePriceUsd" IS DISTINCT FROM OLD."wholesalePriceUsd"
           OR NEW."retailPriceUsd" IS DISTINCT FROM OLD."retailPriceUsd"
           OR NEW."codeDurationDays" IS DISTINCT FROM OLD."codeDurationDays"
           OR NEW."initialBatchSize" IS DISTINCT FROM OLD."initialBatchSize"
           OR NEW."maxUnpaidCodes" IS DISTINCT FROM OLD."maxUnpaidCodes"
           OR NEW."pendingCodeTtlDays" IS DISTINCT FROM OLD."pendingCodeTtlDays"
           OR NEW."remittanceSlaHours" IS DISTINCT FROM OLD."remittanceSlaHours"
           OR NEW."viewBonusRatePer1kUsd" IS DISTINCT FROM OLD."viewBonusRatePer1kUsd"
           OR NEW."viewBonusCapUsd" IS DISTINCT FROM OLD."viewBonusCapUsd"
           OR NEW."viewBonusWindowDays" IS DISTINCT FROM OLD."viewBonusWindowDays"
           OR NEW."minGeoSharePct" IS DISTINCT FROM OLD."minGeoSharePct"
           OR NEW."eligibleCountries" IS DISTINCT FROM OLD."eligibleCountries"
           OR NEW."agreementTemplateVersion" IS DISTINCT FROM OLD."agreementTemplateVersion"
           OR NEW."agreementLanguage" IS DISTINCT FROM OLD."agreementLanguage"
           OR NEW."scheduleASha256" IS DISTINCT FROM OLD."scheduleASha256"
           OR NEW."signedAt" IS DISTINCT FROM OLD."signedAt"
           OR NEW."signedDocumentKey" IS DISTINCT FROM OLD."signedDocumentKey" THEN
            RAISE EXCEPTION 'ResellerContract: UPDATE of sealed term after DRAFT is refused (%)', OLD."id"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    IF OLD."status" <> NEW."status" THEN
        IF NOT (
            (OLD."status" = 'DRAFT' AND NEW."status" IN ('ACTIVE', 'SCHEDULED'))
            OR (OLD."status" = 'SCHEDULED' AND NEW."status" IN ('ACTIVE', 'TERMINATED_CONVENIENCE', 'TERMINATED_BREACH'))
            OR (OLD."status" = 'ACTIVE' AND NEW."status" IN ('EXPIRED', 'TERMINATED_CONVENIENCE', 'TERMINATED_BREACH'))
        ) THEN
            RAISE EXCEPTION 'ResellerContract: invalid transition % -> %', OLD."status", NEW."status"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "reseller_contract_guard_rows"
    BEFORE UPDATE ON "ResellerContract"
    FOR EACH ROW EXECUTE FUNCTION "reseller_contract_guard"();

-- Settlement: the price stamp is sealed from creation, verification is sealed once set, and the
-- status moves only along legal edges.
CREATE FUNCTION "reseller_settlement_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."reference" IS DISTINCT FROM OLD."reference"
       OR NEW."resellerId" IS DISTINCT FROM OLD."resellerId"
       OR NEW."contractId" IS DISTINCT FROM OLD."contractId"
       OR NEW."codeCount" IS DISTINCT FROM OLD."codeCount"
       OR NEW."unitWholesalePriceUsd" IS DISTINCT FROM OLD."unitWholesalePriceUsd"
       OR NEW."totalAmountUsd" IS DISTINCT FROM OLD."totalAmountUsd"
       OR NEW."priceSource" IS DISTINCT FROM OLD."priceSource"
       OR NEW."priceResolvedAt" IS DISTINCT FROM OLD."priceResolvedAt"
       OR (OLD."verifiedAt" IS NOT NULL AND NEW."verifiedAt" IS DISTINCT FROM OLD."verifiedAt")
       OR (OLD."verifiedBy" IS NOT NULL AND NEW."verifiedBy" IS DISTINCT FROM OLD."verifiedBy") THEN
        RAISE EXCEPTION 'ResellerSettlement: UPDATE of sealed financial column refused (%)', OLD."id"
            USING ERRCODE = 'restrict_violation';
    END IF;
    IF OLD."status" <> NEW."status" THEN
        IF NOT (
            (OLD."status" = 'PENDING_VERIFICATION' AND NEW."status" IN ('CONFIRMED', 'REJECTED', 'NEEDS_REVIEW'))
            OR (OLD."status" = 'NEEDS_REVIEW' AND NEW."status" IN ('CONFIRMED', 'REJECTED'))
            OR (OLD."status" = 'CONFIRMED' AND NEW."status" = 'REFUNDED')
        ) THEN
            RAISE EXCEPTION 'ResellerSettlement: invalid transition % -> %', OLD."status", NEW."status"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "reseller_settlement_guard_rows"
    BEFORE UPDATE ON "ResellerSettlement"
    FOR EACH ROW EXECUTE FUNCTION "reseller_settlement_guard"();

-- Code: born PENDING_PAYMENT only; identity columns, the unlock stamp and the redemption are
-- sealed; PENDING_PAYMENT -> ACTIVE needs a CONFIRMED settlement of the same reseller, contract
-- and unit price; the status moves only along legal edges.
CREATE FUNCTION "reseller_code_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."status" <> 'PENDING_PAYMENT' THEN
            RAISE EXCEPTION 'ResellerCode: new rows must start in PENDING_PAYMENT (got %)', NEW."status"
                USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."code" IS DISTINCT FROM OLD."code"
       OR NEW."sequenceLabel" IS DISTINCT FROM OLD."sequenceLabel"
       OR NEW."durationDays" IS DISTINCT FROM OLD."durationDays"
       OR NEW."resellerId" IS DISTINCT FROM OLD."resellerId"
       OR NEW."contractId" IS DISTINCT FROM OLD."contractId"
       OR NEW."batchId" IS DISTINCT FROM OLD."batchId"
       OR (OLD."status" IN ('ACTIVE', 'REDEEMED') AND (
            NEW."settlementId" IS DISTINCT FROM OLD."settlementId"
            OR NEW."settledWholesalePriceUsd" IS DISTINCT FROM OLD."settledWholesalePriceUsd"
            OR NEW."unlockedAt" IS DISTINCT FROM OLD."unlockedAt"
       ))
       OR (OLD."status" = 'REDEEMED' AND (
            NEW."redeemedByUserId" IS DISTINCT FROM OLD."redeemedByUserId"
            OR NEW."redeemedAt" IS DISTINCT FROM OLD."redeemedAt"
       )) THEN
        RAISE EXCEPTION 'ResellerCode: UPDATE of sealed column refused (%)', OLD."id"
            USING ERRCODE = 'restrict_violation';
    END IF;

    IF OLD."status" = 'PENDING_PAYMENT' AND NEW."status" = 'ACTIVE' THEN
        IF NOT EXISTS (
            SELECT 1 FROM "ResellerSettlement" s
            WHERE s."id" = NEW."settlementId"
              AND s."status" = 'CONFIRMED'
              AND s."unitWholesalePriceUsd" = NEW."settledWholesalePriceUsd"
              AND s."resellerId" = NEW."resellerId"
              AND s."contractId" = NEW."contractId"
        ) THEN
            RAISE EXCEPTION 'ResellerCode: cannot unlock to ACTIVE without a CONFIRMED matching ResellerSettlement (%)', OLD."id"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;

    IF OLD."status" <> NEW."status" THEN
        IF NOT (
            (OLD."status" = 'PENDING_PAYMENT' AND NEW."status" IN ('ACTIVE', 'REVOKED', 'EXPIRED'))
            OR (OLD."status" = 'ACTIVE' AND NEW."status" IN ('REDEEMED', 'REVOKED'))
        ) THEN
            RAISE EXCEPTION 'ResellerCode: invalid transition % -> %', OLD."status", NEW."status"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "reseller_code_guard_rows"
    BEFORE INSERT OR UPDATE ON "ResellerCode"
    FOR EACH ROW EXECUTE FUNCTION "reseller_code_guard"();
