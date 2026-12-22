-- Reseller View Bonus v2, Milestone 4: the least-privilege grant for money-service's monthly Wise
-- payout batches, recipient endpoints and webhook reducer. No schema change, no row is touched.
--
-- NOT APPLIED by the Executor. Davin applies it, right after 20261222030000_reseller_view_bonus_v2_m4.
--
-- Why: money-service connects as `money_svc`. The M4 code reads and writes the four new tables:
--   "ResellerWiseRecipient"  the reseller's payout destination (no bank detail is stored)
--   "ResellerPayoutBatch"    the monthly run
--   "ResellerPayoutItem"     one reseller's share of a run
--   "ResellerWiseTransfer"   the Wise transfer and its state
-- SELECT, INSERT, UPDATE only: never DELETE, never TRUNCATE, never GRANT ALL.
-- Still NOT granted: "ResellerVideoSubmission", "ResellerBonusAiReview",
-- "ResellerPlatformConnection", "ResellerBonusEvidenceUpload", "ResellerCodeBatch".
--
-- Apply this single file with:
--   npx prisma db execute --file prisma/migrations/20261222040000_grant_money_svc_reseller_view_bonus_m4/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20261222040000_grant_money_svc_reseller_view_bonus_m4 --config prisma.production.config.ts
-- Never re-run prisma/roles/roles.sql on production for this (it revokes first).
--
-- Before applying (read-only): expect ZERO rows
--   SELECT table_name, privilege_type FROM information_schema.role_table_grants
--    WHERE grantee = 'money_svc' AND table_name IN ('ResellerWiseRecipient', 'ResellerPayoutBatch',
--          'ResellerPayoutItem', 'ResellerWiseTransfer');
--
-- Rollback (the M4 endpoints then fail closed on a permission error):
--   REVOKE ALL PRIVILEGES ON TABLE "ResellerWiseRecipient", "ResellerPayoutBatch",
--     "ResellerPayoutItem", "ResellerWiseTransfer" FROM money_svc;
--
-- Guarded: a database without the role (local, CI, a scratch cluster) is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'money_svc') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE "ResellerWiseRecipient", "ResellerPayoutBatch", "ResellerPayoutItem", "ResellerWiseTransfer" TO money_svc;
  END IF;
END
$$;
