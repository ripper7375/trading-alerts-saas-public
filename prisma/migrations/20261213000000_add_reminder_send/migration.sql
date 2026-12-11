-- WP-B4: the record of payment reminders already sent.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it adds (one new table; no existing table is touched, no row is rewritten):
--   "ReminderSend"  one row per reminder. Unique on (userId, kind, periodEndsAt), so a retried or
--                   doubled job cannot send the same reminder twice. A new trial or prepaid period
--                   ends on another date and is reminded again. Kinds: TRIAL_DAY5, TRIAL_DAY7,
--                   RENEWAL_7, RENEWAL_3. No foreign key to "User", by this schema's convention.
--
-- Rollout order: apply this migration FIRST, then deploy money-service and operation-service. The
-- job does nothing until "TH_TRANSFER_ENABLED" is "true" on money-service; with the flag on and the
-- table missing, each run logs an error and sends nothing.
--
-- Before applying (read-only): `prisma migrate status`, and confirm the table is absent:
--   SELECT table_name FROM information_schema.tables
--   WHERE table_name = 'ReminderSend';   -- expect ZERO rows
--
-- Rollback (safe at any time; the only loss is that a reminder already sent may be sent once more):
--   DROP TABLE "ReminderSend";
-- Turn the flag off on money-service first.

-- CreateTable
CREATE TABLE "ReminderSend" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "periodEndsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReminderSend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReminderSend_userId_kind_periodEndsAt_key" ON "ReminderSend"("userId", "kind", "periodEndsAt");
