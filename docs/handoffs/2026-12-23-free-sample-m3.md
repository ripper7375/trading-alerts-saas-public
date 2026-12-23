# Free sample redemption: Milestone 3 (messaging, go-live gate)

Date: 2026-12-23. Executor: Claude Code. Order: the local M3 plan, `APPROVED` by Davin with P-M3-1 to
P-M3-5, then Davin's fix pass for the five Minor review findings that came from M3.

## Status

**PR 3A is merged and deployed** (PR 647, `3a6e68cd`): `operation-service`, its worker and the Vercel
frontend were healthy afterwards. **PR 3B is merged and deployed** (PR 649, `bf04edb5`):
`money-service` was healthy and its first reminder run queued nothing without error; no Stripe webhook
traffic had been seen. **PR 3C is opened for review** on `feat/free-sample-m3c-card-email`, **not
merged**. `sample_code_program_enabled` was not changed by any of the three.

Known limit of PR 3C: the monolith reads the trial state (client timeout 15 s, one retry) before it
writes the `TrialGrant` row, so a hanging Stripe read delays that row and the e-mail. The tier and
`Subscription` are already written by then.

## Base and worktree

| Item                     | Value                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------- |
| Worktree                 | `.claude/worktrees/free-sample-m3`, branch `feat/free-sample-m3` (upstream removed) |
| Branch head              | `cedc52f68fec030f31051b2b34e4ba659504191f` = `origin/main` (fast-forwarded)         |
| `origin/main` at CONFIRM | `e4b31adafef05cb29666eae671f6a59bfcc33caf` (no disagreement with the plan)          |

PR 644 and PR 645 merged while M3 was being built. The branch was moved onto them without a commit or
a stash. Only the two expected import conflicts appeared (`email.util.ts`,
`outbox-consumer.service.ts`); both sides were kept.

## Files (56), by pull request

### PR 3A: `operation-service` and the shared e-mail catalog (48 files)

- `lib/email/i18n/templates.ts`
- `lib/email/i18n/messages/*.ts` (all 20)
- `operation-service/src/email/i18n/templates.ts` and `messages/*.ts` (21, byte-identical mirror)
- `operation-service/src/email/email.util.ts`
- `operation-service/src/outbox/outbox-consumer.service.ts`
- `operation-service/src/outbox/outbox-consumer.service.spec.ts`
- `__tests__/lib/email/i18n/sample-trial.test.ts` (new)
- `__tests__/lib/email/i18n/templates.test.ts`
- `docs/handoffs/2026-12-23-free-sample-m3.md` (new)

It touches `lib/`, so merging it redeploys the monolith too.

### PR 3B: `money-service` (4 files; needs Davin's explicit sign-off before merge)

- `money-service/src/crons/payment-reminder.service.ts` and `.spec.ts`
- `money-service/src/stripe/stripe-webhook.service.ts` and `.spec.ts`

### PR 3C: monolith card e-mail, D-5 (4 files)

- `lib/email/email.ts`
- `lib/stripe/webhook-handlers.ts`
- `__tests__/lib/stripe/webhook-handlers.test.ts`
- `__tests__/lib/email/email-senders.test.ts`

## What M3 does

- **Welcome** (`SAMPLE_TRIAL_STARTED`) and **reminder** (`SAMPLE_TRIAL_ENDING_REMINDER`, with an
  in-app notice linking `/redeem`): 11 new keys in all 20 locales.
- `money-service` sends the reminder for `TrialGrant.path = 'sample_code'` at 72 h and 24 h, with
  `TH_TRANSFER_ENABLED` on or off (P-M3-2). Other trials and renewals stay gated on the flag.
- **D-5:** the card confirmation prints the trial line only for a new trial that still runs.

## Review findings and fixes

Independent review (P-M3-1), a fresh read-only agent on Opus: **PASS**, no Critical or Important
finding, seven Minor. It reviewed the code **before** the fixes below.

Second review, of the fixes only (another fresh read-only agent on Opus, nothing run): **PASS**, all
five closed, no Critical or Important finding, PR 3B and 3C safe to merge in that order. Two Minor:

- **A (from fix 1), fixed after that review:** `money-service` builds its Stripe client without a
  timeout (SDK default 80 s per attempt, plus a retry), so a hanging Stripe read could delay the
  checkout writes for minutes. Checkout now waits at most 5 s for this one read
  (`TRIAL_STATE_TIMEOUT_MS`) and then keeps the checkout's marker. The test failed without the
  limit. `money-service` afterwards: jest (93 suites passed, 2 skipped; 1,807 tests passed), `tsc`,
  build and Prettier exit 0. This change has not been independently reviewed.
- **B (fix 4), open:** the 20-language test catches copied sentences and the listed words, not every
  new wording. The current texts are clean.

