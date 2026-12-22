# Reseller View Bonus v2: Milestone 1 completion handoff (2026-12-22)

**Status:** M1 built and verified locally. Committed (`c85a08dd`); not pushed, merged, deployed, or applied to
`<STAGING_DB>` / `<PROD_DB>`. The v3.3 agreement cannot be created through any route yet.

- Worktree `D:\SaaS\.claude\worktrees\reseller-m1`, branch `feat/reseller-view-bonus-m1`.
- Base: `origin/main` `fe1c2048`.
- Spec: `davintrade-reseller-program/reseller-view-bonus-v2-architecture-addendum.md` v2.0 (untracked, in
  `D:\SaaS`). Review it answers: `2026-12-22-reseller-view-bonus-v2-claude-review.md` (also untracked).
- **Migration:** `20261222000000_reseller_view_bonus_v2_m1`.

## Rollout order (read before any deploy)

1. Keep the reseller program switched off.
2. Run the pre-check queries in the migration header, then apply the migration.
3. Deploy the monolith and money-service immediately after. The new columns are `NOT NULL` with no
   default, so the old code **cannot insert a contract or a claim** in between.

No new `money_svc` grant is needed. Rollback steps are in the migration header.

## What M1 does

- Schema: eight new contract terms, `bonusGeoMode` on claims, `canonicalPostId` with a partial unique
  index; `reseller_contract_guard()` seals the new terms after `DRAFT`. Existing rows are backfilled
  with v3.1 / v3.2 terms and the column defaults are then dropped.
- Settings: 20 reseller keys; `viewBonusWindowDays` now 1 to 90.
- Five platforms, gated by `contract.allowedPlatforms`; `publishedUrl` host allowlist and post id;
  X video check in the pre-publish review.
- Claim window, one-time 7 days after a rejection, per-contract video cap under a row lock, geo mode
  stamped on the claim.
- money-service: geo share required only for `VIEWS_AND_GEO`; `payoutDueAt` follows the payout term.
- Agreement: version-aware Schedule A hash (pinned v3.1 hash test), templates and placeholders per
  version, new v3.3 EN / TH files. **v3.1 stays the version for new drafts (R3).**

## Verification (final run)

| Check                                                                  | Exit  | Result                               |
| ---------------------------------------------------------------------- | ----- | ------------------------------------ |
| Prisma generate: root non-market-data, root market-data, money-service | 0 0 0 |                                      |
| `npm run validate:types`                                               | 0     |                                      |
| `npm run validate:lint`                                                | 0     |                                      |
| money-service `tsc --noEmit`                                           | 0     |                                      |
| Root Jest, whole suite                                                 | 0     | 883 suites, 27624 passed, 67 skipped |
| money-service Jest, whole suite                                        | 0     | 92 suites, 1735 passed, 43 skipped   |
| `compulsory-translation-coverage.test.ts`                              | 0     | 20 passed                            |
| PG `reseller-migration.pg.spec.ts`                                     | 0     | 35 passed                            |
| PG crypto-ledger, directory, portal, redeem, report-sold, usdt         | 0     | 46 passed                            |
| PG money-service `reseller.pg.spec.ts`                                 | 0     | 43 passed                            |
| PG `application.pg.spec.ts`                                            | **1** | 16 failed, 2 passed (pre-existing)   |
| Prettier check on every changed `.ts` / `.tsx` / `.json`               | 0     |                                      |

- **`application.pg.spec.ts`:** its `wallet()` helper builds addresses with no checksum, which the
  validator added in `0d3b8baa` refuses. A temporary copy with valid addresses passed 18 of 18 against
  this code, then was deleted. The spec itself is unchanged.
- **`generate:api-client` (money-service part):** the only API difference was
  `/v1/reseller/resellers/{id}/payout-wallet`, already on `main` and not from M1, so the two generated
  files were restored. operation-service was not changed or regenerated.
- **Scratch database notes:** the money-service PG spec also needs `SELECT` on `SystemConfig` and
  access to `ProcessedWebhookEvent` for `money_svc` (its header does not say so);
  `application.pg.spec.ts` needs a `core_app` role. The scratch server was stopped.

