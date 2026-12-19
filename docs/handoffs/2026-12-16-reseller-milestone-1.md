# Handoff — Reseller Program Milestone 1 (schema, triggers, template helper, dynamic SystemConfig)

- **Date:** 2026-12-16 · **Role:** Executor (Claude Code) · **Branch:** `feat/reseller-architecture` (base `c0f81841`)
- **Worktree:** `.claude/worktrees/reseller-architecture` only. Nothing was created, edited, staged, committed,
  stashed or pushed in the main checkout. **Nothing is committed** (Davin has not asked).
- **Design:** `davintrade-reseller-program/reseller-architecture-design.md` v2.0, Milestone 1 (§9) only.
- **Status:** implemented and verified locally (commands below). Not applied to any database other than a scratch cluster.

## Rule 1 / Rule 7 gate result

Read `non-negotiables.md`, `environment-gotchas.md`, `database-traps.md`, design §1–§4, §6, §7, §9, §10 and cross-checked
the schema/SQL against live code (`PrivateOffer` migration header, `prepaid-schema-sync.test.ts` header test, `SystemConfig` /
`SystemConfigHistory` at `schema.prisma:1440/1469`, `requireAdmin()` at `lib/auth/session.ts:354+`, the disbursement settings
route, the figures guard). **No blocker found**; proceeded. The full review doc (67 KB) was not re-read in full; H-01..H-09
were checked through what the v2.0 design states for each.

## What changed (all inside the worktree)

| Area               | File                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema             | `prisma/non-market-data/schema.prisma` (+400 lines, 8 models)                                                                                                                   |
| Migration          | `prisma/migrations/20261216000000_add_reseller_program_tables/migration.sql` (new)                                                                                              |
| Config reader      | `lib/reseller/config.ts` (new)                                                                                                                                                  |
| Agreement template | `lib/reseller/agreement-template.ts` (new)                                                                                                                                      |
| Admin API          | `app/api/admin/settings/reseller/route.ts` (new)                                                                                                                                |
| Admin UI           | `app/admin/settings/reseller/page.tsx` (new)                                                                                                                                    |
| Nav                | `app/admin/layout.tsx` (+ `reseller-settings`, `nav.admin.reseller_settings`, fallback `Reseller Settings`)                                                                     |
| Docblock           | `app/admin/system/config-history/page.tsx` (lists `/api/admin/settings/reseller` as a writer)                                                                                   |
| Seed               | `prisma/seed.ts` (idempotent `update: {}` upserts; `reseller_program_enabled: 'false'`)                                                                                         |
| Guard              | `__tests__/lib/systemconfig-figures-guard.test.ts` (+5 tests)                                                                                                                   |
| Tests (new)        | `__tests__/lib/reseller/{config,agreement-template,reseller-schema-sync}.test.ts`, `reseller-migration.pg.spec.ts` (gated), `__tests__/app/api/admin/settings/reseller.test.ts` |

Untouched on purpose: `.claude/state/*`, router files, `lib/auth/*`, `app/api/auth/*`, `lib/security/*`, `lib/email/*`,
`operation-service/**`, `money-service/**` (zero Reseller models, zero grants, `roles.sql` unchanged), and the
`User`/`Subscription`/`UserSession`/`LoginHistory`/`SecurityAlert` schemas.

## Decisions taken inside Milestone 1

- **Seeded keys:** the seed writes the 9 non-money keys. The 4 money keys are deliberately **not** seeded (no default anywhere).
  `reseller_program_enabled` is `'false'`.
- **PATCH enable rule:** `enabled: true` is refused (`400 RESELLER_PRICING_UNSET`) only when the request itself sets it while a money key
  is unset on the **merged** state, so one request can save the last money key and enable. Switching the program **off** is always allowed.