| #   | Finding                                                                       | Fix                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A retried checkout on a repeated card could still promise a trial             | Both webhooks ask Stripe (`subscription.status === 'trialing'`). If Stripe cannot be asked, the earlier answer stands and the webhook does not fail. Replay test added |
| 2   | A short sample got "ending soon" within an hour of the welcome                | No sample reminder in the first 24 hours (`SAMPLE_QUIET_MS`). Nothing is recorded, so a later run sends it                                                             |
| 3   | German mixed "du" and "Sie"                                                   | All of `de.ts` uses "Sie", including the earlier trial-ending, renewal and carried-days texts; mirror identical. A test guards it                                      |
| 4   | The copy tests checked transfer, bonus and carry-over wording in English only | All 20 locales: each language's own words for a transfer, the bonus month and carried days, and no whole sentence of the transfer, renewal or carried-days texts       |
| 7   | A late welcome said "active" after the sample had ended                       | The consumer skips it (`stale-sample`), with no claim and no retry                                                                                                     |

Left out of scope, as instructed: **#5** (a dLocal payment still prints the trial line) and **#6** (a
reminder can be recorded and then lost if delivery keeps failing).

### Effects to know about

- A **1-day** sample now gets no ending reminder: it ends before its first 24 hours are over. The
  welcome still states the end date. 2-day and longer samples are reminded.
- Each trial checkout makes one more Stripe read, in whichever webhook handles it.
- Fix 1 covers the e-mail line only. On the same retry the monolith can still write the `TrialGrant`
  as a 7-day trial instead of `duplicate` (older behaviour).
- Fix 3 changes German e-mails that are not about samples.

## Other deviations and judgement calls

1. The new senders are in `email.util.ts`, the allowed path, not in `subscription-email.util.ts`.
2. "See plans" goes to `/pricing`, as the billing banner from M2 does.
3. The monolith always passes `showTrial` (true or false), so five existing assertions changed.
4. The test "does nothing at all while the transfer flag is off" was rewritten for P-M3-2.
5. **Checks ran in a temporary copy on `C:`** (`D:` is a slow USB disk), compared byte for byte with
   the worktree and then deleted.
6. Tests were written with the code. Mutation checks cover that: each new branch was broken on
   purpose and a test failed (seven in the first pass, six in the fix pass).
7. The worktree's `node_modules` folders are incomplete. Reinstall before running anything there.

## Checks (on `cedc52f6`, with the fixes)

| Check                                                                          | Exit    | Result                                            |
| ------------------------------------------------------------------------------ | ------- | ------------------------------------------------- |
| Monolith `npx tsc --noEmit`, `npm run lint`                                    | 0, 0    |                                                   |
| Monolith `npm run test:ci`                                                     | 0       | 911 suites passed, 5 skipped; 28,539 tests passed |
| Monolith `npm run build` (`SKIP_ENV_VALIDATION=true`)                          | 0       | 229 pages                                         |
| `operation-service` build, `tsc`, jest                                         | 0, 0, 0 | 84 suites passed, 1 skipped; 1,413 tests passed   |
| `money-service` build, `tsc`, jest                                             | 0, 0, 0 | 93 suites passed, 2 skipped; 1,806 tests passed   |
| Prettier on the changed files (line endings ignored)                           | 0       |                                                   |
| PR 3A alone on `main` (48 files): both type checks, e-mail/Stripe/outbox tests | 0       |                                                   |
| PR 3C alone on `main` (4 files): type check, e-mail and Stripe tests           | 0       |                                                   |

PR 3B is the only change under `money-service/`, so the run above also covers it alone.

The first monolith run on the copy failed (lint, tests, build) because its install was missing files
inside several packages. A forced relink (`pnpm install --frozen-lockfile --force`) restored them and
the four monolith checks then passed; the code did not change in between.

## Not checked

- Live e-mail delivery and live Stripe webhooks were **not** exercised.
- No staging run of the whole path (redeem, welcome, reminder, card checkout).
- No e-mail client rendering check.
- The non-English texts were written by the executor; no native speaker reviewed them.
- Production database: the `money_svc` grant on `TrialGrant` was confirmed only in
  `prisma/roles/roles.sql`.

## Seen, not changed

- `money-service/src/crons/crons.scheduler.ts` (about line 501) still says the reminder job does
  nothing while `TH_TRANSFER_ENABLED` is off. That is now stale; the file was out of scope.
- Both sample e-mails say "redeem a PRO pass from your reseller", the blueprint's wording. A sample
  handed out by Admin has no reseller.
- The `money-service` webhook has no one-trial-per-card check (it had none before).

## Merge and deploy order

Each merge to `main` is a production deploy. Follow `.claude/protocols/merge-preflight.md` for each
PR. No migration and no new environment variable.

1. PR 3A. Wait until `operation-service` (and its worker) are Active and `/health` is up.
2. PR 3B, **only with Davin's explicit sign-off**. Wait for Active and `/health`.
3. PR 3C.

The order matters: an older `operation-service` skips unknown events for good.

## Go-live checklist (before enabling `sample_code_program_enabled`)

1. PR 3A, 3B and 3C merged and healthy on production.
2. Production has `TRIAL_IDENTITY_HMAC_KEY` (32 characters or more),
   `OUTBOX_PUBLISHER_ENABLED=true`, `CRON_ENABLED=true` and Redis, all confirmed.
3. The two legal texts (design §17): the free-sample clause in the reseller agreement, and the
   privacy-policy sentence (with device cookie and e-mail hash retention).
4. M4 (countdown meter, D-4) shipped, recommended before the first campaign.
5. The M5 90-day hash purge is tracked, due within 90 days of switching on.
