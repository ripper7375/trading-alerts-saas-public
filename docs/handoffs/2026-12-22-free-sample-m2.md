# Free Sample Code Redemption, Milestone 2 (redemption, guardrail fixes, UI)

| Field                    | Value                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Date                     | 2026-12-22                                                                                                     |
| Status                   | Built, reviewed (P-M2-1: `PASS WITH NOTES`) and fixed. Committed on the branch for a Draft PR. **Not merged.** |
| Branch                   | `feat/free-sample-m2`                                                                                          |
| Worktree                 | `.claude/worktrees/free-sample-m2`                                                                             |
| `origin/main` at CONFIRM | `5fa4e2e8` (as the plan expected)                                                                              |
| `origin/main` at the end | `4f61cb52` (PR 641, reseller view bonus M4), merged into the branch                                            |
| Merge verdict            | Merge only when the PR checks and `merge-gate` are green and Davin says so.                                    |

The branch was fast-forwarded twice while it was still uncommitted: to `02cabbd0` (PR 640, which
touched the 20 dictionaries and `lib/reseller/audit.ts`) and to `4f61cb52` (PR 641, the
dictionaries). Neither had a conflict.

## What was built

- `POST /api/reseller/redeem` sends `FREE-` codes to the new `lib/sample-code/redeem.ts`
  (blueprint §7.2 and §7.3); everything else goes to the reseller flow as before. Both share
  `canonicalizeTypedCode` and the same Redis throttle counters.
