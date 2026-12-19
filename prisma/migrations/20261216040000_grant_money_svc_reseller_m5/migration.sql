-- Reseller program (Milestone 5): the least-privilege grant for money-service's card-only Stripe
-- Checkout endpoint. No schema change, no row is touched.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- Why: money-service connects as the narrower `money_svc` role, which holds only the grants it
-- was given. POST /v1/reseller/stripe-checkout creates the wholesale settlement itself (status
-- PENDING_VERIFICATION, paymentMethod STRIPE_CHECKOUT) and binds the chosen PENDING_PAYMENT codes
-- to it before it calls Stripe, so money-service needs ONE more privilege on ONE table:
--   "ResellerSettlement"  INSERT  (it already holds SELECT, UPDATE from the Milestone 3 grant)
-- Everything else the endpoint and the lockstep webhook touch is already granted: "ResellerProfile"
-- (SELECT), "ResellerContract" (SELECT, UPDATE), "ResellerCode" (SELECT, UPDATE: bind, unlock and
-- revoke), "ResellerAuditLog" (SELECT, INSERT), "SystemConfig" and "ProcessedWebhookEvent".
-- Deliberately NOT granted: "ResellerCodeBatch" and "ResellerVideoSubmission" (money-service never
-- touches them), any DELETE or TRUNCATE, any INSERT on "ResellerCode", and GRANT ALL.
--
-- Rollout order (docs/runbooks/railway-services-deploy.md): apply the Milestone 1 migration
-- 20261216000000_add_reseller_program_tables and the Milestone 3 grant first (INSERT is added on
-- top of the M3 SELECT, UPDATE), then this one, then push `main`, then deploy money-service LAST.
-- Apply this single file with:
--   npx prisma db execute --file prisma/migrations/20261216040000_grant_money_svc_reseller_m5/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20261216040000_grant_money_svc_reseller_m5 --config prisma.production.config.ts
-- Never re-run prisma/roles/roles.sql on production for this (it revokes first, then grants only
-- what it lists).
--
-- Before applying (read-only): confirm the current grant:
--   SELECT privilege_type FROM information_schema.role_table_grants
--    WHERE grantee = 'money_svc' AND table_name = 'ResellerSettlement';   -- expect SELECT, UPDATE
--
-- Rollback (the checkout endpoint then fails closed on a permission error; confirm, refund and the
-- webhook keep working because they hold SELECT, UPDATE):
--   REVOKE INSERT ON TABLE "ResellerSettlement" FROM money_svc;
--
-- Guarded: a database without the role (local, CI, a scratch cluster) is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'money_svc') THEN
    GRANT INSERT ON TABLE "ResellerSettlement" TO money_svc;
  END IF;
END
$$;
