-- Remittance Agent (Milestone 1a), part 1 of 3: sixteen tables for local agents who collect one
-- 30-day PRO pass in the customer's own currency against a balance they funded in advance.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it adds (sixteen new tables; no existing table is touched, no row is rewritten, and there is
-- NO foreign key to "User", "Subscription" or "Payment"): country config and queue, agent, rail
-- account, wallet, ledger, top-up, withdrawal, order, payment proof, slip fingerprint, appeal, credit
-- review, treasury ledger, audit log and upload intent.
--   Statuses and types are TEXT with named CHECK constraints (no PostgreSQL enum type). No money,
--   price, fee, rate, cap or time-limit column has a DEFAULT: every figure is copied in.
--   Prisma cannot express what follows the generated tables, so it is plain SQL here: the CHECK
--   constraints, 6 unique indexes that are partial or on an expression, and 4 guard functions with 6
--   triggers (append-only ledger and audit log, sealed order quote, sealed top-up).
--
-- "railCode" has no CHECK on purpose: the rails of a country live in its "railRulesJson" and change
-- without a migration.
--
-- Rollout order: apply this migration FIRST, then part 2 (20270102010000_grant_money_svc_remittance)
-- and part 3 (20270102020000_seed_remittance_defaults), then merge. Nothing reads or writes these
-- tables yet, and the program stays off: SystemConfig `remittance_program_enabled` is absent = false.
-- Apply this single file with:
--   npx prisma db execute --file prisma/migrations/20270102000000_add_remittance_tables/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20270102000000_add_remittance_tables --config prisma.production.config.ts
-- Never a bare `prisma migrate deploy`: it also applies migrations that are held on purpose.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the tables are absent:
--   SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'Remittance%';  -- expect ZERO rows
--
-- Rollback (safe while no remittance data exists; afterwards these tables are the only record of
-- agents' balances and customers' payments, so take a dump first). Turn the program off, then:
--   DROP TABLE "RemittanceProofUploadIntent", "RemittanceAuditLog", "RemittanceTreasuryLedgerEntry",
--     "RemittanceAgentCreditReview", "RemittanceDisputeAppeal", "RemittanceSlipFingerprint",
--     "RemittancePaymentProof", "RemittanceLedgerEntry", "RemittanceOrder", "RemittanceAgentWithdrawal",
--     "RemittanceAgentTopup", "RemittanceAgentWallet", "RemittanceAgentRailAccount", "RemittanceAgent",
--     "RemittanceCountryQueue", "RemittanceCountryConfig";
--   DROP FUNCTION "remittance_ledger_append_only"(), "remittance_audit_append_only"(),
--     "remittance_order_guard"(), "remittance_topup_guard"();

-- CreateTable
CREATE TABLE "RemittanceCountryConfig" (
    "countryCode" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "currencyCode" TEXT NOT NULL,
    "fxRiskTier" TEXT NOT NULL,
    "fxBufferPct" DECIMAL(6,4) NOT NULL,
    "allowedSettlementRails" TEXT[],
    "thailandRoutingMode" TEXT,
    "agentFeePctOverride" DECIMAL(6,4),
    "maxDeficitCapUsd" DECIMAL(12,2) NOT NULL,
    "minTopupBatchUsd" DECIMAL(12,2) NOT NULL,
    "paymentTtlMinutes" INTEGER NOT NULL,
    "slaOperatingSeconds" INTEGER NOT NULL,
    "urgentGraceSeconds" INTEGER NOT NULL,
    "appealWindowBusDays" INTEGER NOT NULL,
    "requiresUniqueCode" BOOLEAN NOT NULL DEFAULT false,
    "newPayeeAffinityDays" INTEGER NOT NULL,
    "railRulesJson" JSONB NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceCountryConfig_pkey" PRIMARY KEY ("countryCode")
);

-- CreateTable
CREATE TABLE "RemittanceCountryQueue" (
    "countryCode" TEXT NOT NULL,
    "minHealthyAgents" INTEGER NOT NULL,
    "totalAssignedCount" BIGINT NOT NULL DEFAULT 0,
    "totalConfirmedVolumeUsd" DECIMAL(16,2) NOT NULL,
    "lastAssignedAgentId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceCountryQueue_pkey" PRIMARY KEY ("countryCode")
);