- **`oldValue: '(unset)'`** is written on the first write of **any** `reseller_*` key that has no row yet (not only money keys).
- **Canonical storage:** money and `minGeoSharePct` are stored with 2 decimals (`"8.00"`), countries as a JSON array string.
- **Template version:** `AGREEMENT_TEMPLATE_VERSION = 'v3.1'` (the design's example). Bump it when the parameterized template wording changes.
- **Schedule A hash** covers: template version and language, schema version, pricing mode, term (UTC ISO), all 11 commercial figures,
  sorted countries, governing jurisdiction, local court venue. Same terms give the same hash whatever the input shape.
- **No `server-only` split:** `lib/reseller/config.ts` holds definitions and readers together; the client page gets bounds from the GET response.

## Deviations / open items (for the Advisor and Davin)

1. **`.docx` templates not touched.** `DavinTrade_LLC_Reseller_Agreement_EN-v3.docx` / `TH-v3.docx` are not in this worktree (untracked folder in the
   main checkout). Parameterizing them so every figure lives only in Schedule A remains a **manual/scripted follow-up**.
   `computeScheduleASha256()` / `formatScheduleASummary()` are ready for it; Milestone 3 binds a signed PDF to the contract with them.
2. **No advisory lock in PATCH.** The version check and writes run in one `$transaction` (precedent: disbursement settings), but two admins saving in the
   same instant can still both pass the check. No `pg_advisory_xact_lock` precedent exists in the repo and Prisma raw-`void` handling is untested, so I did not add one.
3. **`prisma migrate diff` reports the two composite FKs as drift** (`ResellerCode_contract_reseller_fk`, `ResellerCode_settlement_price_fk`) because Prisma cannot express them.
   CHECKs, triggers and partial indexes are not reported. Anyone using `migrate diff` as a gate will see these two lines; they are intentional.
4. **Design nits, no change needed:** `ON DELETE RESTRICT` surfaces as SQLSTATE `23001` (not `23503`); the guard triggers fire before CHECKs, so a bad status on INSERT of a
   code is `23001`, not `23514`. The pg spec asserts the real codes.
5. **Main checkout is behind computer 2** (HEAD guard: `c0f81841` here vs `0f473cec`). Davin must run the realign (message A of
   `davintrade-node-issue-and-git-sync-bw-2-machines/INPUTS-from-computer-2.md`) before anything is merged or pushed; I ran no writing git command in the main checkout.
6. **`prisma.config.ts`-level apply is Davin's:** the rollout in design §9 still applies (staging rehearsal, then `prisma db execute` + `migrate resolve` on prod). The program ships dark.

## Verification (all run in the worktree; `NO_COLOR=1`, `NODE_NO_WARNINGS=1`)

| Step                                                                                                                                        | Command                                                                                                                                                                                | Result                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Install                                                                                                                                     | `npx -y pnpm@10 install --frozen-lockfile --ignore-scripts`                                                                                                                            | exit 0 (17 m 1.6 s; the worktree had no `node_modules`)                                                                           |
| Prisma client                                                                                                                               | `npx -y pnpm@10 run prisma:generate`                                                                                                                                                   | exit 0, `v7.9.1`, written to the worktree's `node_modules/.prisma/non-market-client`                                              |
| Types package                                                                                                                               | `npm run build --prefix packages/types`                                                                                                                                                | exit 0 (skipped by `--ignore-scripts`; without it 2 unrelated `lib/platform` suites fail to resolve `@trading-alerts/types/tier`) |
| `npx tsc --noEmit`                                                                                                                          | root                                                                                                                                                                                   | exit 0                                                                                                                            |
| Tests via temp tsconfig                                                                                                                     | `tsc -p` (extends root, includes the new tests; file deleted afterwards)                                                                                                               | exit 0                                                                                                                            |
| ESLint                                                                                                                                      | `npx eslint app/api/admin/settings/reseller app/admin/settings/reseller lib/reseller app/admin/layout.tsx app/admin/system/config-history/page.tsx`                                    | exit 0                                                                                                                            |
| Prettier                                                                                                                                    | `prettier --check --end-of-line auto` on all changed/new files                                                                                                                         | "All matched files use Prettier code style!"                                                                                      |
| `config.test.ts`                                                                                                                            | `npx jest --coverage=false --silent`                                                                                                                                                   | 1 suite, **21 passed**                                                                                                            |
| `reseller.test.ts` (route)                                                                                                                  | same                                                                                                                                                                                   | 1 suite, **30 passed**                                                                                                            |
| `reseller-schema-sync.test.ts`                                                                                                              | same                                                                                                                                                                                   | 1 suite, **30 passed**                                                                                                            |
| `agreement-template.test.ts`                                                                                                                | same                                                                                                                                                                                   | 1 suite, **24 passed**                                                                                                            |
| `systemconfig-figures-guard.test.ts`                                                                                                        | same                                                                                                                                                                                   | 1 suite, **11 passed**                                                                                                            |
| Neighbouring suites (billing/stripe/trial/offers/transfer/user-session/platform/engine4/affiliate migration-sync, `lib/i18n`, disbursement) | one `jest` run of 76 suites                                                                                                                                                            | 74 passed, 2 failed for the missing types build; after the types build `__tests__/lib/platform`: **18 suites, 626 passed**        |
| Scratch PG 18.7                                                                                                                             | `initdb -A trust -E UTF8 --locale=C`, `Start-Process postgres.exe` hidden on `127.0.0.1:55432`, `pg_isready` polled; `psql -v ON_ERROR_STOP=1 -f migration.sql` into an empty database | exit 0 (8 tables, 7 partial indexes, 2 composite FKs, all CHECKs, 4 functions, 5 triggers applied)                                |
| Gated pg spec                                                                                                                               | `CYCLE_PG_URL=postgres://postgres@127.0.0.1:55432/reseller_m1 CYCLE_PG_ALLOW_WIPE=yes npx jest --coverage=false --testMatch '**/__tests__/lib/reseller/*.pg.spec.ts'`                  | 1 suite, **32 passed**; without the variables: 32 skipped                                                                         |
| Cleanup                                                                                                                                     | `pg_ctl stop -D <scratch>\pgdata -m fast` (stop only, never `pg_ctl start`)                                                                                                            | cluster stopped                                                                                                                   |

What the pg spec proves against the real database: audit log refuses `UPDATE`, `DELETE`, `TRUNCATE` while `ON DELETE SET NULL` still clears `resellerId`;
contract terms are sealed after DRAFT and only legal status edges pass; settlement price stamp is sealed and `CONFIRMED` needs cash `>=` total;
code unlock needs a `CONFIRMED` settlement of the same reseller, contract and unit price; composite FKs refuse a foreign contract and a price mismatch;
a duplicate slip hash / transaction reference / claim / screenshot hash is `23505` until the earlier row is `REJECTED`, then re-submission passes.

Not run: the whole `npm run test:ci` suite and `npm run build` (not asked; the change adds no route outside `/admin` and the admin API, and tsc/eslint are clean).

## Final state

- `git status` (worktree): modified `__tests__/lib/systemconfig-figures-guard.test.ts`, `app/admin/layout.tsx`, `app/admin/system/config-history/page.tsx`,
  `prisma/non-market-data/schema.prisma`, `prisma/seed.ts`; new `__tests__/app/api/`, `__tests__/lib/reseller/`, `app/admin/settings/reseller/`,
  `app/api/admin/settings/reseller/`, `lib/reseller/`, `prisma/migrations/20261216000000_add_reseller_program_tables/`, this handoff; plus the two pre-existing
  untracked review docs and `davintrade-reseller-program/`.
- `next-env.d.ts`: not modified (`git checkout -- next-env.d.ts` run anyway, nothing to revert).
- Not committed, not pushed, no migration applied to `<STAGING_DB>` or `<PROD_DB>`.

## Next (Milestone 2 prerequisites)

Parameterize the two `.docx` files; decide when to rebase on the realigned `main`; then Milestone 2 (prepaid lifecycle, Stripe guards, `/redeem`).
