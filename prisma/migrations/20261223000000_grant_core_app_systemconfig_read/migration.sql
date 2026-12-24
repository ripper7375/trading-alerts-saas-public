-- operation-service reads the admin's PRO alert limit (SystemConfig `pro_max_alerts`).
-- No schema change, no row is touched.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- Why: MIGRATE_ALERTS_CRUD is on in production, so alerts are created by operation-service, which
-- connects as core_app. core_app has no privilege on "SystemConfig"; without this grant every
-- alert creation fails with "permission denied".
-- Read only: admin settings are written by the monolith.
--
-- Rollout order: apply this grant FIRST, then push `main`, then deploy operation-service.
--
-- Rollback: REVOKE SELECT ON TABLE "SystemConfig" FROM core_app;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'core_app') THEN
    GRANT SELECT ON TABLE "SystemConfig" TO core_app;
  END IF;
END
$$;
