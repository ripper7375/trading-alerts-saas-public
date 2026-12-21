-- User-ban system (UB-1a), part 3 of 3: least-privilege grants on the new tables.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- What it grants, to core_app only (guarded: a no-op when the role does not exist, or when a runtime
-- connects as the table owner):
--   SELECT, INSERT, UPDATE on user_ban_cases, security_signals, user_ban_appeals, device_records,
--     device_user_links, blocked_identities, signup_block_events, signup_allowances;
--   SELECT, INSERT only on user_ban_audit_log: it is append-only, the application never updates a row.
-- Deliberately NOT granted: DELETE and TRUNCATE on any of them (UB-7 adds the retention jobs and their grants
-- in its own migration), GRANT ALL, and anything to money_svc (money-service only reads
-- "User"."accountStatus", which its existing table grant on "User" already covers).
--
-- Rollout order: apply after part 2. Until it is applied, nothing fails: no code reads the tables yet.
-- Never re-run prisma/roles/roles.sql on production for this (it revokes first, then grants only what it
-- lists; the same lines are in it).
-- Apply this single file with:
--   npx prisma db execute --file prisma/migrations/20261221050000_grant_user_ban_tables/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20261221050000_grant_user_ban_tables --config prisma.production.config.ts
--
-- Before applying (read-only): confirm the grantee holds nothing on the new tables yet:
--   SELECT table_name, privilege_type FROM information_schema.role_table_grants
--   WHERE grantee = 'core_app' AND table_name IN ('user_ban_cases','security_signals','user_ban_appeals',
--     'user_ban_audit_log','device_records','device_user_links','blocked_identities',
--     'signup_block_events','signup_allowances');                            -- expect ZERO rows
--
-- Rollback (the ban features then fail closed on a permission error):
--   REVOKE ALL ON TABLE user_ban_cases, security_signals, user_ban_appeals, user_ban_audit_log,
--     device_records, device_user_links, blocked_identities, signup_block_events, signup_allowances
--     FROM core_app;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'core_app') THEN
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
  END IF;
END
$$;
