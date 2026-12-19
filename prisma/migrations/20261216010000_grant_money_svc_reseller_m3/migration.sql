-- Reseller program (Milestone 3): least-privilege grants for money-service's Step-Up endpoints
-- and contract crons. No schema change, no row is touched.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- Why: money-service connects as the narrower `money_svc` role, which holds only the grants it
-- was given. The Milestone 3 code reads and writes five Reseller tables, nothing more:
--   "ResellerProfile"     SELECT          payout-details reveal reads the ciphertext; the contract
--                                         crons read the owner's userId. money-service never writes it.
--   "ResellerContract"    SELECT, UPDATE  breach termination, expiry, convenience termination and
--                                         renewal activation move the status (the sealed terms stay
--                                         sealed by the reseller_contract_guard trigger).
--   "ResellerCode"        SELECT, UPDATE  unlock (PENDING_PAYMENT -> ACTIVE), refund and breach
--                                         revoke (-> REVOKED), stale stock reclaim (-> EXPIRED).
--                                         NO INSERT: codes are issued by the monolith only.
--   "ResellerSettlement"  SELECT, UPDATE  confirm and refund. NO INSERT: the monolith creates the
--                                         row (Milestone 5 adds the Stripe Checkout insert).
--   "ResellerAuditLog"    SELECT, INSERT  append-only; the trigger refuses UPDATE and DELETE anyway.
-- Deliberately NOT granted: "ResellerCodeBatch" and "ResellerVideoSubmission" (money-service never
-- touches them), "ResellerViewBonusClaim" (Milestone 4), any DELETE or TRUNCATE, and GRANT ALL.
-- The pre-existing grants money-service already holds on "Subscription", "User" and "OutboxEvent"
-- (the RESELLER_COMP downgrade writes them exactly as the subscription cron does) are not repeated.
--
-- Rollout order (docs/runbooks/railway-services-deploy.md): apply the Milestone 1 migration
-- 20261216000000_add_reseller_program_tables first (this one grants on its tables), then this
-- one, then push `main`, then deploy money-service LAST. Apply this single file with:
--   npx prisma db execute --file prisma/migrations/20261216010000_grant_money_svc_reseller_m3/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20261216010000_grant_money_svc_reseller_m3 --config prisma.production.config.ts
-- Never re-run prisma/roles/roles.sql on production for this (it revokes first, then grants only
-- what it lists).
--
-- Before applying (read-only): confirm the five tables exist (the Milestone 1 migration is
-- applied) and, if you want, the current grants:
--   SELECT table_name, privilege_type FROM information_schema.role_table_grants
--    WHERE grantee = 'money_svc' AND table_name LIKE 'Reseller%' ORDER BY 1, 2;   -- expect ZERO rows
--
-- Rollback (the code then fails closed on a permission error, nothing else changes):
--   REVOKE ALL PRIVILEGES ON TABLE "ResellerProfile", "ResellerContract", "ResellerCode",
--     "ResellerSettlement", "ResellerAuditLog" FROM money_svc;
--
-- Guarded: a database without the role (local, CI, a scratch cluster) is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'money_svc') THEN
    GRANT SELECT ON TABLE "ResellerProfile" TO money_svc;
    GRANT SELECT, UPDATE ON TABLE "ResellerContract", "ResellerCode" TO money_svc;
    GRANT SELECT, UPDATE ON TABLE "ResellerSettlement" TO money_svc;
    GRANT SELECT, INSERT ON TABLE "ResellerAuditLog" TO money_svc;
  END IF;
END
$$;
