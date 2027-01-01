-- Remittance Agent (Milestone 1a), part 2 of 3: least-privilege grants for money-service.
-- No schema change, no row is touched.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- Why: money-service connects as the narrower `money_svc` role, which holds only the grants it was
-- given, and every privileged remittance action runs there. What it gets, and nothing more:
--   SELECT, INSERT, UPDATE  twelve working tables (country config and queue, agent, rail account,
--                           wallet, top-up, withdrawal, order, proof, fingerprint, appeal, upload intent).
--   SELECT, INSERT          "RemittanceLedgerEntry", "RemittanceAuditLog" and
--                           "RemittanceAgentCreditReview": history is added to, never changed. Triggers
--                           refuse a change to the first two in any case.
-- Deliberately NOT granted: anything on "RemittanceTreasuryLedgerEntry" (Milestone 3 brings its own
-- grant with the import that needs it), any DELETE or TRUNCATE, and GRANT ALL. The grants money_svc
-- already holds on "User", "Subscription", "Payment", "OutboxEvent" and "SystemConfig" are not repeated.
--
-- The monolith and operation-service connect as the table owner, so these grants do not limit them:
-- the triggers of part 1 do.
--
-- Rollout order: apply part 1 (20270102000000_add_remittance_tables) first, then this one. Until it is
-- applied nothing fails: no code reads the tables yet. Apply this single file with:
--   npx prisma db execute --file prisma/migrations/20270102010000_grant_money_svc_remittance/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20270102010000_grant_money_svc_remittance --config prisma.production.config.ts
-- Never re-run prisma/roles/roles.sql on production for this (it revokes first, then grants only
-- what it lists; the same lines are in it).
--
-- Before applying (read-only): confirm the grantee holds nothing on the new tables yet:
--   SELECT table_name, privilege_type FROM information_schema.role_table_grants
--    WHERE grantee = 'money_svc' AND table_name LIKE 'Remittance%' ORDER BY 1, 2;   -- expect ZERO rows
--
-- Rollback (remittance code then fails closed on a permission error, nothing else changes):
--   REVOKE ALL PRIVILEGES ON TABLE "RemittanceCountryConfig", "RemittanceCountryQueue", "RemittanceAgent",
--     "RemittanceAgentRailAccount", "RemittanceAgentWallet", "RemittanceAgentTopup",
--     "RemittanceAgentWithdrawal", "RemittanceOrder", "RemittancePaymentProof", "RemittanceSlipFingerprint",
--     "RemittanceDisputeAppeal", "RemittanceProofUploadIntent", "RemittanceLedgerEntry",
--     "RemittanceAuditLog", "RemittanceAgentCreditReview" FROM money_svc;
--
-- Guarded: a database without the role (local, CI, a scratch cluster) is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'money_svc') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE "RemittanceCountryConfig", "RemittanceCountryQueue", "RemittanceAgent", "RemittanceAgentRailAccount", "RemittanceAgentWallet", "RemittanceAgentTopup", "RemittanceAgentWithdrawal", "RemittanceOrder", "RemittancePaymentProof", "RemittanceSlipFingerprint", "RemittanceDisputeAppeal", "RemittanceProofUploadIntent" TO money_svc;
    GRANT SELECT, INSERT ON TABLE "RemittanceLedgerEntry", "RemittanceAuditLog", "RemittanceAgentCreditReview" TO money_svc;
  END IF;
END
$$;