- A sample grants a 7-day (the code's own `trialDays`) PRO trial: `TrialGrant.path = 'sample_code'`,
  no `Subscription` row, in-app notice, audit row, `SAMPLE_TRIAL_STARTED` outbox event.
- D-2: a sample trial earns no bank-transfer bonus month; its days still carry over.
- D-5 (M2 half): `carriedDays` on a paid pass, in the answer, the page and the in-app notice.
- `/redeem`: neutral wording, free-sample notice, new refusal texts, 24-hour `localStorage` pending
  code, `?callbackUrl=%2Fredeem` on Create Account.
- Billing banner: "Redeem a PRO pass code" and "See plans"; a sample trial also shows the
  reseller's published contact (`GET /api/subscription` adds `trial.path` and `trial.resellerContact`).
- Pricing footnote: the "Cancel Plan" sentence only when there is a card subscription.
- 16 strings in all 20 dictionaries (12 new, 4 reworded).

## Files (46 changed and 5 new, plus this report)

**Money path and PRO grant (review these first)**

- `lib/sample-code/redeem.ts` (new): grants PRO
- `lib/transfer/review.ts`: D-2, and the `User` row lock in `approveTransfer` and `refundTransfer`
- `lib/reseller/redeem.ts`: D-5 only
- `app/api/reseller/redeem/route.ts`: dispatch, device cookie, additive `kind` / `carriedDays`

**Other application code**

- `lib/reseller/code-generator.ts`, `lib/sample-code/code-generator.ts`, `lib/trial/identity-hash.ts`,
  `lib/reseller/audit.ts`
- `app/api/subscription/route.ts`, `app/settings/billing/page.tsx`
- `components/reseller/redeem-view.tsx`, `components/trial/no-card-trial.tsx`,
  `components/pricing/trial-footnote.tsx`, `lib/hooks/useTrialOffer.ts`
- `lib/i18n/dictionaries/*.json` (20)

**Tests:** new `__tests__/lib/sample-code/redeem.test.ts`, `redeem.db.test.ts`,
`__tests__/lib/i18n/free-sample-keys.test.ts`; updated `api/reseller-redeem`, `api/subscription-get`,
`api/user-select-projections`, `api/user-view-as-reads`, `components/reseller-redeem-view`,
`components/trial/no-card-trial`, `components/pricing/trial-notes`, `lib/hooks/useTrialOffer`,
`lib/reseller/redeem`, `lib/transfer/review`, and (review fixes) both `code-generator` tests. New with the
refund lock: `__tests__/lib/transfer/review.db.test.ts`.

**Docs:** `davintrade-pro-plan-upgrade-guardrails/pro-plan-upgrade-guardrails-manifest-work-completion.md`
(P-M2-5 note; the file is **tracked** on `main`).

## Deviations from the order and blueprint

1. **Extra locks (hardening).** The device and address limits take a transaction-scoped advisory
   lock on the hash. Without it, parallel requests from two accounts both count zero.
2. **No address outside `SampleCode`.** The sample audit row has `ipAddress: null` and the velocity
   `FraudAlert` holds neither address nor hash (the hashes are purged after 90 days, alerts are not).
   The shared guessing throttle still raises its existing alert, which stores the address.
3. **Threshold reading.** Block 10 means at most 10 redemptions per address in 24 hours (the 11th is
   refused). Alert 3 is raised by the 3rd and by each one after it, one per redeeming account.
4. **Ended contract counts as a guess.** It answers `CODE_UNAVAILABLE`, which §7.3 lists as counted.
5. Only sample answers carry `kind`; reseller answers gain `carriedDays`.
6. The notice for carried days gives date and time in UTC; other notices keep the date only.
7. `/redeem` detects `FREE-` with a small copy of the normaliser, because
   `lib/reseller/code-generator.ts` imports Node `crypto`. It only drives the notice.
8. German and French "Code" became "Ihr Code" / "Votre code": the coverage test reads an identical
   word as untranslated.
9. The banner buttons are hidden in the admin's "view as user".
10. The device cookie (`dt_sample_device`) is scoped to `/api/reseller/redeem`, 90 days.

## Checks

On `02cabbd0`. "Scratch PG" is a throwaway PostgreSQL 18 cluster on the loopback address
(production runs 17).

| Check                                                                      | Result                                                                        |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `npx tsc --noEmit`                                                         | exit 0                                                                        |
| `npm run lint`                                                             | exit 0                                                                        |
| `SKIP_ENV_VALIDATION=true npm run build`                                   | exit 0                                                                        |
| `npm run test:ci`                                                          | exit 0: 908 suites passed, 4 skipped; 28,254 tests passed, 66 skipped         |
| Sample code database suites (scratch PG)                                   | exit 0, 32 of 32 (skipped in CI: no database)                                 |
| Reseller redemption database suite (scratch PG)                            | exit 0, 8 of 8                                                                |
| Mutation check, 4 guards (row lock, advisory locks, dead-row refusal, D-2) | all 4 caught, files restored                                                  |
| Prettier on changed files                                                  | clean                                                                         |
| `node scripts/ci/deploy-requirements.mjs`                                  | no migrations; committed history only, so it did not see the uncommitted work |

The first `test:ci` run failed once: `confidentiality-guard.test.ts` allows only the admin
operations to touch `ResellerPublicListing` directly, and `GET /api/subscription` did. It now reads
the listing through the profile's relation, as the public directory does.

### Browser check (ran)

`next dev` from the worktree on port 3007, scratch PG, a small in-memory stand-in for Redis, a
throwaway account and codes.

- Signed out with a `#code=FREE-...` link: notice shown, hash cleared, code kept with its time and
  absent from the page, Create Account carries `callbackUrl`.
- Sign in, back on `/redeem` with the code filled in and the finish prompt; activation succeeded.
  `trial.path` and only the three published contact fields in `GET /api/subscription`; device cookie
  not readable by script.
- Billing banner (contact and both buttons) and pricing footnote (end date, no cancel line).
- A 30-day pass on top of the sample: "Days you still had: 7", ending 30 days after the sample.
- The session showed `PRO` only after the existing 30-second state cache expired; reseller passes
  behave the same way.

Not checked in the browser: languages other than English, a narrow (mobile) screen, dark theme,
refusal messages (covered by component tests), Google or X sign-up.

`.claude/state/current-state.md` and `waiting-on.md` were **not** updated: they are outside the
order's allowed paths. Add the entry when this is merged.

## Merge preflight

- Migrations in this change: **none**. New environment variable: **none**.
- `money-service`, `operation-service`, `railway-gateway`, `prisma/**`, `seed-code/**`,
  `lib/email/**`, checkout and Stripe code: **untouched**.
- With the switch off, a `FREE-` code answers `SAMPLE_PROGRAM_DISABLED` before any sample table is
  read, and `GET /api/subscription` reads `SampleCode` only for a `sample_code` trial.
- Merging deploys the monolith. `SAMPLE_TRIAL_STARTED` is emitted only once the switch is on.

## Open items for Davin

1. **Refund lock: done** (approved and applied; see "Approval against refund" below).
2. **Do not turn on `sample_code_program_enabled` before M3 is deployed** (`operation-service`
   first). Besides the unknown-event skip, today's trial reminder e-mail tells every no-card trial
   "If you transfer before your trial ends, you get one extra month free" (`trialEnding.bonus`),
   which D-2 makes untrue for a sample user.
3. Before enabling, confirm in production: the M1 migration is applied, `TRIAL_IDENTITY_HMAC_KEY`
   is set (32+ characters) and Redis is reachable. **Not checked here.**
4. Legal: the free-sample clause and a privacy-policy sentence, including the device cookie.
5. Until M5, admin analytics counts sample grants as trial starts.
6. `app/redeem/page.tsx` has a comment that still says `sessionStorage` (outside this scope).
7. The 19 non-English texts are machine-written drafts; no native reader has seen them.
8. `__tests__/api/user-select-projections.test.ts` run on its own does not exit (an open handle);
   it passes, and the multi-file runs exit. Not checked against `main`.
9. **Billing plan card for trial users.** Under the banner a no-card trial (LINE or sample) sees
   "Pro Plan $29.00 /month, Active". It predates M2 and was not changed; sample users will read it
   as a charge. Worth a small follow-up.
10. **E-mail sign-up return (review F4): done** (2026-12-24,
    [PR #656](https://github.com/ripper7375/trading-alerts-saas-public/pull/656), `26edf0f2`).
    E-mail sign-up still ends on the workbench, but a signed-in visitor with an unfinished redemption
    now gets a "Finish activating your code" card that links to the bare `/redeem`. No auth flow
    changed. It does not reach a different browser or device, and no real e-mail sign-up has been
    run on Production yet.
11. `/pricing` logs a hydration mismatch in the marketing header's theme button (not an M2 file).

## Incident during the browser check

The preview tool started `next dev` from the **main checkout** instead of the worktree. It served
one signed-out load of `/redeem` there, with that checkout's own env files, before it was stopped;
nothing was signed in or submitted. It appended an "upgrade reminders" block to the main checkout's
`AGENTS.md` (restored, that block was the only change) and rewrote its generated `next-env.d.ts`,
which already showed as modified before this session.

## Independent review (P-M2-1): `PASS WITH NOTES`

The review ran outside this session; its findings reached the Executor as Davin's fix order.

| Finding                                                                                      | Fix                                                                                                                                 | Regression test                                                                                |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| F1: the banner showed a reseller's contact on `isPublished` alone                            | `app/api/subscription/route.ts` now builds the card with the public directory's `DIRECTORY_PROFILE_SELECT` and `buildDirectoryItem` | suspended, terminated, onboarding, expired or future contract, unpublished, disallowed channel |
| F2: a transfer approval could read "no trial" while a sample or LINE trial was being written | `lib/transfer/review.ts` locks the `User` row `FOR UPDATE` before reading `subscription` and `trialGrant`                           | lock order (mocked); real-PostgreSQL race: 7 days kept with the lock, **0** without it         |
| F3: a dead code was offered again for 24 hours                                               | `components/reseller/redeem-view.tsx` clears it on `CODE_INVALID`, `CODE_UNAVAILABLE`, `CODE_ALREADY_REDEEMED`                      | clears on those three, keeps it on five other answers                                          |
| Nit 1: bidi marks broke a pasted code                                                        | `\u200E \u200F \u2066-\u2069` stripped in `lib/reseller/code-generator.ts` and the page's copy                                      | server and page                                                                                |
| Nit 2: a device cookie was set while the program was off                                     | `app/api/reseller/redeem/route.ts` sets none on `SAMPLE_PROGRAM_DISABLED`                                                           | route test                                                                                     |

F3 clears the waiting code after any of those answers, also when the user typed a different code
over it. The older embedding marks (`U+202A`-`U+202E`) were not in the list and are not stripped.

F4 (e-mail sign-up) and the "$29.00 /month" card stay as follow-ups, as ordered.

### Approval against refund: fixed

F2 made `approveTransfer` lock `User` first while `refundTransfer` still took `Subscription` before
`User`, so approving one order and refunding another of the **same customer** could deadlock.
Davin approved the fix: `refundTransfer` now runs `SELECT "id" FROM "User" ... FOR UPDATE` right
after loading the order and before its first write (`lib/transfer/review.ts`). Nothing else in the
function changed.

- `__tests__/lib/transfer/review.db.test.ts` (real PostgreSQL, gated like the other database
  tests): the approval is held in mid-transaction, the refund is started once the database shows
  the approval waiting. With the lock both succeed (4 runs); without it: `40P01 deadlock detected`.
- `__tests__/lib/transfer/review.test.ts` (runs in CI): the lock comes before the order update and
  the `Subscription` read; no lock for an order that does not exist.

**Still not consistent everywhere (not changed, outside this order):** the reseller complimentary
plan grant (`lib/reseller/contract-ops.ts`) and some `money-service` Stripe webhook transactions
write `Subscription` and then `User`. A collision with an approval for the same customer at the same
instant could still deadlock; the loser rolls back and is retried (by the admin, or by Stripe). Read
from the code, not reproduced.

### Other notes from the fix pass

- `lib/reseller/directory.ts` imports `lib/reseller/urls.ts`, which reaches the R2 client and the
  AWS SDK, so `GET /api/subscription` now loads them too. Its build trace lists the AWS SDK (118 files) and a 31 KB storage chunk; the cold-start cost was not measured. Follow-up if it matters: keep the directory's helpers off the R2 import path.
- `__tests__/api/subscription-get.test.ts` and `user-view-as-reads.test.ts` now run in the Node
  Jest environment for that reason (the browser build of the SDK does not parse there).
- `sample_code_program_enabled` stays `false` until M3 deploys `operation-service`.

### Checks after the fixes

| Check                                           | Result                                                                |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| `npx tsc --noEmit`                              | exit 0                                                                |
| `npm run lint`                                  | exit 0                                                                |
| `SKIP_ENV_VALIDATION=true npm run build`        | exit 0                                                                |
| Targeted suites (32 files, the guard included)  | exit 0: 809 passed, 33 skipped (database)                             |
| `npm run test:ci`                               | exit 0: 908 suites passed, 4 skipped; 28,282 tests passed, 67 skipped |
| Sample code database suites (scratch PG)        | exit 0, 33 of 33                                                      |
| Reseller redemption database suite (scratch PG) | exit 0, 8 of 8                                                        |
| Prettier on changed files                       | clean                                                                 |

Not re-run: the browser check. The fixes change no layout or text.

## Sync with `origin/main` and final checks

`origin/main` `4f61cb52ad041f37a25e23fa49a851a04b8d84ec` was merged into `feat/free-sample-m2` by
fast-forward (the branch has no commits of its own). No conflicts; only the 20 dictionaries
overlapped. PR 641 brought two migrations that it records as already applied to production; M2
itself still has none.

| Check (on `4f61cb52`)                            | Result                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------ |
| `npx tsc --noEmit`                               | exit 0                                                                   |
| `npm run lint`                                   | exit 0                                                                   |
| Targeted M2 and transfer suites                  | exit 0: 89 suites passed, 3 skipped; 2,433 passed, 34 skipped (database) |
| Transfer and sample database suites (scratch PG) | exit 0, 34 of 34                                                         |
| Reseller redemption database suite (scratch PG)  | exit 0, 8 of 8                                                           |
| `SKIP_ENV_VALIDATION=true npm run build`         | exit 0                                                                   |
| `npm run test:ci`                                | exit 0: 909 suites passed, 5 skipped; 28,329 tests passed, 68 skipped    |
| Prettier on changed files                        | clean                                                                    |

Skipped: the browser check (no layout or text changed since it ran) and anything against
production.

`sample_code_program_enabled` stays `false` until M3 has deployed `operation-service`.
