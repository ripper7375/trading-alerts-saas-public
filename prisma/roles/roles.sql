-- Migration Order 1-3 (Plan §3 Stage A) — Postgres role/grant setup.
-- Option A scope: money_svc + core_app only. gateway_ingest is out of scope
-- (railway-gateway/market_data_v6 were never deployed — see DECISION-LOG.md,
-- "Session 1-1 close-out / 1-2b pivot").
--
-- Idempotent: safe to run any number of times. Re-running always converges on
-- the same end state (role exists, grants exactly as listed below) with no
-- errors.
--
-- Apply with (password values supplied at apply-time, never stored here):
--   psql "$DIRECT_URL" \
--     -v money_svc_password="$MONEY_SVC_PASSWORD" \
--     -v core_app_password="$CORE_APP_PASSWORD" \
--     -f prisma/roles/roles.sql
--
-- Must run against the DIRECT connection (LESSONS-LEARNED.md L3) — role/grant
-- DDL is exactly the kind of session-level operation PgBouncer transaction
-- pooling is unsafe for.

\set ON_ERROR_STOP on

-- 1. Create roles if missing. Password is set only at creation time — rerunning
--    this script does not reset an existing role's password (avoids treating a
--    routine idempotency check as a credential-rotation event).
SELECT format('CREATE ROLE money_svc LOGIN PASSWORD %L', :'money_svc_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'money_svc')
\gexec

SELECT format('CREATE ROLE core_app LOGIN PASSWORD %L', :'core_app_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'core_app')
\gexec

-- 2. Baseline connect/usage privileges.
GRANT CONNECT ON DATABASE railway TO money_svc, core_app;
GRANT USAGE ON SCHEMA public TO money_svc, core_app;

-- Steps 3 to 6 are one transaction: a running service never sees the grants
-- revoked, and an error leaves the earlier grants in place.
BEGIN;

-- 3. Reset each role's table grants to a known-clean slate before re-applying.
--    (Only affects money_svc/core_app — no other role's privileges are touched.)
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM money_svc;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM core_app;

-- The grants below match the table grants production held on 2026-12-16
-- (information_schema.role_table_grants: money_svc 28 tables, core_app 12),
-- plus what migration 20261216000000_grant_money_svc_stripe_write_tables adds
-- to money_svc on "Notification", "Invoice" and "TrialGrant".
-- Because step 3 revokes everything first, a grant that is not listed here is
-- lost on the next run: add every new grant here as well as in its migration.
-- __tests__/prisma/roles-sql.test.ts holds the same list.
-- Every listed table must exist, so apply prisma/migrations before this script.

-- 4. money_svc.

-- 4a. ALL privileges: the money-domain tables.
GRANT ALL PRIVILEGES ON TABLE
  -- affiliates and commission
  "AffiliateCode",
  "AffiliateProfile",
  "AffiliateRiseAccount",
  "AffiliateWiseRecipient",
  "Commission",
  -- payments, subscriptions and checkout offers
  "Payment",
  "PrivateOffer",
  "ReminderSend",
  "Subscription",
  "TransferOrder",
  -- disbursements (RiseWorks and Wise)
  "DisbursementAuditLog",
  "DisbursementTransaction",
  "PaymentBatch",
  "RiseWorksWebhookEvent",
  "WiseBatchGroup",
  "WiseTransfer",
  "WiseWebhookEvent",
  "WiseWebhookSubscription",
  -- fraud, webhook replay protection, outbox and configuration
  "FraudAlert",
  "OutboxEvent",
  "ProcessedWebhookEvent",
  "SystemConfig",
  "SystemConfigHistory"
TO money_svc;

-- 4b. User belongs to core_app: money_svc reads it and changes rows (tier), and
--     may not create or delete them.
GRANT SELECT, UPDATE ON TABLE "User" TO money_svc;

-- 4c. Notification: read and add rows, never change or delete them. SELECT is
--     needed because Prisma's create() sends INSERT ... RETURNING.
GRANT SELECT, INSERT ON TABLE "Notification" TO money_svc;

-- 4d. Invoice and TrialGrant: the Stripe webhook upserts them. No DELETE.
GRANT SELECT, INSERT, UPDATE ON TABLE "Invoice", "TrialGrant" TO money_svc;

-- WS-12b: money-service refuses a revoked device by reading the row the token names. Read only.
GRANT SELECT ON TABLE "user_sessions" TO money_svc;

-- Reseller program, Milestone 3: least-privilege grants for money-service (Step-Up confirm / refund /
-- breach / payout reveal and the two contract crons). Mirrors
-- prisma/migrations/20261216010000_grant_money_svc_reseller_m3/migration.sql exactly; never GRANT ALL.
-- Milestone 4 adds one table (Step-Up View Bonus decision + SLA alert cron); mirrors
-- prisma/migrations/20261216030000_grant_money_svc_reseller_m4/migration.sql exactly.
-- Milestone 5 adds INSERT on "ResellerSettlement" (card-only Stripe Checkout creates the settlement);
-- mirrors prisma/migrations/20261216040000_grant_money_svc_reseller_m5/migration.sql exactly.
-- No grant on "ResellerCodeBatch" or "ResellerVideoSubmission" (the latter holds the encrypted Spark
-- Ads / Partnership Ads codes; only the monolith opens them).
GRANT SELECT ON TABLE "ResellerProfile" TO money_svc;
-- Hardening 2026-12-21: the Step-Up payout-wallet endpoint writes ONE column of the profile and no other;
-- mirrors prisma/migrations/20261221010000_grant_money_svc_reseller_payout_wallet/migration.sql exactly.
GRANT UPDATE ("payoutWalletTrc20") ON TABLE "ResellerProfile" TO money_svc;
GRANT SELECT, UPDATE ON TABLE "ResellerContract", "ResellerCode" TO money_svc;
GRANT SELECT, INSERT, UPDATE ON TABLE "ResellerSettlement" TO money_svc;
GRANT SELECT, INSERT ON TABLE "ResellerAuditLog" TO money_svc;
GRANT SELECT, UPDATE ON TABLE "ResellerViewBonusClaim" TO money_svc;
-- View Bonus v2 M4 (monthly Wise payouts): the four payout tables; mirrors
-- prisma/migrations/20261222040000_grant_money_svc_reseller_view_bonus_m4/migration.sql exactly.
-- Never DELETE: a payout record is history. The video, AI review and OAuth tables stay ungranted.
GRANT SELECT, INSERT, UPDATE ON TABLE "ResellerWiseRecipient", "ResellerPayoutBatch", "ResellerPayoutItem", "ResellerWiseTransfer" TO money_svc;
-- Remittance Agent (M1a): mirrors prisma/migrations/20270102010000_grant_money_svc_remittance/migration.sql
-- exactly. Never DELETE; the ledger, the audit log and the credit reviews are only added to.
GRANT SELECT, INSERT, UPDATE ON TABLE "RemittanceCountryConfig", "RemittanceCountryQueue", "RemittanceAgent", "RemittanceAgentRailAccount", "RemittanceAgentWallet", "RemittanceAgentTopup", "RemittanceAgentWithdrawal", "RemittanceOrder", "RemittancePaymentProof", "RemittanceSlipFingerprint", "RemittanceDisputeAppeal", "RemittanceProofUploadIntent" TO money_svc;
GRANT SELECT, INSERT ON TABLE "RemittanceLedgerEntry", "RemittanceAuditLog", "RemittanceAgentCreditReview" TO money_svc;
-- Remittance Agent (M3): the treasury import runs in money-service; mirrors
-- prisma/migrations/20270102030000_grant_money_svc_remittance_treasury/migration.sql exactly.
-- Imported rows are only added to.
GRANT SELECT, INSERT ON TABLE "RemittanceTreasuryLedgerEntry" TO money_svc;

-- 5. core_app: ALL privileges on the account, session, alert and notification
--    tables. "Watchlist" and "WatchlistItem" are deliberately absent: production
--    grants nothing on them and the schema has no model for them.
GRANT ALL PRIVILEGES ON TABLE
  "Account",
  "AccountDeletionRequest",
  "Alert",
  "Notification",
  "Session",
  "User",
  "UserPreferences",
  "VerificationToken",
  "login_history",
  "security_alerts",
  "user_sessions"
TO core_app;

-- 6. Temporary transition bridge (Plan §3, explicit exception): core_app may
--    read — never write — Subscription until cutover. Revoke this grant at
--    cutover; see migration-cutover-table.md.
GRANT SELECT ON TABLE "Subscription" TO core_app;

-- operation-service reads the admin's PRO alert limit; read only. Mirrors
-- prisma/migrations/20261223000000_grant_core_app_systemconfig_read/migration.sql exactly.
GRANT SELECT ON TABLE "SystemConfig" TO core_app;

-- 7. User-ban tables (UB-1a, 2026-12-21): mirrors
--    prisma/migrations/20261221050000_grant_user_ban_tables/migration.sql exactly. Read, add and change rows;
--    never delete or truncate (UB-7 adds the retention jobs and their own grant). The audit log is append-only:
--    no UPDATE. money_svc gets nothing here: it only reads "User"."accountStatus" through its grant on "User".
GRANT SELECT, INSERT, UPDATE ON TABLE
  "user_ban_cases",
  "security_signals",
  "user_ban_appeals",
  "device_records",
  "device_user_links",
  "blocked_identities",
  "signup_block_events",
  "signup_allowances"
TO core_app;
GRANT SELECT, INSERT ON TABLE "user_ban_audit_log" TO core_app;

COMMIT;
