-- Reseller program hardening (2026-12-21): the least-privilege grant for money-service's Step-Up
-- payout-wallet endpoint. No schema change, no row is touched.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- Why: changing the TRC-20 wallet the View Bonus is paid to now needs a fresh authenticator code.
-- The Step-Up token is spent in money-service (StepUpGuard), so
-- POST /v1/reseller/resellers/:id/payout-wallet writes the wallet itself. money-service holds only
-- SELECT on "ResellerProfile", so it needs ONE more privilege on ONE column:
--   "ResellerProfile"."payoutWalletTrc20"  UPDATE   (a COLUMN grant, not a table grant)
-- Its audit row (PAYOUT_WALLET_UPDATED) goes through the "ResellerAuditLog" INSERT it already holds.
-- Deliberately NOT granted: UPDATE on any other "ResellerProfile" column (the encrypted payout and
-- tax details, the status, the notes and the registered wallet stay monolith-only), any table-level
-- UPDATE, INSERT, DELETE or TRUNCATE on the table, and GRANT ALL.
--
-- Rollout order (docs/runbooks/railway-services-deploy.md): apply this grant FIRST, then push
-- `main`, then deploy money-service LAST. Until money-service is deployed the monolith's new route
-- answers with money-service's 404 and changes nothing; until this grant is applied the endpoint
-- fails closed on a permission error (the Step-Up token is spent, the wallet is unchanged).
-- Apply this single file with:
--   npx prisma db execute --file prisma/migrations/20261221010000_grant_money_svc_reseller_payout_wallet/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20261221010000_grant_money_svc_reseller_payout_wallet --config prisma.production.config.ts
-- Never re-run prisma/roles/roles.sql on production for this (it revokes first, then grants only
-- what it lists; the same line is in it).
--
-- Before applying (read-only): confirm money_svc holds no column privilege on the table yet:
--   SELECT column_name, privilege_type FROM information_schema.column_privileges
--    WHERE grantee = 'money_svc' AND table_name = 'ResellerProfile'
--      AND privilege_type = 'UPDATE';                                   -- expect no rows
--
-- Rollback (the endpoint then fails closed on a permission error; every other reseller route keeps
-- working because it holds SELECT):
--   REVOKE UPDATE ("payoutWalletTrc20") ON TABLE "ResellerProfile" FROM money_svc;
--
-- Guarded: a database without the role (local, CI, a scratch cluster) is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'money_svc') THEN
    GRANT UPDATE ("payoutWalletTrc20") ON TABLE "ResellerProfile" TO money_svc;
  END IF;
END
$$;