-- CreateTable
CREATE TABLE "RemittanceAgent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "agentHandle" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "entityName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'APPLICANT',
    "creditTier" TEXT NOT NULL,
    "staticScore" INTEGER NOT NULL,
    "dynamicScore" INTEGER NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "acceptsOffHours" BOOLEAN NOT NULL DEFAULT false,
    "slaPaused" BOOLEAN NOT NULL DEFAULT false,
    "adminPaused" BOOLEAN NOT NULL DEFAULT false,
    "timezone" TEXT NOT NULL,
    "operatingHoursJson" JSONB NOT NULL,
    "holidaysJson" JSONB NOT NULL,
    "maxConcurrentTickets" INTEGER NOT NULL,
    "hardCapPendingUsdt" DECIMAL(18,6) NOT NULL,
    "replenishThresholdUsdt" DECIMAL(18,6) NOT NULL,
    "fairnessWeight" DECIMAL(5,2) NOT NULL DEFAULT 1,
    "fairnessDeficitUsd" DECIMAL(14,2) NOT NULL,
    "lastAssignedAt" TIMESTAMP(3),
    "completedVolumeUsd30d" DECIMAL(14,2) NOT NULL,
    "clawbackHoldDays" INTEGER NOT NULL,
    "terminationNoticeAt" TIMESTAMP(3),
    "terminationEffectiveAt" TIMESTAMP(3),
    "agreementTemplateVersion" TEXT NOT NULL,
    "agreementLang" TEXT NOT NULL,
    "agreementPdfR2Key" TEXT,
    "agreementSha256" TEXT,
    "signedAt" TIMESTAMP(3),
    "kycDetailsEncrypted" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceAgent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceAgentRailAccount" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "railCode" TEXT NOT NULL,
    "bankOrWalletName" TEXT NOT NULL,
    "holderNameLegal" TEXT NOT NULL,
    "accountIdentifierEncrypted" TEXT NOT NULL,
    "displayLabelMasked" TEXT NOT NULL,
    "extraMetaEncrypted" TEXT,
    "kycTierLabel" TEXT,
    "accountAgeMonths" INTEGER,
    "dailyReceiveLimitLocal" DECIMAL(16,2),
    "monthlyReceiveLimitLocal" DECIMAL(16,2),
    "usedTodayLocal" DECIMAL(16,2) NOT NULL,
    "usedMonthLocal" DECIMAL(16,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "microTestVerifiedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceAgentRailAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceAgentWallet" (
    "agentId" TEXT NOT NULL,
    "lockedDepositUsdt" DECIMAL(18,6) NOT NULL,
    "availableFloatUsdt" DECIMAL(18,6) NOT NULL,
    "pendingReservedUsdt" DECIMAL(18,6) NOT NULL,
    "unpaidCommissionMemoUsd" DECIMAL(14,2) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "lastReconciledAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceAgentWallet_pkey" PRIMARY KEY ("agentId")
);

-- CreateTable
CREATE TABLE "RemittanceLedgerEntry" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "entryType" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "deltaUsdt" DECIMAL(18,6) NOT NULL,
    "balanceAfterUsdt" DECIMAL(18,6) NOT NULL,
    "orderId" TEXT,
    "topupId" TEXT,
    "withdrawalId" TEXT,
    "reversalOfEntryId" TEXT,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "reason" TEXT,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemittanceLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceAgentTopup" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "batchReference" TEXT NOT NULL,
    "rail" TEXT NOT NULL,
    "network" TEXT,
    "txHashOrProviderRef" TEXT NOT NULL,
    "sourceAddressOrAccount" TEXT,
    "destinationAddressOrRef" TEXT NOT NULL,
    "expectedUsdValue" DECIMAL(14,2) NOT NULL,
    "localAmountSent" DECIMAL(16,2),
    "localCurrency" TEXT,
    "appliedFxRate" DECIMAL(18,8),
    "transferFeeUsd" DECIMAL(12,2) NOT NULL,
    "netReceivedUsdt" DECIMAL(18,6),
    "varianceUsd" DECIMAL(14,2),
    "allocatedToLockedUsdt" DECIMAL(18,6) NOT NULL,
    "allocatedToFloatUsdt" DECIMAL(18,6) NOT NULL,
    "confirmations" INTEGER,
    "kytStatus" TEXT NOT NULL,
    "invoiceR2Key" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "verifiedBy" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceAgentTopup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceAgentWithdrawal" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "bucketSource" TEXT NOT NULL,
    "requestedUsdt" DECIMAL(18,6) NOT NULL,
    "feeUsdt" DECIMAL(18,6) NOT NULL,
    "netSentUsdt" DECIMAL(18,6),
    "rail" TEXT NOT NULL,
    "network" TEXT,
    "destinationEncrypted" TEXT NOT NULL,
    "clawbackHoldUntil" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "txHashOrRef" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceAgentWithdrawal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceOrder" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "entrySource" TEXT NOT NULL,
    "planType" TEXT NOT NULL,
    "subscriptionDurationDays" INTEGER NOT NULL,
    "retailPriceUsd" DECIMAL(10,2) NOT NULL,
    "remittanceFeePctSnapshot" DECIMAL(6,4) NOT NULL,
    "agentSettlementDebitUsdt" DECIMAL(18,6) NOT NULL,
    "localCurrency" TEXT NOT NULL,
    "localAmountQuoted" DECIMAL(16,2) NOT NULL,
    "actualReceivedLocal" DECIMAL(16,2),
    "uniqueCodeOffset" INTEGER,
    "fxRate" DECIMAL(18,8) NOT NULL,
    "fxAsOf" TIMESTAMP(3) NOT NULL,
    "fxBufferPctSnapshot" DECIMAL(6,4) NOT NULL,
    "assignedAgentId" TEXT NOT NULL,
    "assignedRailAccountId" TEXT NOT NULL,
    "queueShareSnapshotJson" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "reserveState" TEXT NOT NULL,
    "paymentExpiresAt" TIMESTAMP(3) NOT NULL,
    "proofUploadedAt" TIMESTAMP(3),
    "slaDeadlineAt" TIMESTAMP(3),
    "slaPausedAt" TIMESTAMP(3),
    "slaPausedSeconds" INTEGER NOT NULL DEFAULT 0,
    "pendingClearingUntil" TIMESTAMP(3),
    "urgentEscalatedAt" TIMESTAMP(3),
    "confirmedByType" TEXT,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "provisionalUntil" TIMESTAMP(3),
    "appealDeadlineAt" TIMESTAMP(3),
    "subscriptionPrevExpiresAt" TIMESTAMP(3),
    "subscriptionGrantedExpiresAt" TIMESTAMP(3),
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittancePaymentProof" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "uploaderUserId" TEXT NOT NULL,
    "r2Key" TEXT,
    "mimeType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "sha256Hash" TEXT NOT NULL,
    "phash" TEXT,
    "dhash" TEXT,
    "countryCode" TEXT NOT NULL,
    "railCode" TEXT NOT NULL,
    "referenceIdRaw" TEXT NOT NULL,
    "referenceIdNormalized" TEXT NOT NULL,
    "declaredPaidAt" TIMESTAMP(3) NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "isLateProof" BOOLEAN NOT NULL DEFAULT false,
    "isDuplicateSuspect" BOOLEAN NOT NULL DEFAULT false,
    "matchedDuplicateProofId" TEXT,
    "ocrResultJson" JSONB,
    "forensicFlagsJson" JSONB,
    "officialVerifyJson" JSONB,
    "riskScore" INTEGER,
    "riskTier" TEXT,
    "verifiedStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittancePaymentProof_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceSlipFingerprint" (
    "id" TEXT NOT NULL,
    "proofId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "bankAppCode" TEXT,
    "sha256Hash" TEXT NOT NULL,
    "phash" TEXT,
    "dhash" TEXT,
    "refIdHash" TEXT NOT NULL,
    "ocrAmountMatch" BOOLEAN,
    "forensicFlagsJson" JSONB,
    "layoutProfileJson" JSONB,
    "uiTemplateVersion" TEXT,
    "verdictLabel" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceSlipFingerprint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceDisputeAppeal" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "raisedByRole" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "notes" TEXT,
    "evidenceR2Key" TEXT,
    "evidenceType" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolutionSummary" TEXT,
    "resolvedByAdminId" TEXT,
    "reversalLedgerEntryIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rollbackOutcome" TEXT NOT NULL DEFAULT 'NONE',
    "banHandoffStatus" TEXT NOT NULL DEFAULT 'NONE',
    "userBanCaseId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemittanceDisputeAppeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceAgentCreditReview" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "reviewType" TEXT NOT NULL,
    "staticScore" INTEGER,
    "dynamicScore" INTEGER,
    "scoreBreakdownJson" JSONB NOT NULL,
    "creditBureauName" TEXT,
    "bureauRefHash" TEXT,
    "videoCallCompletedAt" TIMESTAMP(3),
    "kycDocsR2Prefix" TEXT,
    "kycDeleteAfter" TIMESTAMP(3),
    "decision" TEXT NOT NULL,
    "reviewerAdminId" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemittanceAgentCreditReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceTreasuryLedgerEntry" (
    "id" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "rail" TEXT NOT NULL,
    "network" TEXT,
    "asset" TEXT NOT NULL,
    "amount" DECIMAL(20,8) NOT NULL,
    "fee" DECIMAL(20,8),
    "txHashOrRef" TEXT NOT NULL,
    "valueThb" DECIMAL(14,2),
    "valueUsd" DECIMAL(14,2),
    "txDateUtc" TIMESTAMP(3) NOT NULL,
    "matchStatus" TEXT NOT NULL,
    "matchedTopupId" TEXT,
    "matchedWithdrawalId" TEXT,
    "importBatchId" TEXT,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemittanceTreasuryLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceAuditLog" (
    "id" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "stepUpJtiHash" TEXT,
    "ipAddress" TEXT,
    "reason" TEXT,
    "beforeJson" JSONB,
    "afterJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemittanceAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceProofUploadIntent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "uploaderUserId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "declaredBytes" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemittanceProofUploadIntent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RemittanceAgent_userId_key" ON "RemittanceAgent"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "RemittanceAgent_agentHandle_key" ON "RemittanceAgent"("agentHandle");

-- CreateIndex
CREATE INDEX "RemittanceAgent_countryCode_status_isOnline_idx" ON "RemittanceAgent"("countryCode", "status", "isOnline");

-- CreateIndex
CREATE INDEX "RemittanceAgentRailAccount_agentId_countryCode_status_idx" ON "RemittanceAgentRailAccount"("agentId", "countryCode", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RemittanceLedgerEntry_idempotencyKey_key" ON "RemittanceLedgerEntry"("idempotencyKey");

-- CreateIndex
CREATE INDEX "RemittanceLedgerEntry_agentId_createdAt_idx" ON "RemittanceLedgerEntry"("agentId", "createdAt");

-- CreateIndex
CREATE INDEX "RemittanceLedgerEntry_orderId_idx" ON "RemittanceLedgerEntry"("orderId");

-- CreateIndex
CREATE INDEX "RemittanceLedgerEntry_topupId_idx" ON "RemittanceLedgerEntry"("topupId");

-- CreateIndex
CREATE INDEX "RemittanceLedgerEntry_withdrawalId_idx" ON "RemittanceLedgerEntry"("withdrawalId");

-- CreateIndex
CREATE UNIQUE INDEX "RemittanceAgentTopup_batchReference_key" ON "RemittanceAgentTopup"("batchReference");

-- CreateIndex
CREATE INDEX "RemittanceAgentTopup_agentId_status_idx" ON "RemittanceAgentTopup"("agentId", "status");

-- CreateIndex
CREATE INDEX "RemittanceAgentTopup_status_createdAt_idx" ON "RemittanceAgentTopup"("status", "createdAt");

-- CreateIndex
CREATE INDEX "RemittanceAgentWithdrawal_agentId_status_idx" ON "RemittanceAgentWithdrawal"("agentId", "status");

-- CreateIndex
CREATE INDEX "RemittanceAgentWithdrawal_status_createdAt_idx" ON "RemittanceAgentWithdrawal"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RemittanceOrder_reference_key" ON "RemittanceOrder"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "RemittanceOrder_idempotencyKey_key" ON "RemittanceOrder"("idempotencyKey");

-- CreateIndex
CREATE INDEX "RemittanceOrder_status_paymentExpiresAt_idx" ON "RemittanceOrder"("status", "paymentExpiresAt");

-- CreateIndex
CREATE INDEX "RemittanceOrder_status_slaDeadlineAt_idx" ON "RemittanceOrder"("status", "slaDeadlineAt");

-- CreateIndex
CREATE INDEX "RemittanceOrder_assignedAgentId_status_idx" ON "RemittanceOrder"("assignedAgentId", "status");

-- CreateIndex
CREATE INDEX "RemittanceOrder_userId_createdAt_idx" ON "RemittanceOrder"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "RemittancePaymentProof_orderId_idx" ON "RemittancePaymentProof"("orderId");

-- CreateIndex
CREATE INDEX "RemittancePaymentProof_sha256Hash_idx" ON "RemittancePaymentProof"("sha256Hash");

-- CreateIndex
CREATE UNIQUE INDEX "RemittanceSlipFingerprint_proofId_key" ON "RemittanceSlipFingerprint"("proofId");

-- CreateIndex
CREATE INDEX "RemittanceSlipFingerprint_sha256Hash_idx" ON "RemittanceSlipFingerprint"("sha256Hash");

-- CreateIndex
CREATE INDEX "RemittanceSlipFingerprint_verdictLabel_countryCode_idx" ON "RemittanceSlipFingerprint"("verdictLabel", "countryCode");

-- CreateIndex
CREATE INDEX "RemittanceDisputeAppeal_orderId_idx" ON "RemittanceDisputeAppeal"("orderId");

-- CreateIndex
CREATE INDEX "RemittanceDisputeAppeal_agentId_status_idx" ON "RemittanceDisputeAppeal"("agentId", "status");

-- CreateIndex
CREATE INDEX "RemittanceDisputeAppeal_status_createdAt_idx" ON "RemittanceDisputeAppeal"("status", "createdAt");

-- CreateIndex
CREATE INDEX "RemittanceDisputeAppeal_banHandoffStatus_idx" ON "RemittanceDisputeAppeal"("banHandoffStatus");

-- CreateIndex
CREATE INDEX "RemittanceAgentCreditReview_agentId_createdAt_idx" ON "RemittanceAgentCreditReview"("agentId", "createdAt");

-- CreateIndex
CREATE INDEX "RemittanceTreasuryLedgerEntry_matchStatus_txDateUtc_idx" ON "RemittanceTreasuryLedgerEntry"("matchStatus", "txDateUtc");

-- CreateIndex
CREATE INDEX "RemittanceTreasuryLedgerEntry_importBatchId_idx" ON "RemittanceTreasuryLedgerEntry"("importBatchId");

-- CreateIndex
CREATE INDEX "RemittanceAuditLog_entityType_entityId_idx" ON "RemittanceAuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "RemittanceAuditLog_createdAt_idx" ON "RemittanceAuditLog"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RemittanceProofUploadIntent_objectKey_key" ON "RemittanceProofUploadIntent"("objectKey");

-- CreateIndex
CREATE INDEX "RemittanceProofUploadIntent_orderId_createdAt_idx" ON "RemittanceProofUploadIntent"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "RemittanceProofUploadIntent_consumedAt_createdAt_idx" ON "RemittanceProofUploadIntent"("consumedAt", "createdAt");

-- AddForeignKey
ALTER TABLE "RemittanceCountryQueue" ADD CONSTRAINT "RemittanceCountryQueue_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "RemittanceCountryConfig"("countryCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceAgent" ADD CONSTRAINT "RemittanceAgent_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "RemittanceCountryConfig"("countryCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceAgentRailAccount" ADD CONSTRAINT "RemittanceAgentRailAccount_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "RemittanceAgent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceAgentWallet" ADD CONSTRAINT "RemittanceAgentWallet_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "RemittanceAgent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceLedgerEntry" ADD CONSTRAINT "RemittanceLedgerEntry_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "RemittanceAgent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceLedgerEntry" ADD CONSTRAINT "RemittanceLedgerEntry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "RemittanceOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceLedgerEntry" ADD CONSTRAINT "RemittanceLedgerEntry_topupId_fkey" FOREIGN KEY ("topupId") REFERENCES "RemittanceAgentTopup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceLedgerEntry" ADD CONSTRAINT "RemittanceLedgerEntry_withdrawalId_fkey" FOREIGN KEY ("withdrawalId") REFERENCES "RemittanceAgentWithdrawal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceLedgerEntry" ADD CONSTRAINT "RemittanceLedgerEntry_reversalOfEntryId_fkey" FOREIGN KEY ("reversalOfEntryId") REFERENCES "RemittanceLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceAgentTopup" ADD CONSTRAINT "RemittanceAgentTopup_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "RemittanceAgent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceAgentWithdrawal" ADD CONSTRAINT "RemittanceAgentWithdrawal_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "RemittanceAgent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceOrder" ADD CONSTRAINT "RemittanceOrder_countryCode_fkey" FOREIGN KEY ("countryCode") REFERENCES "RemittanceCountryConfig"("countryCode") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceOrder" ADD CONSTRAINT "RemittanceOrder_assignedAgentId_fkey" FOREIGN KEY ("assignedAgentId") REFERENCES "RemittanceAgent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceOrder" ADD CONSTRAINT "RemittanceOrder_assignedRailAccountId_fkey" FOREIGN KEY ("assignedRailAccountId") REFERENCES "RemittanceAgentRailAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittancePaymentProof" ADD CONSTRAINT "RemittancePaymentProof_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "RemittanceOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceDisputeAppeal" ADD CONSTRAINT "RemittanceDisputeAppeal_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "RemittanceOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceDisputeAppeal" ADD CONSTRAINT "RemittanceDisputeAppeal_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "RemittanceAgent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceAgentCreditReview" ADD CONSTRAINT "RemittanceAgentCreditReview_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "RemittanceAgent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceProofUploadIntent" ADD CONSTRAINT "RemittanceProofUploadIntent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "RemittanceOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================================
-- Hand-written: what Prisma cannot express.
-- ============================================================================================

-- ── CHECK constraints ───────────────────────────────────────────────────────────────────────
-- A CHECK that evaluates to NULL passes, so a nullable column is tested with IS NULL / IS NOT NULL.

ALTER TABLE "RemittanceCountryConfig"
  ADD CONSTRAINT "remittance_country_fx_tier_chk"
  CHECK ("fxRiskTier" IN ('TIER_1', 'TIER_2', 'TIER_3')),
  ADD CONSTRAINT "remittance_country_rails_chk"
  CHECK ("allowedSettlementRails" IS NOT NULL
    AND "allowedSettlementRails" <@ ARRAY['USDT', 'WISE_BUSINESS', 'TH_BANK_DIRECT']::TEXT[]),
  ADD CONSTRAINT "remittance_country_th_mode"
  CHECK ("thailandRoutingMode" IS NULL OR "thailandRoutingMode" IN ('DIRECT_ONLY', 'AGENT_ONLY', 'HYBRID_OVERFLOW')),
  ADD CONSTRAINT "remittance_country_fee_bounds"
  CHECK ("agentFeePctOverride" IS NULL OR "agentFeePctOverride" BETWEEN 10 AND 20);

ALTER TABLE "RemittanceAgent"
  ADD CONSTRAINT "remittance_agent_status_chk"
  CHECK ("status" IN ('APPLICANT', 'ACTIVE', 'SUSPENDED', 'TERMINATING', 'TERMINATED')),
  ADD CONSTRAINT "remittance_agent_credit_tier_chk"
  CHECK ("creditTier" IN ('A', 'B', 'C', 'REJECTED'));

ALTER TABLE "RemittanceAgentRailAccount"
  ADD CONSTRAINT "remittance_rail_account_status_chk"
  CHECK ("status" IN ('DRAFT', 'ACTIVE', 'PAUSED', 'FROZEN', 'RETIRED'));

ALTER TABLE "RemittanceAgentWallet"
  ADD CONSTRAINT "remittance_wallet_non_negative"
  CHECK ("lockedDepositUsdt" >= 0 AND "availableFloatUsdt" >= 0 AND "pendingReservedUsdt" >= 0);

ALTER TABLE "RemittanceLedgerEntry"
  ADD CONSTRAINT "remittance_ledger_entry_type_chk"
  CHECK ("entryType" IN (
    'TOPUP_CREDIT', 'LOCKED_DEPOSIT_ALLOCATE', 'ORDER_RESERVE', 'ORDER_RELEASE_TTL',
    'ORDER_SETTLE_DEBIT', 'FORCE_DEDUCT_PENDING', 'FORCE_DEDUCT_FLOAT', 'FORCE_DEDUCT_LOCKED',
    'APPEAL_REFUND', 'WITHDRAWAL_RESERVE', 'WITHDRAWAL_PAID', 'WITHDRAWAL_CANCELLED',
    'CLAWBACK_RELEASE', 'MANUAL_ADJUSTMENT')),
  ADD CONSTRAINT "remittance_ledger_bucket_chk"
  CHECK ("bucket" IN ('LOCKED', 'FLOAT', 'PENDING', 'MEMO')),
  ADD CONSTRAINT "remittance_ledger_actor_type_chk"
  CHECK ("actorType" IN ('SYSTEM', 'AGENT', 'ADMIN', 'CRON', 'AUTO_VERIFY')),
  ADD CONSTRAINT "remittance_ledger_appeal_ref_chk"
  CHECK ("entryType" <> 'APPEAL_REFUND' OR "reversalOfEntryId" IS NOT NULL);

-- A network belongs to USDT and only to USDT. Without this rule the same transfer could be claimed
-- again with the network left empty (or filled in for a bank transfer), past the unique index below.
ALTER TABLE "RemittanceAgentTopup"
  ADD CONSTRAINT "remittance_topup_rail_chk"
  CHECK ("rail" IN ('USDT', 'WISE_BUSINESS', 'TH_BANK_DIRECT')),
  ADD CONSTRAINT "remittance_topup_network_chk"
  CHECK (("rail" = 'USDT' AND "network" IS NOT NULL AND "network" IN ('TRC20', 'BEP20', 'ARBITRUM', 'POLYGON'))
    OR ("rail" <> 'USDT' AND "network" IS NULL)),
  ADD CONSTRAINT "remittance_topup_ref_chk"
  CHECK ("txHashOrProviderRef" ~ '^\S+$'),
  ADD CONSTRAINT "remittance_topup_kyt_chk"
  CHECK ("kytStatus" IN ('NOT_REQUIRED', 'PENDING', 'CLEAN', 'FLAGGED')),
  ADD CONSTRAINT "remittance_topup_status_chk"
  CHECK ("status" IN ('SUBMITTED', 'VERIFYING', 'CONFIRMED', 'REJECTED', 'KYT_HOLD'));

ALTER TABLE "RemittanceAgentWithdrawal"
  ADD CONSTRAINT "remittance_withdrawal_bucket_chk"
  CHECK ("bucketSource" IN ('FLOAT', 'LOCKED')),
  ADD CONSTRAINT "remittance_withdrawal_rail_chk"
  CHECK ("rail" IN ('USDT', 'WISE_BUSINESS')),
  ADD CONSTRAINT "remittance_withdrawal_network_chk"
  CHECK (("rail" = 'USDT' AND "network" IS NOT NULL AND "network" IN ('TRC20', 'BEP20', 'ARBITRUM', 'POLYGON'))
    OR ("rail" <> 'USDT' AND "network" IS NULL)),
  ADD CONSTRAINT "remittance_withdrawal_status_chk"
  CHECK ("status" IN ('REQUESTED', 'APPROVED', 'PAID', 'REJECTED', 'CANCELLED'));

ALTER TABLE "RemittanceOrder"
  ADD CONSTRAINT "remittance_order_source_chk"
  CHECK ("entrySource" IN ('FB', 'IG', 'X', 'TT', 'WEB', 'OTHER')),
  ADD CONSTRAINT "remittance_order_monthly_only"
  CHECK ("planType" = 'MONTHLY'),
  ADD CONSTRAINT "remittance_order_duration_bounds"
  CHECK ("subscriptionDurationDays" BETWEEN 28 AND 31),
  ADD CONSTRAINT "remittance_order_fee_bounds"
  CHECK ("remittanceFeePctSnapshot" BETWEEN 10 AND 20),
  ADD CONSTRAINT "remittance_order_status_chk"
  CHECK ("status" IN (
    'WAITING_PAYMENT', 'UNDER_REVIEW', 'PENDING_CLEARING', 'DISPUTED', 'URGENT_DISPUTE',
    'CONFIRMED', 'EXPIRED', 'REJECTED', 'APPEAL_REVOKED')),
  ADD CONSTRAINT "remittance_order_reserve_state_chk"
  CHECK ("reserveState" IN ('HELD', 'RELEASED', 'SETTLED')),
  -- DISPUTED is the one status that can hold the agent's float or have released it (late proof).
  ADD CONSTRAINT "remittance_order_status_reserve_chk"
  CHECK (
    ("status" IN ('WAITING_PAYMENT', 'UNDER_REVIEW', 'PENDING_CLEARING', 'URGENT_DISPUTE') AND "reserveState" = 'HELD')
    OR ("status" IN ('EXPIRED', 'REJECTED') AND "reserveState" = 'RELEASED')
    OR ("status" IN ('CONFIRMED', 'APPEAL_REVOKED') AND "reserveState" = 'SETTLED')
    OR ("status" = 'DISPUTED' AND "reserveState" IN ('HELD', 'RELEASED'))),
  ADD CONSTRAINT "remittance_order_confirmed_type_chk"
  CHECK ("confirmedByType" IS NULL
    OR "confirmedByType" IN ('AGENT', 'AUTO_VERIFY', 'ADMIN_CONFIRM', 'ADMIN_FORCE_DEDUCT')),
  -- A confirmed order names who confirmed it. AUTO_VERIFY is the only one with no person behind it.
  ADD CONSTRAINT "remittance_order_confirmed_chk"
  CHECK ("status" NOT IN ('CONFIRMED', 'APPEAL_REVOKED')
    OR ("confirmedAt" IS NOT NULL AND "confirmedByType" IS NOT NULL
      AND ("confirmedByType" = 'AUTO_VERIFY' OR "confirmedById" IS NOT NULL)));

ALTER TABLE "RemittancePaymentProof"
  ADD CONSTRAINT "remittance_proof_risk_tier_chk"
  CHECK ("riskTier" IS NULL OR "riskTier" IN ('LOW', 'MEDIUM', 'HIGH')),
  ADD CONSTRAINT "remittance_proof_verified_chk"
  CHECK ("verifiedStatus" IN ('PENDING', 'SCORED', 'WORKER_FAILED'));

ALTER TABLE "RemittanceSlipFingerprint"
  ADD CONSTRAINT "remittance_fingerprint_verdict_chk"
  CHECK ("verdictLabel" IN ('CONFIRMED_GENUINE', 'CONFIRMED_FAKE', 'REUSED', 'UNKNOWN'));

ALTER TABLE "RemittanceDisputeAppeal"
  ADD CONSTRAINT "remittance_appeal_raised_by_chk"
  CHECK ("raisedByRole" IN ('AGENT', 'CUSTOMER', 'ADMIN', 'SYSTEM_SLA')),
  ADD CONSTRAINT "remittance_appeal_kind_chk"
  CHECK ("kind" IN ('PAYMENT_DISPUTE', 'AMOUNT_MISMATCH', 'POST_FORCE_DEDUCT_APPEAL', 'BANK_LIEN_CLAIM')),
  ADD CONSTRAINT "remittance_appeal_evidence_type_chk"
  CHECK ("evidenceType" IS NULL
    OR "evidenceType" IN ('BANK_STATEMENT_PDF', 'SCREEN_RECORDING', 'OFFICIAL_CEP', 'LIEN_NOTICE')),
  ADD CONSTRAINT "remittance_appeal_status_chk"
  CHECK ("status" IN ('OPEN', 'UNDER_INVESTIGATION', 'FROZEN_INCONCLUSIVE', 'APPROVED', 'DENIED', 'WITHDRAWN')),
  ADD CONSTRAINT "remittance_appeal_reversals_chk"
  CHECK ("reversalLedgerEntryIds" IS NOT NULL),
  ADD CONSTRAINT "remittance_appeal_rollback_chk"
  CHECK ("rollbackOutcome" IN ('NONE', 'ROLLED_BACK', 'MANUAL_REVIEW')),
  ADD CONSTRAINT "remittance_appeal_ban_handoff_chk"
  CHECK ("banHandoffStatus" IN ('NONE', 'PENDING', 'COMPLETED', 'FAILED'));

ALTER TABLE "RemittanceAgentCreditReview"
  ADD CONSTRAINT "remittance_credit_review_type_chk"
  CHECK ("reviewType" IN ('ONBOARDING', 'PERIODIC', 'DYNAMIC_ALERT')),
  ADD CONSTRAINT "remittance_credit_review_decision_chk"
  CHECK ("decision" IN ('APPROVED_A', 'APPROVED_B', 'APPROVED_C', 'HOLD', 'REJECT'));

ALTER TABLE "RemittanceTreasuryLedgerEntry"
  ADD CONSTRAINT "remittance_treasury_direction_chk"
  CHECK ("direction" IN ('DEPOSIT', 'OFFRAMP_OUT', 'EXCHANGE_TRANSFER', 'WISE_IN', 'WISE_OUT')),
  ADD CONSTRAINT "remittance_treasury_rail_chk"
  CHECK ("rail" IN ('USDT', 'WISE_BUSINESS', 'TH_BANK')),
  ADD CONSTRAINT "remittance_treasury_network_chk"
  CHECK (("rail" = 'USDT' AND "network" IS NOT NULL AND "network" IN ('TRC20', 'BEP20', 'ARBITRUM', 'POLYGON'))
    OR ("rail" <> 'USDT' AND "network" IS NULL)),
  ADD CONSTRAINT "remittance_treasury_ref_chk"
  CHECK ("txHashOrRef" ~ '^\S+$'),
  ADD CONSTRAINT "remittance_treasury_match_chk"
  CHECK ("matchStatus" IN ('MATCHED_TOPUP', 'MATCHED_WITHDRAWAL', 'TREASURY_HOP', 'UNMATCHED', 'NEEDS_REVIEW'));

ALTER TABLE "RemittanceAuditLog"
  ADD CONSTRAINT "remittance_audit_actor_role_chk"
  CHECK ("actorRole" IN ('ADMIN', 'AGENT', 'CUSTOMER', 'SYSTEM_CRON', 'WORKER'));

ALTER TABLE "RemittanceProofUploadIntent"
  ADD CONSTRAINT "remittance_upload_intent_purpose_chk"
  CHECK ("purpose" IN ('CUSTOMER_PROOF', 'LATE_PROOF', 'AGENT_APPEAL_EVIDENCE'));

-- ── Unique indexes that are partial or on an expression ─────────────────────────────────────

-- One transfer funds one balance once. PostgreSQL treats NULLs as distinct (hence COALESCE) and a
-- hash is the same in either letter case (hence lower). A rejected claim frees the reference.
CREATE UNIQUE INDEX "remittance_agent_topup_rail_ref_uniq"
  ON "RemittanceAgentTopup" ("rail", COALESCE("network", ''), lower("txHashOrProviderRef"))
  WHERE "status" <> 'REJECTED';

-- One order that holds float per customer, a disputed one included.
CREATE UNIQUE INDEX "remittance_order_one_held_per_user_idx"
  ON "RemittanceOrder" ("userId")
  WHERE "reserveState" = 'HELD';

-- Indonesian payers are told apart by the amount, so two held orders on one account never share it.
CREATE UNIQUE INDEX "remittance_order_id_unique_code_idx"
  ON "RemittanceOrder" ("assignedRailAccountId", "localAmountQuoted")
  WHERE "localCurrency" = 'IDR' AND "reserveState" = 'HELD';

-- A bank reference proves one payment. A repeat is stored too, flagged for an admin.
CREATE UNIQUE INDEX "remittance_proof_unique_ref_idx"
  ON "RemittancePaymentProof" ("countryCode", "railCode", "referenceIdNormalized")
  WHERE "isDuplicateSuspect" = false;

-- One ledger entry is reversed at most once, whatever the idempotency key.
CREATE UNIQUE INDEX "remittance_ledger_reversal_uniq_idx"
  ON "RemittanceLedgerEntry" ("reversalOfEntryId")
  WHERE "reversalOfEntryId" IS NOT NULL;

-- Importing the same export twice adds nothing.
CREATE UNIQUE INDEX "remittance_treasury_dedup_idx"
  ON "RemittanceTreasuryLedgerEntry" ("rail", COALESCE("network", ''), "direction", lower("txHashOrRef"));

-- ── Guard functions and triggers ────────────────────────────────────────────────────────────

-- Append-only ledger: refuses UPDATE, DELETE and TRUNCATE. A correction is a new entry.
CREATE FUNCTION "remittance_ledger_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'RemittanceLedgerEntry is append-only: % refused', TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "remittance_ledger_append_only_rows"
    BEFORE UPDATE OR DELETE ON "RemittanceLedgerEntry"
    FOR EACH ROW EXECUTE FUNCTION "remittance_ledger_append_only"();

CREATE TRIGGER "remittance_ledger_no_truncate"
    BEFORE TRUNCATE ON "RemittanceLedgerEntry"
    FOR EACH STATEMENT EXECUTE FUNCTION "remittance_ledger_append_only"();

-- Append-only audit log. The one change it lets through is the retention job clearing "ipAddress"
-- (every other column identical).
CREATE FUNCTION "remittance_audit_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD."ipAddress" IS NOT NULL
           AND NEW."ipAddress" IS NULL
           AND (to_jsonb(NEW) - 'ipAddress') = (to_jsonb(OLD) - 'ipAddress') THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'RemittanceAuditLog is append-only: % refused', TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "remittance_audit_append_only_rows"
    BEFORE UPDATE OR DELETE ON "RemittanceAuditLog"
    FOR EACH ROW EXECUTE FUNCTION "remittance_audit_append_only"();

CREATE TRIGGER "remittance_audit_no_truncate"
    BEFORE TRUNCATE ON "RemittanceAuditLog"
    FOR EACH STATEMENT EXECUTE FUNCTION "remittance_audit_append_only"();

-- Order: born WAITING_PAYMENT with the float HELD and nothing confirmed; the quote and the
-- assignment are sealed from creation, the confirmation once set; status and reserve state move only
-- along legal edges.
CREATE FUNCTION "remittance_order_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW."status" <> 'WAITING_PAYMENT' OR NEW."reserveState" <> 'HELD'
           OR NEW."confirmedAt" IS NOT NULL OR NEW."confirmedByType" IS NOT NULL OR NEW."confirmedById" IS NOT NULL THEN
            RAISE EXCEPTION 'RemittanceOrder: new rows must start WAITING_PAYMENT, HELD and unconfirmed (got %, %)',
                NEW."status", NEW."reserveState"
                USING ERRCODE = 'restrict_violation';
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."reference" IS DISTINCT FROM OLD."reference"
       OR NEW."userId" IS DISTINCT FROM OLD."userId"
       OR NEW."countryCode" IS DISTINCT FROM OLD."countryCode"
       OR NEW."planType" IS DISTINCT FROM OLD."planType"
       OR NEW."subscriptionDurationDays" IS DISTINCT FROM OLD."subscriptionDurationDays"
       OR NEW."retailPriceUsd" IS DISTINCT FROM OLD."retailPriceUsd"
       OR NEW."remittanceFeePctSnapshot" IS DISTINCT FROM OLD."remittanceFeePctSnapshot"
       OR NEW."agentSettlementDebitUsdt" IS DISTINCT FROM OLD."agentSettlementDebitUsdt"
       OR NEW."localCurrency" IS DISTINCT FROM OLD."localCurrency"
       OR NEW."localAmountQuoted" IS DISTINCT FROM OLD."localAmountQuoted"
       OR NEW."uniqueCodeOffset" IS DISTINCT FROM OLD."uniqueCodeOffset"
       OR NEW."fxRate" IS DISTINCT FROM OLD."fxRate"
       OR NEW."fxAsOf" IS DISTINCT FROM OLD."fxAsOf"
       OR NEW."fxBufferPctSnapshot" IS DISTINCT FROM OLD."fxBufferPctSnapshot"
       OR NEW."assignedAgentId" IS DISTINCT FROM OLD."assignedAgentId"
       OR NEW."assignedRailAccountId" IS DISTINCT FROM OLD."assignedRailAccountId"
       OR NEW."queueShareSnapshotJson" IS DISTINCT FROM OLD."queueShareSnapshotJson"
       OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
       OR (OLD."confirmedAt" IS NOT NULL AND NEW."confirmedAt" IS DISTINCT FROM OLD."confirmedAt")
       OR (OLD."confirmedByType" IS NOT NULL AND NEW."confirmedByType" IS DISTINCT FROM OLD."confirmedByType")
       OR (OLD."confirmedById" IS NOT NULL AND NEW."confirmedById" IS DISTINCT FROM OLD."confirmedById") THEN
        RAISE EXCEPTION 'RemittanceOrder: UPDATE of sealed column refused (%)', OLD."id"
            USING ERRCODE = 'restrict_violation';
    END IF;

    IF OLD."status" <> NEW."status" THEN
        IF NOT (
            (OLD."status" = 'WAITING_PAYMENT' AND NEW."status" IN ('UNDER_REVIEW', 'EXPIRED'))
            OR (OLD."status" = 'EXPIRED' AND NEW."status" = 'DISPUTED')
            OR (OLD."status" = 'UNDER_REVIEW' AND NEW."status" IN ('PENDING_CLEARING', 'DISPUTED', 'URGENT_DISPUTE', 'CONFIRMED'))
            OR (OLD."status" = 'PENDING_CLEARING' AND NEW."status" IN ('CONFIRMED', 'DISPUTED', 'URGENT_DISPUTE'))
            OR (OLD."status" = 'DISPUTED' AND NEW."status" IN ('CONFIRMED', 'REJECTED'))
            OR (OLD."status" = 'URGENT_DISPUTE' AND NEW."status" IN ('CONFIRMED', 'REJECTED', 'DISPUTED'))
            OR (OLD."status" = 'CONFIRMED' AND NEW."status" = 'APPEAL_REVOKED')
        ) THEN
            RAISE EXCEPTION 'RemittanceOrder: invalid transition % -> %', OLD."status", NEW."status"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;

    IF OLD."reserveState" <> NEW."reserveState" THEN
        IF NOT (
            (OLD."reserveState" = 'HELD' AND NEW."reserveState" IN ('RELEASED', 'SETTLED'))
            OR (OLD."reserveState" = 'RELEASED' AND NEW."reserveState" = 'SETTLED')
        ) THEN
            RAISE EXCEPTION 'RemittanceOrder: invalid reserveState transition % -> %', OLD."reserveState", NEW."reserveState"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "remittance_order_guard_rows"
    BEFORE INSERT OR UPDATE ON "RemittanceOrder"
    FOR EACH ROW EXECUTE FUNCTION "remittance_order_guard"();

-- Top-up: what the agent declared is sealed from creation, who verified it once set, and every
-- credited amount once CONFIRMED; the status moves only along legal edges.
CREATE FUNCTION "remittance_topup_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."agentId" IS DISTINCT FROM OLD."agentId"
       OR NEW."batchReference" IS DISTINCT FROM OLD."batchReference"
       OR NEW."rail" IS DISTINCT FROM OLD."rail"
       OR NEW."network" IS DISTINCT FROM OLD."network"
       OR NEW."txHashOrProviderRef" IS DISTINCT FROM OLD."txHashOrProviderRef"
       OR NEW."destinationAddressOrRef" IS DISTINCT FROM OLD."destinationAddressOrRef"
       OR NEW."expectedUsdValue" IS DISTINCT FROM OLD."expectedUsdValue"
       OR (OLD."verifiedAt" IS NOT NULL AND NEW."verifiedAt" IS DISTINCT FROM OLD."verifiedAt")
       OR (OLD."verifiedBy" IS NOT NULL AND NEW."verifiedBy" IS DISTINCT FROM OLD."verifiedBy") THEN
        RAISE EXCEPTION 'RemittanceAgentTopup: UPDATE of sealed column refused (%)', OLD."id"
            USING ERRCODE = 'restrict_violation';
    END IF;

    IF OLD."status" = 'CONFIRMED' THEN
        IF NEW."netReceivedUsdt" IS DISTINCT FROM OLD."netReceivedUsdt"
           OR NEW."allocatedToLockedUsdt" IS DISTINCT FROM OLD."allocatedToLockedUsdt"
           OR NEW."allocatedToFloatUsdt" IS DISTINCT FROM OLD."allocatedToFloatUsdt"
           OR NEW."transferFeeUsd" IS DISTINCT FROM OLD."transferFeeUsd"
           OR NEW."varianceUsd" IS DISTINCT FROM OLD."varianceUsd"
           OR NEW."localAmountSent" IS DISTINCT FROM OLD."localAmountSent"
           OR NEW."localCurrency" IS DISTINCT FROM OLD."localCurrency"
           OR NEW."appliedFxRate" IS DISTINCT FROM OLD."appliedFxRate"
           OR NEW."kytStatus" IS DISTINCT FROM OLD."kytStatus" THEN
            RAISE EXCEPTION 'RemittanceAgentTopup: UPDATE of a credited amount after CONFIRMED refused (%)', OLD."id"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;

    IF OLD."status" <> NEW."status" THEN
        IF NOT (
            (OLD."status" = 'SUBMITTED' AND NEW."status" IN ('VERIFYING', 'CONFIRMED', 'REJECTED', 'KYT_HOLD'))
            OR (OLD."status" = 'VERIFYING' AND NEW."status" IN ('CONFIRMED', 'REJECTED', 'KYT_HOLD'))
            OR (OLD."status" = 'KYT_HOLD' AND NEW."status" IN ('CONFIRMED', 'REJECTED'))
        ) THEN
            RAISE EXCEPTION 'RemittanceAgentTopup: invalid transition % -> %', OLD."status", NEW."status"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "remittance_topup_guard_rows"
    BEFORE UPDATE ON "RemittanceAgentTopup"
    FOR EACH ROW EXECUTE FUNCTION "remittance_topup_guard"();
