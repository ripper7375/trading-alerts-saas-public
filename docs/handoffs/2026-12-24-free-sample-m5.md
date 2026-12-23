# Free Sample Code Redemption, M5: reseller tab, admin reporting, analytics split, hash purge

**Date:** 2026-12-24 · **Role:** Executor (Claude Code) · **State:** built and checked in the
worktree; Davin then authorized the commit, the push and a ready-for-review PR. Nothing is merged or
deployed, and `sample_code_program_enabled` was not touched.

## Base and worktree

| Item                     | Value                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------- |
| Worktree                 | `.claude/worktrees/free-sample-m5`                                                  |
| Branch                   | `feat/free-sample-m5`                                                               |
| `origin/main` at CONFIRM | `dbc8332214963f6cdfbd2fe12a39fa19c03b1467` (unchanged when rechecked at the end)    |
| Order                    | `davintrade-free-sample-code-redemption/plans/m5-reseller-and-reporting.md` (local) |

## CONFIRM against live code

- Retention, guard, audit action, dashboard tabs and admin reseller tabs matched the order.
- **One difference from the entry check's wording.** `lib/admin/analytics/users.ts` `paid_events`
  is a card `Invoice` with `amountTotal > 0` and a `COMPLETED` `Payment` from `DLOCAL` or
  `BANK_TRANSFER` with `amountUSD > 0`. It does **not** include a redeemed `ResellerCode`, and a
  pass redemption writes only a `Subscription`. Blueprint §13 and the order define the sample
  funnel's conversion as including a redeemed pass, so the summary does. I did not stop to report
  this before editing. As a result the BI "New Conversions" figure does not count pass buyers;
  that was already so and is unchanged.

## What changed

- **Purge (P-M5-3).** `runResellerRetention` first nulls `redeemerIpHash` and
  `redeemerDeviceHash` on rows redeemed 90 or more days ago, oldest 200 per run, in its own
  `try/catch`. New result keys `sampleHashesPurged`, `sampleHashesFailed`. `VerifiedIdentity` is
  not touched. The cron is scheduled daily in `vercel.json` (`17 4 * * *`).
- **Analytics (P-M5-2).** `trialStarts` is `card` and `no_card` only; new per-month
  `sampleTrialStarts`. The funnel total follows `trialStarts`.
- **Admin summary (P-M5-4).** `GET /api/admin/sample-codes/summary`: totals and by batch, holder
  and campaign, with 7 / 14 / 30 day conversion and same-reseller conversion. M1 routes unchanged.
- **Reseller API.** `GET /api/reseller/samples`, `PATCH /api/reseller/samples/[id]`.
  `convertedWithYou` is a total only (P-M5-1). Another reseller's or an admin's code answers 404.
- **UI.** Funnel section on `/admin/sample-codes`; "Free samples" tab on
  `/admin/resellers/[id]` and on `/reseller/dashboard`.
- **i18n.** 25 new keys in all 20 dictionaries. The non-English texts are machine drafts that no
  native reader has seen.

## Files (46 changed, plus this handoff)

Source (7 modified, 7 new):

- `lib/reseller/retention.ts`, `lib/admin/analytics/users.ts`
- `lib/sample-code/reporting.ts` (new)
- `app/api/admin/sample-codes/summary/route.ts` (new)
- `app/api/reseller/samples/route.ts`, `app/api/reseller/samples/[id]/route.ts` (new)
- `app/admin/sample-codes/page.tsx`, `_components/code-list.tsx`, `_components/issue-form.tsx`,
  `_components/funnel-summary.tsx` (new)
- `app/admin/resellers/[id]/page.tsx`, `_tabs/samples.tsx` (new)
- `components/reseller/dashboard/reseller-dashboard.tsx`, `samples-tab.tsx` (new)

Dictionaries: `lib/i18n/dictionaries/*.json` (20 modified).

Tests (6 modified, 6 new):

- Modified: `__tests__/api/admin-analytics-users.test.ts`, `__tests__/api/admin-sample-codes.test.ts`,
  `__tests__/app/admin/sample-codes-page.test.tsx`,
  `__tests__/app/api/reseller/route-scan.test.ts`,
  `__tests__/lib/reseller/confidentiality-guard.test.ts`,
  `__tests__/lib/reseller/retention.test.ts`
- New: `__tests__/api/admin-sample-codes-summary.test.ts`,
  `__tests__/api/reseller-samples-routes.test.ts`,
  `__tests__/app/admin/reseller-samples-tab.test.tsx`,
  `__tests__/components/reseller/samples-tab.test.tsx`,
  `__tests__/lib/i18n/reseller-samples-keys.test.ts`,
  `__tests__/lib/sample-code/reporting.test.ts`

