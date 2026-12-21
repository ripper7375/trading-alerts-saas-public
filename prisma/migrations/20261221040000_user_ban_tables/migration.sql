-- User-ban system (UB-1a), part 2 of 3: the ban case, evidence, appeal, device and denylist tables.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it adds (purely additive; nothing reads or writes these tables until UB-2 and later):
--   enums "BanCaseStatus", "BanTrigger", "SignalSeverity";
--   tables user_ban_cases, security_signals, user_ban_appeals, user_ban_audit_log, device_records,
--   device_user_links, blocked_identities, signup_block_events, signup_allowances.
--   References to "User" are logical: there is no foreign key, so the evidence and the denylist survive any
--   purge of a user row. Every keyed hash is stored with the id of the key it was made with ("kid").
--
-- Rollout order: apply after part 1 and BEFORE part 3 (the grants need the tables). No code deploy depends on
-- it until the engine (UB-4) is released.
--
-- Before applying (read-only): `prisma migrate status` and confirm the tables are absent:
--   SELECT table_name FROM information_schema.tables
--   WHERE table_name IN ('user_ban_cases','security_signals','user_ban_appeals','user_ban_audit_log',
--     'device_records','device_user_links','blocked_identities','signup_block_events','signup_allowances');
--                                                                              -- expect ZERO rows
--
-- Apply this one migration alone:
--   npx prisma db execute --file prisma/migrations/20261221040000_user_ban_tables/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20261221040000_user_ban_tables --config prisma.production.config.ts
--
-- Rollback (revert the code first; this deletes the evidence and the denylist, export them before):
--   DROP TABLE "signup_allowances", "signup_block_events", "blocked_identities", "device_user_links",
--     "device_records", "user_ban_audit_log", "user_ban_appeals", "security_signals", "user_ban_cases";
--   DROP TYPE "SignalSeverity"; DROP TYPE "BanTrigger"; DROP TYPE "BanCaseStatus";

