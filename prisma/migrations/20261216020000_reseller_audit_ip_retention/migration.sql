-- Reseller program (Milestone 3): let the 90-day retention job clear "ResellerAuditLog"."ipAddress".
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it; see "Rollout order" below.
--
-- Why this file exists: the Milestone 1 trigger function "reseller_audit_append_only" refuses every
-- UPDATE of "ResellerAuditLog" except the ON DELETE SET NULL of "resellerId". The design (section 8,
-- C-07 / H-10) also requires the client address of an audit row to be cleared 90 days after it was
-- written (/api/cron/reseller-retention). Without this change that UPDATE is refused and the
-- retention job can never clear an address.
--
-- What it does: replaces ONE function body (CREATE OR REPLACE; the five triggers keep pointing at
-- it) so that, besides the existing "resellerId" case, an UPDATE is allowed when it changes
-- "ipAddress" from a value to NULL and nothing else (every other column identical). Every other
-- UPDATE, every DELETE and TRUNCATE stay refused. No table, column, row or grant changes.
--
-- Rollout order (docs/runbooks/railway-services-deploy.md): after the Milestone 1 migration
-- 20261216000000_add_reseller_program_tables. It is independent of the money_svc grant migration.
-- The retention job treats a refusal as "not yet applied" and reports it; nothing breaks before it.
--   npx prisma db execute --file prisma/migrations/20261216020000_reseller_audit_ip_retention/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20261216020000_reseller_audit_ip_retention --config prisma.production.config.ts
--
-- Before applying (read-only): SELECT proname FROM pg_proc WHERE proname = 'reseller_audit_append_only';
--   -- expect 1 row (the Milestone 1 function).
--
-- Rollback: re-run the CREATE OR REPLACE FUNCTION body of
-- prisma/migrations/20261216000000_add_reseller_program_tables/migration.sql
-- ("reseller_audit_append_only"); the retention job then reports the refusal again.

CREATE OR REPLACE FUNCTION "reseller_audit_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        -- ON DELETE SET NULL of "resellerId" (every other column identical).
        IF OLD."resellerId" IS NOT NULL
           AND NEW."resellerId" IS NULL
           AND (to_jsonb(NEW) - 'resellerId') = (to_jsonb(OLD) - 'resellerId') THEN
            RETURN NEW;
        END IF;
        -- 90-day retention: the client address may be cleared, and nothing else may change.
        IF OLD."ipAddress" IS NOT NULL
           AND NEW."ipAddress" IS NULL
           AND (to_jsonb(NEW) - 'ipAddress') = (to_jsonb(OLD) - 'ipAddress') THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'ResellerAuditLog is append-only: % refused', TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$;