`labels.ts`, `types.ts` and `app/reseller/dashboard/page.tsx` did not need changes. No excluded
path was touched.

## Deviations and judgment calls

1. **The BI users page was not edited.** `app/admin/business-intelligence/users/page.tsx` shows
   "Trial Starts", which now leaves samples out without saying so, and does not show
   `sampleTrialStarts`. TypeScript did not require a change, and the page is outside the allowed
   paths. P-M5-2 allows a UI update there, so this is a follow-up for Davin to decide.
2. **Sample routes use `handleSampleCodeError`,** not `handlePortalError`, so a code quoted by a
   database error is removed from the log. Same answers and `no-store`.
3. **A rate budget on the `PATCH`** (120 per hour per user, fails closed), which the order did not
   ask for. Every portal write has one, and the route scan checks it. It is defined in the route
   because `portal-api.ts` is outside the allowed paths.
4. **Staff and tester accounts are left out of conversions,** as in the analytics funnel. They
   still count as redeemed.
5. **`convertedWithYou` has no time window;** the admin's same-reseller figure uses 7 / 14 / 30.
6. **Guard tests updated on purpose:** the reseller route list, the importers of the reseller
   guard, and the sample-code route count (8 to 9).
7. **`CodeList` and `IssueForm` (M1) gained an optional `resellerId`,** used by the reseller tab.
8. The reseller list shows at most 300 codes (counts cover all), with a line saying so.

## Checks

Run in a temporary copy on `C:` (`origin/main` plus the changed files, compared byte for byte with
the worktree, 0 differences). The worktree has no `node_modules`, so the local git hooks have not
run.

| Check                                                   | Exit | Result                                                         |
| ------------------------------------------------------- | ---- | -------------------------------------------------------------- |
| New and changed tests on unmodified `origin/main` (red) | 1    | 12 suites failed, 20 tests failed, 225 passed                  |
| `npx tsc --noEmit`                                      | 0    |                                                                |
| `npm run lint`                                          | 0    |                                                                |
| `npm run test:ci`                                       | 0    | 917 suites passed, 5 skipped; 28,735 tests passed, 68 skipped  |
| `SKIP_ENV_VALIDATION=true npm run build`                | 0    | The three new API routes are listed as dynamic                 |
| Prettier `--check --end-of-line auto`, first run        | 2    | 5 files unformatted; 3 `[id]` paths not matched (bad escaping) |
| Prettier `--check --end-of-line auto`, after `--write`  | 0    | All 46 files                                                   |
| After formatting: `tsc`, lint                           | 0, 0 |                                                                |
| After formatting: related test folders                  | 0    | 95 suites passed, 2 skipped; 2,395 tests passed, 33 skipped    |

`test:ci` and the build ran before the Prettier rewrite; the rewrite changed formatting only, and
they were not run again.

Mutation checks, each caught by a failing test and then restored: purge cutoff moved to now;
sample trials counted as trial starts; 7-day boundary excluded; payments before redemption
counted; any reseller counted as the same one; another reseller allowed to mark a code; redeemer
id returned to the reseller; reseller list without its guard; summary without its guard.

**Skipped: browser check.** The Docker engine was not running, no local Postgres is installed, and
`.env.local` was not used because it may point at shared services. No page was looked at, including
right-to-left layout. The new queries are type-checked and unit-tested with a mocked client, not
run against a database.

Manual check on a dev database: an admin sees the funnel after issuing and redeeming a code; a
reseller sees only their own codes, can copy the link and mark one handed out; check the reseller
tab in Arabic.

## P-2 launch gate

**The 90-day hash purge gate is closed by M5 in code.** It takes effect once M5 is merged and
deployed and the daily cron runs; `CRON_SECRET` in production was not checked here. After the
first run, the cron's answer should show `sampleHashesFailed: 0`.

## Known limits

- With one redeemed sample, a "Converted with you" of 1 tells the reseller that person later
  bought their pass. This follows from the approved aggregate-only design.
- The hand-out note's "no personal data" rule is guidance on screen, as in M1; it is not enforced.
- The purge takes 200 rows a day. Sustained redemptions above that would fall behind 90 days.
- The summary reads every sample code on each load. Fine at launch volumes.

## Before merge

- Monolith only: no migration, no service change, no new environment variable.
- A merge to `main` is a production deploy. Follow `.claude/protocols/merge-preflight.md`.
- The PR needs a green `merge-gate` and Davin's decision to merge.
