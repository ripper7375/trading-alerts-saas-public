# Reseller claim on redeem and automatic activation (Stage 1)

Branch `feat/reseller-claim-stage1`, from `origin/main` `a98bdbf7`. Merged and deployed on 2026-12-25 ([PR #672](https://github.com/ripper7375/trading-alerts-saas-public/pull/672), merge commit `8c16b69c`); `reseller_claim_enabled` is off.
Design, contract amendment drafts and plan are in `D:\SaaS\davintrade-reseller-program\`
(untracked): `reseller-claim-activation-and-reviews-design.md`,
`reseller-agreement-v3.4-amendments-draft.md`, `plans/2026-12-25-reseller-claim-activation-stage1.md`.

## What it does

- A customer can register an unpaid reseller code. PRO starts by itself once the wholesale payment
  is confirmed: at the admin's confirm, on the customer's next visit, or by the daily job.
- A fake, cancelled or already-used code raises a warning at once, with the reseller's directory
  contact and a report button.
- The reseller sees which codes a customer is waiting on; the admin sees them too, gets a daily
  digest, can release a registration and decides buyers' reports.
- Codes are issued only to a reseller with a published public contact (while claims are on). An admin
  can raise a trusted reseller's unpaid-code ceiling up to a setting.
- Everything a customer can see is behind `reseller_claim_enabled` (default off).

Stage 2 (ratings and reviews) is designed but not built.

## Database

`prisma/migrations/20261226000000_reseller_claim_on_redeem/migration.sql` was **applied to production on 2026-12-25** by Davin: additive
columns on `ResellerCode` and `ResellerProfile`, and the table `ResellerCodeReport`. `money-service`
does not mirror them and has no source change.

## Rollout order (merging to `main` deploys production)

1. Davin applies the migration. Done on 2026-12-25.
2. Merge (done 2026-12-25; both deployed, both crons registered). It deploys the monolith and `operation-service` together: check that both deployed, and that
   the Vercel plan allows the two added crons (`/api/cron/reseller-claims`,
   `/api/cron/reseller-queue-digest`).
3. A lawyer reviews the v3.4 amendments; the `.docx` templates are updated and resellers sign.
4. Publish a contact channel and handle for every reseller.
5. Turn `reseller_claim_enabled` on. `operation-service` must be running the new code by now: it sends
   the four new e-mails, and older code skips unknown events, so those mails would be lost. None of them
   can be queued while the switch is off.

The activation time shown to customers assumes an admin confirms payments every day, weekends
included.

## Settings added (admin reseller settings page)

| Setting                                | Default |
| -------------------------------------- | ------- |
| `reseller_claim_enabled`               | off     |
| Codes one account may have waiting     | 3       |
| Highest raised ceiling                 | 50      |
| On-time share a trusted reseller needs | 90%     |

## Verification (2026-12-25)

| Check                                                | Result                                                                                                                                               |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit`, `npm run lint`, `npm run build`  | pass                                                                                                                                                 |
| `npm run test:ci`                                    | 968 suites, 29,571 tests passed (6 suites, 104 tests skipped), after the review fixes                                                                |
| `operation-service` `npm test`                       | 1,438 passed; 2 auth two-factor tests failed under load and pass when run alone                                                                      |
| `money-service` `npm test`                           | 94 suites, 1,815 passed (2 suites skipped); no source change                                                                                         |
| `prisma migrate deploy` on an empty scratch database | all 72 migrations apply, the new one included                                                                                                        |
| Reseller `*.pg.spec.ts`                              | pass, except `application.pg.spec.ts` as committed: its `wallet()` is not checksummed (already listed in `waiting-on.md`); 18/18 with a valid wallet |

On a new machine or worktree, `operation-service` and `money-service` need `npm ci`, `npx prisma generate`
and (operation-service) `npm run build --prefix packages/types` before their tests run.

### Local walk-through

`next dev` with a scratch PostgreSQL and Redis. The wholesale confirm was written to the database by a
script (money-service was not run).

| Step                                                        | Seen                                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| A code that was never issued                                | "Possible fake code" with the reseller's directory card; report sent                                           |
| A revoked code                                              | "Code cancelled" with the card                                                                                 |
| An unpaid code, typed in lower case                         | "Code registered, waiting for activation", expected time next day 10:00                                        |
| Plan page while waiting                                     | the same notice above the plan                                                                                 |
| The same code from a second account                         | "Code already used" with the card                                                                              |
| Confirm, then the daily claims job                          | activated 1: the buyer is PRO until 2027-01-24, the notice is gone                                             |
| Reseller dashboard                                          | "Customers waiting for your payment: 1"; "Customer waiting since" on the code, which can be copied             |
| After the review fixes: a paid claim, buyer opens `/redeem` | taken to the plan page showing the PRO pass; the header badge catches up within 30 seconds (the session cache) |

**Not seen in a browser:** the admin screens (they need an account with two-factor authentication;
component tests cover them), the money-service confirm path, real e-mail delivery, a phone, and the
right-to-left layout of the new notices.

## Decisions taken while building (each open to change)

- Warnings show only for reseller codes; a mistyped `FREE-` sample code keeps the old message.
- A former reseller's contact is shown only from a listing that is still published.
- A cancelled or expired registration stays on the customer's list for 30 days.
- The waiting banner sits in the billing layout, so it also shows on the cancel and change-plan pages.
- The admin digest is queued only while the program and claim switches are on.
- A raised ceiling can be set only on an active reseller; clearing it is always allowed.

## Final review and what it changed

One fresh reviewer found nothing critical. Fixed, each test first: an unpaid card checkout read as a
payment being checked late; a code past its payment deadline could still be claimed; warnings, the
seller card, typed-code reports and copying an unpaid code were not behind the claim switch; releasing
a claim could race with its activation; a buyer whose visit activated a claim saw the old plan.

## Open for Davin

- A suspended reseller with a payment already submitted shows the buyer "closed", as the design says,
  yet the payment can still be confirmed and the buyer then gets PRO. Keep, or show "being checked"?
- Deleting an account does not clear its claim data (`claimedByUserId`, `claimedCountry`) or its code
  reports. Needs a privacy decision.
- A lawyer has to review the v3.4 amendments; the 19 non-English translations are drafts.

## Known and left as is (minor)

- Two reports of one code sent at the same instant can both be stored (limit: 5 an hour).
- The admin daily mail keeps counting a paid claim that cannot activate until it is released.
- The "not yet activated" notice does not say why (for example the 365-day limit).
- The reseller dashboard shows the contract’s unpaid limit, not a raised one.