**Not checked:** no screen was viewed in a browser (the worktree has no `.env`); the v3.3 files were not
opened in Word; nothing ran against live services.

## Deviations and decisions to review

1. The worktree is a sparse checkout without `seed-code/` (full checkout failed: path too long). This
   turned on `extensions.worktreeConfig` in the shared repository config.
2. Short and share links are refused on publish, because no post id can be read from them.
3. A v3.1 draft always gets the original terms, whatever the admin settings say. The new settings take
   effect only for v3.3 drafts.
4. The X video-only check is a review input kept in the audit row; there is no column for it.
5. Posts published before this migration keep `canonicalPostId` `NULL`, so they are not covered by the
   duplicate check.
6. The v3.3 files still name the LLC (the M0 wording change is deferred).
7. v3.3 clause wording and the non-English strings are **drafts**: Davin / counsel and a native reader
   should read them.
8. Admin labels that say "Day-30" were left, although the window can now differ.

## Must be done before v3.3 is switched on

- M2: claim submission must enforce `bonusEvidenceMode` (`VIDEO_RECORDING` is stored but not enforced).
- Switch the draft version through the `templateVersion` parameter of `createDraftContract`
  (`DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION` in `lib/reseller/agreement-template.ts`).
- `publishedAt` is still typed by the reseller and now decides the claim deadline (review item 11):
  check it against the recording or YouTube's date.
- Privacy notice for AI processing of recordings (R17; the open PDPA review).

## Files changed

**New**

- `prisma/migrations/20261222000000_reseller_view_bonus_v2_m1/migration.sql`
- `lib/reseller/bonus-terms.ts`
- `money-service/src/reseller/payout-due.ts`
- `lib/reseller/templates/DavinTrade_LLC_Reseller_Agreement_EN-v3.3.docx`, `..._TH-v3.3.docx`
- this file

**Schema:** `prisma/non-market-data/schema.prisma`, `money-service/prisma/schema.prisma`

**`lib/reseller/`:** `admin-schemas`, `agreement-docx`, `agreement-template`, `application-constants`,
`bonus-ops`, `config`, `contract-ops`, `portal-ops`, `serializers`, `urls`, `video-ops` (all `.ts`)

**`app/`:** `admin/resellers/page.tsx`, `admin/resellers/[id]/_tabs/{bonuses,videos}.tsx`,
`admin/resellers/_lib/types.ts`, `admin/settings/reseller/page.tsx`,
`api/admin/resellers/[id]/contracts/[contractId]/draft-docx/route.ts`,
`api/admin/settings/reseller/route.ts`

**`components/reseller/`:** `dashboard/{bonus-tab.tsx,labels.ts,overview-tab.tsx,videos-tab.tsx}`,
`directory/directory-card.tsx`

**money-service `src/reseller/`:** `reseller-admin.controller.ts`, `reseller-bonus.service.ts`,
`reseller.constants.ts`, and specs `reseller-admin.controller.spec.ts`,
`reseller-bonus.service.spec.ts`, `reseller.pg.spec.ts`

**i18n:** `lib/i18n/dictionaries/` `ar de en-GB en-US es fr hi id it ja ko ms-MY pt pt-BR th tr ur vi
zh zh-TW` (`.json`), `scripts/i18n-identical-ok.json`

**Root tests:** `__tests__/app/admin/reseller-m4-tabs.test.tsx`;
`__tests__/app/api/admin/resellers/report-sold-and-draft-docx-routes.test.ts`;
`__tests__/app/api/admin/settings/reseller.test.ts`; `__tests__/lib/reseller/`
`{agreement-docx,agreement-template,bonus-ops,config,contract-ops,portal-ops,reseller-schema-sync,urls-and-storage,video-ops}.test.ts`
and `{crypto-ledger,directory,portal,redeem,report-sold,reseller-migration,usdt}.pg.spec.ts`

**State:** `.claude/state/current-state.md`, `.claude/state/waiting-on.md`,
`.claude/state/history/2026-12-sessions.md`
