# Free Sample Code Redemption, M1 (Data and Issuing): handoff

**Date:** 2026-12-22 · **Executor:** Claude Code (Sonnet 5.6)

**State:** committed and pushed as two **Draft** PRs on Davin's instruction. Nothing is merged,
applied to production or switched on.

- **PR 1A** (migration): https://github.com/ripper7375/trading-alerts-saas-public/pull/638
- **PR 1B** (code): the PR that adds this file, stacked on PR 1A.

**Merge verdict: `DO NOT MERGE`** for PR 1A until Davin has applied the migration, and for PR 1B
until PR 1A is applied and merged.

## 1. Baseline

| Item                     | Value                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `origin/main` at CONFIRM | `d16c42d56b6fda3492f99c67cfc7f8a80a3c9d1c` (same SHA the order was checked against)                   |
| `origin/main` at commit  | `7480bcf3b9762331a0ebfd96e9f8f2abb2bf9b9c` (moved by a lockfile-only mysql2 fix; no M1 file overlaps) |
| Branches                 | `feat/free-sample-m1a-migration`, then `feat/free-sample-m1b-code` on top of it                       |
| Worktree                 | `.claude/worktrees/free-sample-m1`                                                                    |
| Order                    | `davintrade-free-sample-code-redemption/plans/m1-data-and-issuing.md` (local file)                    |

CONFIRM found no conflict between the live code and the order or blueprint §5/§6/§10/§11.1:
`ResellerAuditLog` has no CHECK on `action`; `cell()`, `requireAdmin()`, central CSRF in
`proxy.ts` and the SystemConfig history convention are as described; there are 20 dictionaries;
`systemconfig-figures-guard.test.ts` only scans `reseller_*` keys, so `sample_code_*` keys do not
touch it. A local PostgreSQL 18 was available for the database tests.

## 2. What M1 does

- Two new tables, `SampleCodeBatch` and `SampleCode`, with every CHECK of blueprint §5, the four
  P-1 CHECKs and the partial unique index `SampleCode_one_per_user`.
- The 8 `sample_code_*` settings (program **off** by default;
  `SAMPLE_CODE_PROGRAM_ENABLED=false` overrides) with `GET`/`PATCH
/api/admin/settings/sample-codes`.
- Issue (to the admin or a reseller), history with derived counts, code search, audited CSV
  export, revoke one / revoke unused, mark handed out.
- Admin page `/admin/sample-codes` (sidebar "Free samples"): counts, Issue, History, Codes,
  My codes.

Codes cannot be redeemed yet: `/redeem` accepts `FREE-` codes only from M2.

## 3. Files, split for the two PRs (P-3)

### PR 1A: `⛔ MIGRATE FIRST: add SampleCodeBatch and SampleCode tables` (Draft)

- `prisma/non-market-data/schema.prisma` (modified: two models)
- `prisma/migrations/20261222010000_free_sample_codes_m1/migration.sql` (new)

### PR 1B: M1 monolith code (after PR 1A)

Modified:

- `app/admin/layout.tsx` (one sidebar entry)
- `lib/reseller/audit.ts` (four `SAMPLE_*` actions)

New:

- `lib/sample-code/`: `code-generator.ts`, `config.ts`, `issue.ts`, `admin-ops.ts`,
  `serializers.ts`, `schemas.ts`, `types.ts`, `route-helpers.ts`
- `app/api/admin/settings/sample-codes/route.ts`
- `app/api/admin/sample-codes/`: `route.ts`, `holders/route.ts`, `[id]/route.ts`,
  `[id]/revoke/route.ts`, `batches/route.ts`, `batches/[id]/export/route.ts`,
  `batches/[id]/revoke-unused/route.ts`
- `app/admin/sample-codes/`: `page.tsx`, `_components/{issue-form,batch-history,code-list,pager}.tsx`
- `__tests__/lib/sample-code/`: `code-generator`, `config`, `issue`, `admin-ops`,
  `constraints.db` tests
- `__tests__/api/admin-sample-codes.test.ts`, `__tests__/api/admin-settings-sample-codes.test.ts`
- `__tests__/app/admin/sample-codes-page.test.tsx`
- this handoff

Not touched: `money-service`, `operation-service`, `railway-gateway`, redemption files,
`lib/transfer/review.ts`, `lib/billing/**`, `seed-code/**`, `package.json`, dictionaries, the
main checkout and the other worktrees.

## 4. Deviations and choices to review

1. **Extra route** `GET /api/admin/sample-codes/holders` (not in blueprint §10). The issue form
   needs the eligible resellers with "unused of cap".
2. **Mark handed out is the signed-in admin's own codes only** (blueprint §10 "the admin's own
   code"; the order says "admin-held"). Another admin's code answers 404.
3. **Expired codes are not revocable**, one by one or by batch. Blueprint §6.2 makes `EXPIRED`
   final.
4. **Issuing is not gated on the program switch** (the order lists no such precondition). The
   expiry of an issued code starts at issue.
5. **No nav translation key added.** The layout falls back to "Free samples"; nothing requires
   the key, so the 20 dictionaries are untouched. `labelKey` is `nav.admin.sample_codes` if a
   translation is wanted.
6. **No settings screen.** The order lists none, so settings (including the switch) change only
   through the `PATCH` API.
