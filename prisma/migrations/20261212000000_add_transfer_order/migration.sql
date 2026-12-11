-- WP-B2: the Thai bank-transfer order (PromptPay QR + slip + admin approval).
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it adds (one new table; no existing table is touched, no row is rewritten):
--   "TransferOrder"  one row per order. "reference" is unique (what the customer reads back).
--                    "slipSha256" and "bankReference" are each unique, so one slip image or one bank
--                    transaction can pay only one order. Status: AWAITING_SLIP -> PENDING_REVIEW ->
--                    APPROVED | REJECTED; AWAITING_SLIP -> EXPIRED; APPROVED -> REFUNDED.
--                    No foreign key to "User" or "Payment", by this schema's convention.
--
-- Rollout order: apply this migration FIRST, then deploy the monolith. Nothing reads or writes the
-- table until "TH_TRANSFER_ENABLED" is "true", so the order is not load-bearing for existing code.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the table is absent:
--   SELECT table_name FROM information_schema.tables
--   WHERE table_name = 'TransferOrder';   -- expect ZERO rows
--
-- Rollback (safe until a real order exists; afterwards the table is the only record of what a
-- customer was told to pay and what arrived, which the accountant needs for five years):
--   DROP TABLE "TransferOrder";
-- Roll the monolith back first: code that writes the table fails once it is gone.

-- CreateTable
CREATE TABLE "TransferOrder" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planType" TEXT NOT NULL,
    "priceUsd" DOUBLE PRECISION NOT NULL,
    "amountThb" INTEGER NOT NULL,
    "fxRate" DOUBLE PRECISION NOT NULL,
    "fxAsOf" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AWAITING_SLIP',
    "country" TEXT,
    "payeeNameShown" TEXT NOT NULL,
    "slipKey" TEXT,
    "slipSha256" TEXT,
    "slipConsentAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "bankReference" TEXT,
    "amountReceivedThb" INTEGER,
    "transferredAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,
    "rejectReason" TEXT,
    "bonusMonths" INTEGER NOT NULL DEFAULT 0,
    "offerId" TEXT,
    "refundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TransferOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TransferOrder_reference_key" ON "TransferOrder"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "TransferOrder_slipSha256_key" ON "TransferOrder"("slipSha256");

-- CreateIndex
CREATE UNIQUE INDEX "TransferOrder_bankReference_key" ON "TransferOrder"("bankReference");

-- CreateIndex
CREATE INDEX "TransferOrder_userId_status_idx" ON "TransferOrder"("userId", "status");

-- CreateIndex
CREATE INDEX "TransferOrder_status_expiresAt_idx" ON "TransferOrder"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "TransferOrder_submittedAt_idx" ON "TransferOrder"("submittedAt");
