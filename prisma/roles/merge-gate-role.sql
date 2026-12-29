-- Read-only role for .github/workflows/merge-gate.yml and
-- check-production-migrations.yml. It can see which migrations are applied and
-- nothing else.
--
-- Run by scripts/ci/setup-merge-gate-role.ps1, which supplies :role_password.
-- Idempotent: running it again sets a new password and the same grants.
-- Rollback: merge-gate-role.rollback.sql

\set ON_ERROR_STOP on

SELECT 'CREATE ROLE merge_gate_ro LOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'merge_gate_ro')
\gexec

ALTER ROLE merge_gate_ro WITH LOGIN PASSWORD :'role_password' CONNECTION LIMIT 5;
ALTER ROLE merge_gate_ro SET default_transaction_read_only = on;

SELECT format('GRANT CONNECT ON DATABASE %I TO merge_gate_ro', current_database())
\gexec
GRANT USAGE ON SCHEMA public TO merge_gate_ro;
GRANT SELECT (migration_name, finished_at, rolled_back_at)
  ON TABLE "_prisma_migrations" TO merge_gate_ro;