7. Audit metadata holds sequence labels and counts, never campaign or note text; a code typed
   into a revoke reason is redacted there (the row's `revokeReason` keeps what was typed).
8. The "My codes" note refuses nothing by content; the screen only asks for no personal data.
9. The holder filter on the Codes tab lists resellers who are eligible now. A suspended
   reseller's codes are still reached through History → View codes, or "Reseller-held".
10. The sample routes reuse `lib/reseller/admin-api.ts` helpers, with their own error logger that
    strips codes.

## 5. Checks

| Check                                                                                                                             | Result                                                                |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                                                                                  | exit 0                                                                |
| `npx prisma validate` (default and `--schema` non-market)                                                                         | exit 0                                                                |
| `npm run prisma:generate`                                                                                                         | exit 0                                                                |
| `pnpm --filter @trading-alerts/types run build`                                                                                   | exit 0                                                                |
| `npx tsc --noEmit`                                                                                                                | exit 0                                                                |
| `npm run lint`                                                                                                                    | exit 0                                                                |
| `prettier --check --end-of-line auto` on changed files                                                                            | clean                                                                 |
| `npm run test:ci`                                                                                                                 | exit 0: 891 suites passed, 3 skipped; 27,812 tests passed, 56 skipped |
| `SKIP_ENV_VALIDATION=true npm run build`                                                                                          | exit 0 (218 pages; the usual "Dynamic server usage" log lines)        |
| All 8 M1 test files, database ones included                                                                                       | exit 0: 170 / 170                                                     |
| All migrations applied to an empty local PostgreSQL 18.7                                                                          | succeeded                                                             |
| `prisma migrate diff` against that database                                                                                       | no difference on the two new tables                                   |
| Grants on the new tables to `money_svc` / `core_app`                                                                              | none                                                                  |
| Mutation checks (row lock, cap, contract end, expired revoke, ownership, CSV escaping, log redaction, guard order, stale version) | 9 of 9 caught, files restored byte-exact                              |

Notes:

- The `test:ci` run came before the page rendering test was added; that file ran separately (in
  the 170), and types and lint were re-run after it.
- `test:ci` skips `constraints.db.test.ts` (22 of the 56 skipped), so **CI does not run the
  database tests**. To run them, point `SAMPLE_CODE_TEST_DATABASE_URL` at a throwaway loopback
  database with all migrations applied; any other host is refused.
- On this PC `npm run build` skips `prebuild` (`ignore-scripts`), so the clients were generated
  first. `next build` rewrites `next-env.d.ts`; that one file was restored.
- Tests were written ahead of the code, but the red step could not be observed while
  dependencies were installing. The mutation checks stand in for it.

## 6. UI / browser verification: SKIPPED (Davin, 2026-12-22)

No page of this branch has been looked at in a browser. The page is covered by 5 rendering tests
(counts and notice, issue to self and reseller with the cap, history actions, share link, revoke).
Davin will check it on Vercel once PR 1A is applied and PR 1B is deployed with the switch off.

One attempt was made before that decision: `preview_start` ran from the main checkout, not the
worktree. Only the login page and `/api/auth/session` were loaded with a locally made test token,
which was rejected; nothing was submitted and the server was stopped.

## 7. Merge preflight

`node scripts/ci/deploy-requirements.mjs`, run locally (it cannot read production):

- **PR 1A:** one `BLOCKED` item, migration `20261222010000_free_sample_codes_m1` (production state
  not checked). `VERDICT: DO NOT MERGE`.
- **PR 1B:** the same migration (it is stacked) and the new variable
  `SAMPLE_CODE_PROGRAM_ENABLED`. It is an off switch only. Its name is not among the Vercel
  project's variables (`vercel env ls`, 2026-12-22), so it is left unset on purpose.
- No grant, no destructive statement, no `money-service` or `operation-service` change.

Commands for Davin, run from the PR 1A branch (never a bare `migrate deploy`):

```powershell
npx prisma db execute --file prisma/migrations/20261222010000_free_sample_codes_m1/migration.sql --config prisma.production.config.ts
```

```powershell
npx prisma migrate resolve --applied 20261222010000_free_sample_codes_m1 --config prisma.production.config.ts
```

Blueprint §15 also asks to confirm, at the same time, that the user-ban `accountStatus` migration
is applied.

Rollback: roll the code back, then drop `SampleCode` and `SampleCodeBatch` (header of the
migration). This deletes every issued code.

## 8. Launch gates and open items

- **P-2 gate:** M5 must ship the 90-day purge of `redeemerIpHash` / `redeemerDeviceHash` within
  90 days of turning on `sample_code_program_enabled`. M1 adds no retention logic.
- **Enabling needs M1 to M3**; ship M4 before the first campaign (§15).
- **Do not hand out real codes before M2 is live:** they would not work and their expiry runs.
- Legal (blueprint §17): free-sample clause in the reseller agreement, one privacy-policy
  sentence.
- `.env.example` does not list `SAMPLE_CODE_PROGRAM_ENABLED` (outside M1's allowed paths).
- `.claude/state/current-state.md` was not updated (outside M1's allowed paths).

Optional questions, deferred by Davin (no code changed for them):

1. A settings screen, and in which milestone.
2. Blocking issue while the program is off.
3. Translating "Free samples" in the 20 dictionaries.
