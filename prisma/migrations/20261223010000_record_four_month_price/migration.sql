-- Record the four-month PRO price that is on sale today in SystemConfig. No schema change.
--
-- NOT APPLIED by the Executor (CLAUDE.md: the Executor never applies a migration to a live
-- database). Davin applies it BEFORE `main` is pushed.
--
-- Why: checkout now refuses a plan whose price SystemConfig has no row for, instead of using a
-- price written in code. The four-month plan was launched reading a code default (80, "no row
-- needed"), so the row may not exist; without it that plan shows no price and cannot be bought.
-- The other price rows exist: the live values differ from the old code defaults.
--
-- An existing row is left exactly as the admin set it. If the price on sale is no longer 80 when
-- this is applied, the row already exists and nothing changes.
--
-- Rollback: none needed (the previous code read the same value).

INSERT INTO "SystemConfig" ("id", "key", "value", "valueType", "description", "category", "createdAt", "updatedAt")
VALUES (
  'cfg_affiliate_four_month_price',
  'affiliate_four_month_price',
  '80',
  'number',
  'Four-month PRO subscription price in USD (billed once every four months)',
  'affiliate',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO NOTHING;
