# Free Sample Code Redemption, M4: countdown meter for sample trials (D-4)

**Date:** 2026-12-24 · **Role:** Executor (Claude Code) · **State:** built and checked in the
worktree; Davin then authorized one commit, a push and a Draft PR. Nothing is merged or deployed,
and `sample_code_program_enabled` was not touched.

## Base and worktree

| Item                     | Value                                                                        |
| ------------------------ | ---------------------------------------------------------------------------- |
| Worktree                 | `.claude/worktrees/free-sample-m4` (no upstream set)                         |
| Branch                   | `feat/free-sample-m4`                                                        |
| `origin/main` at CONFIRM | `00cc68cc2d94265f332dcf258a80081da3296851`                                   |
| Order                    | `davintrade-free-sample-code-redemption/plans/m4-countdown-meter.md` (local) |

## CONFIRM against live code

No contradiction with the order or blueprint §8.4.

- `money-service` `scheduledExpireNoCardTrials` is `@Cron('10 * * * *')`.
- `expireNoCardTrials` selects `tier PRO`, `trialStatus ACTIVE`, `trialEndDate < now`, skips a user
  with a `Subscription` row, and skips a user with a `PENDING_REVIEW` `TransferOrder` whose
  `submittedAt > now - 24 h` (P-M4-4: mirrored as expected).
- The job reads `User.trialEndDate`; D-4 reads `TrialGrant.endsAt`. `lib/sample-code/redeem.ts`
  writes both from the same value in one transaction, and no other writer of `trialEndDate` for a
  sample trial was found, so they agree.

## What changed

- `TRIAL_CHECK_SCHEDULE = ['10 * * * *']`; the mirror test pins it to the scheduler, and also pins
  the 24 h slip grace and its `PENDING_REVIEW` filter to `subscription.service.ts`.
- A PRO user with no `Subscription` row, `trialStatus ACTIVE` and a `sample_code` grant gets an
  `ACTIVE` snapshot (same six keys). `accessEndsAt` is the first `:10` run strictly after the later
  of the grant end and `slip submittedAt + 24 h`.
- The grant is read only for a PRO, unpaid, running trial; the slip only for a sample grant. Code
  plans, card plans and FREE users cost no extra query on the countdown read.
- History merges `ResellerCode` and `SampleCode` redeemed rows, newest first, at most 50, same
  three keys. `/usage` therefore makes one more history query for every signed-in user when the
  countdown is enabled, as it already does for `ResellerCode`.
- `usage.pro_time.history_note` says "code" in all 20 dictionaries and in the page fallback. The 18
  non-English edits are draft translations (the reseller word removed; no native read).

## Files (32 modified, 1 new)

- `lib/billing/pro-countdown/{plan-check,resolve,read,top-ups}.ts`
- `app/usage/page.tsx` (fallback string only)
- `lib/i18n/dictionaries/*.json` (20, one line each)
- `__tests__/lib/billing/pro-countdown/{plan-check,plan-check-mirror,read,resolve,top-ups}.test.ts`
- `__tests__/app/usage-page.test.tsx`, `__tests__/lib/i18n/pro-time-keys.test.ts`
- New: this handoff

Outside the worktree: `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-manifest-work-completion.md`
(section 2.1 added). `types.ts`, the API route and `components/usage/**` are unchanged.

## Deviations

1. **The P-M4-3 note was written in the main checkout.** The manifest is untracked and exists only
   there. The edit only adds section 2.1. It is local and will not be part of any commit from this
   branch.
2. The countdown design document is tracked but was not in the allowed paths, so it does not mention
   D-4.
3. Checks ran in a temporary copy on `C:` (`D:` is a slow USB disk), with the changed files compared
   byte for byte with the worktree. The worktree itself has no `node_modules`.
4. Three files were reformatted with Prettier after the first check.

## Checks

| Check                                                  | Exit | Result                                                                                        |
| ------------------------------------------------------ | ---- | --------------------------------------------------------------------------------------------- |
| Targeted countdown, usage, i18n Jest suites            | 0    | 33 suites, 778 tests passed                                                                   |
| `npx tsc --noEmit`                                     | 0    |                                                                                               |
| `npm run lint`                                         | 0    |                                                                                               |
| Prettier `--check --end-of-line auto` on changed files | 0    |                                                                                               |
| `npm run test:ci`                                      | 0    | 911 suites passed, 5 skipped; 28,633 tests passed, 68 skipped                                 |
| `SKIP_ENV_VALIDATION=true npm run build`               | 0    | 229 pages; the "Dynamic server usage" log lines name public routes this change does not touch |

Mutation checks (each broke at least one test, then the file was restored): trial schedule moved to
`:20`; slip grace set to 0; every trial given the meter; sample left out of the history; merged
50-row cap removed.

**Skipped: browser check.** No local Postgres is installed and the Docker engine was not running.
`.env.local` was not used because it may point at shared services. The new Prisma queries are
type-checked and unit-tested with a mocked client, not run against a database. Manual check on a
dev database: a sample-trial user sees the countdown and a 7-day history row; a LINE-trial user sees
neither.

## Noticed, not changed

- Comments in `app/usage/page.tsx`, `types.ts` (`TopUpRow`) and `components/usage/top-up-history.tsx`
  still say "Reseller code" only (outside the allowed edits).
- With a slip in review the "available until about {time}, when the next automatic plan check runs"
  line shows the later `:10` run.
- A failure of the `SampleCode` query hides the whole history card, as a `ResellerCode` failure
  already does.

## Before merge

- The PR stays a Draft until Davin says otherwise. Monolith only: no migration, no service change,
  no new variable.
- A merge to `main` is a production deploy. Follow `.claude/protocols/merge-preflight.md`.
- The `M1` `SampleCode` tables are on production: PR 638, which added the migration, merged with
  `merge-gate` green, and that check reads the production migration table.
- The worktree has no `.husky/_`, so the local pre-commit and pre-push hooks did not run. The
  checks above and CI on the PR stand in for them.