-- CreateEnum
CREATE TYPE "BanCaseStatus" AS ENUM ('OPEN', 'APPEALED', 'UNBANNED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "BanTrigger" AS ENUM ('AUTO_CRITICAL', 'AUTO_SCORE', 'MANUAL_ADMIN');

-- CreateEnum
CREATE TYPE "SignalSeverity" AS ENUM ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateTable
CREATE TABLE "user_ban_cases" (
    "id" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "BanCaseStatus" NOT NULL DEFAULT 'OPEN',
    "trigger" "BanTrigger" NOT NULL,
    "mode" TEXT NOT NULL,
    "ruleIds" TEXT[],
    "riskScore" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "atoHint" BOOLEAN NOT NULL DEFAULT false,
    "userSnapshot" JSONB NOT NULL,
    "netSnapshot" JSONB NOT NULL,
    "priorStatuses" JSONB NOT NULL,
    "bannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "bannedBy" TEXT,
    "adminSeenAt" TIMESTAMP(3),
    "probationUntil" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,
    "resolution" TEXT,
    "resolutionNote" TEXT,
    "undoUntil" TIMESTAMP(3),
    "terminationRequestedBy" TEXT,
    "terminationRequestedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_ban_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_signals" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "caseId" TEXT,
    "userId" TEXT,
    "ruleId" TEXT NOT NULL,
    "severity" "SignalSeverity" NOT NULL,
    "points" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "attributable" BOOLEAN NOT NULL,
    "src" TEXT NOT NULL,
    "method" TEXT,
    "route" TEXT,
    "status" INTEGER,
    "requestId" TEXT,
    "ip" TEXT,
    "ipHash" TEXT NOT NULL,
    "didHash" TEXT,
    "fpHash" TEXT,
    "kid" TEXT NOT NULL,
    "os" TEXT,
    "browser" TEXT,
    "uaHash" TEXT,
    "country" TEXT,
    "asn" INTEGER,
    "evidence" JSONB NOT NULL,
    "retainUntil" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "security_signals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_ban_appeals" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "addendum" TEXT,
    "locale" TEXT,
    "ipHash" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,

    CONSTRAINT "user_ban_appeals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_ban_audit_log" (
    "id" TEXT NOT NULL,
    "caseId" TEXT,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "detail" JSONB,
    "ipHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_ban_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_records" (
    "didHash" TEXT NOT NULL,
    "kid" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fpHash" TEXT,
    "osFamily" TEXT,
    "browser" TEXT,
    "uaHash" TEXT,
    "reputation" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "device_records_pkey" PRIMARY KEY ("didHash")
);

-- CreateTable
CREATE TABLE "device_user_links" (
    "didHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kid" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipHash" TEXT,

    CONSTRAINT "device_user_links_pkey" PRIMARY KEY ("didHash","userId")
);

-- CreateTable
CREATE TABLE "blocked_identities" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "valueHash" TEXT NOT NULL,
    "kid" TEXT NOT NULL,
    "osFamily" TEXT,
    "browser" TEXT,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,
    "note" TEXT,

    CONSTRAINT "blocked_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signup_block_events" (
    "id" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decision" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "caseIds" TEXT[],
    "provider" TEXT NOT NULL,
    "emailHash" TEXT,
    "didHash" TEXT,
    "ipHash" TEXT,
    "kid" TEXT NOT NULL,
    "userId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "handledBy" TEXT,
    "handledAt" TIMESTAMP(3),

    CONSTRAINT "signup_block_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signup_allowances" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "emailHash" TEXT,
    "didHash" TEXT,
    "kid" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signup_allowances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_ban_cases_ref_key" ON "user_ban_cases"("ref");

-- CreateIndex
CREATE INDEX "user_ban_cases_userId_idx" ON "user_ban_cases"("userId");

-- CreateIndex
CREATE INDEX "user_ban_cases_status_bannedAt_idx" ON "user_ban_cases"("status", "bannedAt");

-- CreateIndex
CREATE INDEX "user_ban_cases_adminSeenAt_idx" ON "user_ban_cases"("adminSeenAt");

-- CreateIndex
CREATE INDEX "security_signals_userId_createdAt_idx" ON "security_signals"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "security_signals_caseId_idx" ON "security_signals"("caseId");

-- CreateIndex
CREATE INDEX "security_signals_ruleId_createdAt_idx" ON "security_signals"("ruleId", "createdAt");

-- CreateIndex
CREATE INDEX "security_signals_ipHash_createdAt_idx" ON "security_signals"("ipHash", "createdAt");

-- CreateIndex
CREATE INDEX "security_signals_didHash_createdAt_idx" ON "security_signals"("didHash", "createdAt");

-- CreateIndex
CREATE INDEX "security_signals_retainUntil_idx" ON "security_signals"("retainUntil");

-- CreateIndex
CREATE UNIQUE INDEX "user_ban_appeals_caseId_key" ON "user_ban_appeals"("caseId");

-- CreateIndex
CREATE INDEX "user_ban_appeals_status_submittedAt_idx" ON "user_ban_appeals"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "user_ban_audit_log_caseId_createdAt_idx" ON "user_ban_audit_log"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "user_ban_audit_log_actorId_createdAt_idx" ON "user_ban_audit_log"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "device_records_lastSeenAt_idx" ON "device_records"("lastSeenAt");

-- CreateIndex
CREATE INDEX "device_user_links_userId_idx" ON "device_user_links"("userId");

-- CreateIndex
CREATE INDEX "blocked_identities_kind_valueHash_idx" ON "blocked_identities"("kind", "valueHash");

-- CreateIndex
CREATE INDEX "blocked_identities_caseId_idx" ON "blocked_identities"("caseId");

-- CreateIndex
CREATE UNIQUE INDEX "blocked_identities_kind_valueHash_caseId_key" ON "blocked_identities"("kind", "valueHash", "caseId");

-- CreateIndex
CREATE UNIQUE INDEX "signup_block_events_ref_key" ON "signup_block_events"("ref");

-- CreateIndex
CREATE INDEX "signup_block_events_decision_createdAt_idx" ON "signup_block_events"("decision", "createdAt");

-- CreateIndex
CREATE INDEX "signup_block_events_emailHash_idx" ON "signup_block_events"("emailHash");

-- CreateIndex
CREATE INDEX "signup_allowances_emailHash_idx" ON "signup_allowances"("emailHash");

-- CreateIndex
CREATE INDEX "signup_allowances_didHash_idx" ON "signup_allowances"("didHash");
