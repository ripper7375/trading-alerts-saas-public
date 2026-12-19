-- Reseller program (Milestone 4): the least-privilege grant for money-service's Step-Up View Bonus
-- decision endpoint and the reseller-sla-alerts cron. No schema change, no row is touched.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- Why: money-service connects as the narrower `money_svc` role, which holds only the grants it
-- was given. The Milestone 4 code adds ONE table:
--   "ResellerViewBonusClaim"  SELECT, UPDATE  POST /v1/reseller/bonus-claims/:claimId/decide moves
--                             a claim SUBMITTED / UNDER_REVIEW -> APPROVED -> PAID or REJECTED and
--                             stamps the verified views, the bonus, the due date and the payout
--                             reference; the SLA cron reads the APPROVED claims near their due date.
--                             NO INSERT: claims are created by the monolith (the admin uploads the
--                             Day-30 analytics screenshot there). NO DELETE, NO TRUNCATE.
-- The decision also reads "ResellerContract" (minGeoSharePct) and "ResellerProfile" (taxDocStatus,
-- userId), and the SLA cron reads "ResellerCode" and writes "ResellerAuditLog" and "ReminderSend":
-- money_svc already holds those (Milestone 3 grants, and the reminder table the payment-reminder
-- job writes), so nothing is repeated here.
-- Deliberately NOT granted: "ResellerVideoSubmission" (it holds the encrypted Spark Ads /
-- Partnership Ads authorization codes; only the monolith opens them) and "ResellerCodeBatch".
--
-- Rollout order (docs/runbooks/railway-services-deploy.md): apply the Milestone 1 migration
-- 20261216000000_add_reseller_program_tables and the Milestone 3 grant first (this one grants on
-- a table the first one creates), then this one, then push `main`, then deploy money-service LAST.
-- Apply this single file with:
--   npx prisma db execute --file prisma/migrations/20261216030000_grant_money_svc_reseller_m4/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20261216030000_grant_money_svc_reseller_m4 --config prisma.production.config.ts
-- Never re-run prisma/roles/roles.sql on production for this (it revokes first, then grants only
-- what it lists).
--
-- Before applying (read-only): confirm the table exists (the Milestone 1 migration is applied) and,
-- if you want, the current grants:
--   SELECT privilege_type FROM information_schema.role_table_grants
--    WHERE grantee = 'money_svc' AND table_name = 'ResellerViewBonusClaim';   -- expect ZERO rows
--
-- Rollback (the decision endpoint then fails closed on a permission error, nothing else changes):
--   REVOKE ALL PRIVILEGES ON TABLE "ResellerViewBonusClaim" FROM money_svc;
--
-- Guarded: a database without the role (local, CI, a scratch cluster) is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'money_svc') THEN
    GRANT SELECT, UPDATE ON TABLE "ResellerViewBonusClaim" TO money_svc;
  END IF;
END
$$;
