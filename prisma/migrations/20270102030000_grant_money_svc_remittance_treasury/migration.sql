-- Remittance Agent (Milestone 3): money-service may read and add treasury ledger rows.
-- No schema change, no row is touched.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- Why: the treasury import (POST /api/admin/remittance/treasury/import) runs inside money-service
-- (design rev 5.3, section 10.5, item 7), which connects as the narrower `money_svc` role. Milestone
-- 1a left this one table without a grant on purpose. What it gets, and nothing more:
--   SELECT, INSERT   "RemittanceTreasuryLedgerEntry". An imported row is never changed: its match
--                    status is decided when it is inserted. No UPDATE, no DELETE, no GRANT ALL.
--
-- The monolith and operation-service connect as the table owner, so this grant does not limit them.
--
-- Rollout order: after 20270102000000_add_remittance_tables and
-- 20270102010000_grant_money_svc_remittance. Apply it before money-service serves the Milestone 3
-- routes; without it only the treasury import fails (permission error), nothing else. Apply this
-- single file with:
--   npx prisma db execute --file prisma/migrations/20270102030000_grant_money_svc_remittance_treasury/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20270102030000_grant_money_svc_remittance_treasury --config prisma.production.config.ts
-- Never re-run prisma/roles/roles.sql on production for this (it revokes first, then grants only
-- what it lists; the same line is in it).
--
-- Before applying (read-only): confirm the grantee holds nothing on the table yet:
--   SELECT privilege_type FROM information_schema.role_table_grants
--    WHERE grantee = 'money_svc' AND table_name = 'RemittanceTreasuryLedgerEntry';   -- expect ZERO rows
--
-- Rollback (the treasury import then fails closed on a permission error, nothing else changes):
--   REVOKE ALL PRIVILEGES ON TABLE "RemittanceTreasuryLedgerEntry" FROM money_svc;
--
-- Guarded: a database without the role (local, CI, a scratch cluster) is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'money_svc') THEN
    GRANT SELECT, INSERT ON TABLE "RemittanceTreasuryLedgerEntry" TO money_svc;
  END IF;
END
$$;
