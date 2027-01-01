-- Remittance Agent (Milestone 1a), part 3 of 3: the two starting values Davin set on 2027-01-01.
-- No schema change.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it after parts 1 and 2.
--
-- Why a migration: these values may never be written in code. A reader that finds no row refuses the
-- sale, so the rows must exist before the program is switched on. prisma/seed.ts cannot do it:
-- prisma.production.config.ts has no seed entry, on purpose.
--
-- `remittance_fee_pct` is deliberately NOT here: the admin sets it (10 to 20) before the switch goes
-- on, and until then every sale is refused. The same holds for every other remittance_* setting.
--
-- An existing row is left exactly as the admin set it. SystemConfigHistory gets no row: only the
-- admin page writes it.
--
-- Apply this single file with:
--   npx prisma db execute --file prisma/migrations/20270102020000_seed_remittance_defaults/migration.sql --config prisma.production.config.ts
--   npx prisma migrate resolve --applied 20270102020000_seed_remittance_defaults --config prisma.production.config.ts
--
-- Before applying (read-only):
--   SELECT "key", "value" FROM "SystemConfig" WHERE "key" LIKE 'remittance_%';   -- expect ZERO rows
--
-- Rollback (only while the program is off; every sale is then refused):
--   DELETE FROM "SystemConfig" WHERE "id" IN
--     ('cfg_remittance_monthly_retail_price_usd', 'cfg_remittance_plan_duration_days');

INSERT INTO "SystemConfig" ("id", "key", "value", "valueType", "description", "category", "createdAt", "updatedAt")
VALUES
  (
    'cfg_remittance_monthly_retail_price_usd',
    'remittance_monthly_retail_price_usd',
    '20.00',
    'number',
    'Retail price in USD of the 30-day PRO pass sold through remittance agents',
    'remittance',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'cfg_remittance_plan_duration_days',
    'remittance_plan_duration_days',
    '30',
    'number',
    'Days of PRO one pass sold through a remittance agent gives (28 to 31)',
    'remittance',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("key") DO NOTHING;
