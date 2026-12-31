# Reseller problem cases: a buyer's code does not work (steps 4.5 and 6.5)

Branch `feat/reseller-problem-cases`, from `origin/main` `2e5b67859`. Built on 2026-12-31. Not pushed, not
merged, nothing applied to production.

Design and plan are in `D:\SaaS\davintrade-reseller-program\` (untracked):
`reseller-problem-code-appeal-design.md`, `plans/2026-12-31-reseller-problem-code-appeal.md`.

## What it does

- A buyer whose reseller code does not work gets a case: a locked code when it is registered (claim on
  redeem); a fake, cancelled or used code when it is reported. One live case per buyer and reseller.
- `/redeem` shows the case: the appeal date (first 10:00 ICT activation after the reseller's payment
  window), the payment slip upload (private storage, with a consent tick) and the appeal message.
  The slip can be replaced until the appeal is sent, then it is locked. To send another after a
  rejection, the buyer enters or reports the code again, which opens a new case.
- Admin, `/admin/resellers/problem-cases`: accept or reject. Accepting is one button with no options: it
  issues a DavinTrade `DTR-` code (30 days, for that buyer only), cancels every locked code of that
  reseller the buyer holds, and records one code's wholesale price as the reseller's debt. An Admin can
  cancel the debt afterwards. No code is ever unlocked without money.
- Admin, `/admin/resellers/obligations`: what each reseller owes; mark it paid or cancel it. A reseller
  with an unpaid debt gets no new code batch.
- E-mails: appeal filed (to admins) and appeal decided (to the buyer), sent by `operation-service`.
- A case closes by itself when a code of that reseller is redeemed. The buyer can reopen it if that code
  was a different purchase.
- A slip is deleted 90 days after its case closes, when a case is abandoned, or when the account is
  deleted.

## Database

`prisma/migrations/20261231000000_reseller_problem_cases/migration.sql` is **not applied**. It adds one
table, `ResellerProblemCase`. `money-service` and `operation-service` do not read it.

**Do not merge before Davin applies it.** Reseller code redemption, batch issuing, the reseller
dashboard and the top-up history read this table whatever the switches say.

From the branch, one command at a time (never a bare `migrate deploy`):

```powershell
npx prisma db execute --file prisma/migrations/20261231000000_reseller_problem_cases/migration.sql --config prisma.production.config.ts
```

```powershell
npx prisma migrate resolve --applied 20261231000000_reseller_problem_cases --config prisma.production.config.ts
```

No new environment variable and no new cron: the slips use the reseller private bucket, and the existing
retention job deletes them.

## Rollout order (merging to `main` deploys production)

1. Davin applies the migration.
2. Open the pull request and merge. It deploys the monolith and `operation-service` together: check both.
3. A lawyer rewrites Reseller Agreement clause 3.5 (Thai and English) and adds the reseller's duty to
   repay DavinTrade. Templates are updated and resellers sign.
4. Public texts (plan Task 10, not built): `/reseller` steps 4.5 and 6.5, the dispute notice in the
   Reseller Directory, and privacy text for the slips. It waits for the uncommitted clip work on the
   `/reseller` page to land.
5. Walk through `/redeem` (phone width, Arabic) and both Admin screens in a browser, with a real slip.
6. Only then turn `reseller_claim_enabled` on. No case is created while it is off.

## Verification

Run on 2026-12-31 in the branch's worktree:

- `TZ=UTC npm run test:ci`: 1,046 suites passed (7 skipped), 31,261 tests passed, 107 skipped, 0 failed.
- `tsc --noEmit`: clean. `npm run lint`: 0 errors, 1 warning that was there before.
- `npm run build`: success. Bundle budget: within all four limits (browser JavaScript 4.06 MB of 4.1).
- `operation-service` tests: 2,063 passed, 29 skipped (its code has not changed since that run).
- `redeem.pg.spec.ts` on a scratch PostgreSQL 18: 12 of 12, including both appeal cases.
- A fresh reviewer read the whole branch: 1 critical, 5 important and 7 minor findings. All were fixed
  except one minor, listed under "Known limits".
- After that run: the slip was locked at appeal, "the reseller owes" became ticked by default and one
  buyer line was reworded. The touched suites ran again (8,368 passed, 0 failed), with `tsc` and lint
  clean; the full suite and the build did not.
- Then both options of the Admin decision were removed. `redeem.pg.spec.ts` ran again on the real
  database.

## Not verified

- Nothing was opened in a browser. The slip upload was never tried against real storage.
- The translations (screen texts and e-mails) are drafts no native reader has seen.
- Production grants were not checked.

## Decisions taken while building (Davin to confirm)

- Accepting is one button (Davin, 2026-12-31). A buyer who paid for two codes at once gets the second by
  entering that code, reporting it and appealing again.
- For a code that does not exist the screen says to check the slip, because the name in it is only
  typed. A debt recorded against a borrowed name is cancelled by hand.
- Only a signed contract makes a debt (Davin, 2026-12-31). A name that never signed one is not linked
  to the case and owes nothing; the buyer is still compensated.
- Any Admin can cancel a debt recorded by mistake. The amount stays in the audit log.
- A code that another buyer holds is never cancelled.
- After an accepted appeal the buyer can still rate the reseller.

## Known limits

- Reopening a closed case does not repeat the checks a new registration has.
- A slip image that appears on several cases is shown to the Admin, not blocked.
