# Reseller View Bonus v2: Milestone 4 completion handoff (2026-12-23)

**Status:** M4 built and verified on `feat/reseller-view-bonus-m4` (worktree
`.claude/worktrees/reseller-m4`, from `origin/main` `02cabbd0`), in a draft PR against `main` (not
merged when this was written; the PR is the current source for that). **Not deployed.** Davin applied
both migrations to `<PROD_DB>` (his confirmation, 2026-12-23; `merge-gate` reads both as finished in
`_prisma_migrations`). The tables, column and grant were not separately inspected. Nothing was applied
to `<STAGING_DB>` by the Executor. The whole feature is behind `RESELLER_WISE_PAYOUT_ENABLED` (off
unless `true`). **Pre-M4 (D-9) is not confirmed.**

- Spec: addendum v2.0 §3.4, §4, §5 (untracked, in `D:\SaaS`); review Items 8, 10, 11, R5–R8, R16, R18–R20.
- Manual `WISE`, `SKRILL` and `USDT_TRC20` (per claim, Binance TH ledger) payouts are unchanged.
- Affiliate `Commission` / `PaymentBatch` / `DisbursementTransaction` / `AffiliateWiseRecipient` /
  `WiseTransfer`: no schema or behaviour change.

## Migrations (apply in this order, **before** either deploy)

1. `20261222030000_reseller_view_bonus_v2_m4`: four new tables, `ResellerViewBonusClaim.payoutItemId`
   (`ON DELETE RESTRICT`), and the rebuilt `ResellerViewBonusClaim_payout_ref_unique_idx`
   (`WHERE "payoutReference" IS NOT NULL AND "payoutItemId" IS NULL`, R5).
2. `20261222040000_grant_money_svc_reseller_view_bonus_m4`: `SELECT, INSERT, UPDATE` on the four
   tables, mirrored in `prisma/roles/roles.sql`. Never re-run `roles.sql` on production.

## Rollout order

1. **Done (Davin, 2026-12-23):** apply both migrations to `<PROD_DB>`. Do not run them again. (Both
   apps select `payoutItemId`, so the old database would break the claim decision under the new code.)
2. After Davin's sign-off for the `money-service` change, merge. `money-service` auto-deploys on `main`, and Vercel builds the monolith. Leave
   `RESELLER_WISE_PAYOUT_ENABLED` unset on both.
3. Close Pre-M4. Then set `RESELLER_WISE_PAYOUT_ENABLED=true` on **both** Vercel and `money-service`.

## Environment variables

| Variable                                                | Where                    | Meaning                                  |
| ------------------------------------------------------- | ------------------------ | ---------------------------------------- |
| `RESELLER_WISE_PAYOUT_ENABLED`                          | Vercel and money-service | `true` turns M4 on; anything else is off |
| `WISE_FUNDING_MODE`                                     | money-service (not set)  | unset means `MANUAL`; keep it so         |
| `WISE_API_TOKEN`, `WISE_PROFILE_ID`, `WISE_ENVIRONMENT` | money-service (existing) | reused; no new secret                    |

Names checked 2026-12-23: the three reused Wise variables are on `money-service`;
`RESELLER_WISE_PAYOUT_ENABLED` is on neither `money-service` nor Vercel production.

To stop payouts once live, use the pause switch (`/admin/disbursement/settings`), which now covers
reseller payouts too. Turning the flag off hides `cancel` / `mark-funded` for drafted batches.

## Pre-M4 checklist (Davin, on the Thailand Wise Business account)

- [ ] The account can hold a USD balance and receive a USD top-up.
- [ ] Creating a batch group with `sourceCurrency: USD` through the API works with the production
      token (the recorded sandbox limit, 403 on recipient writes with a read-only token, must be gone).
- [ ] Creating a recipient (`POST /v1/accounts`) is allowed by that token.
- [ ] A completed batch group returns `payInDetails` that can be funded by hand (`MANUAL`).
- [ ] The webhook subscription for `transfers#state-change` and `transfers#payout-failure` is live.
- [ ] One end-to-end run in the Wise sandbox with the flag on (nothing has touched real Wise yet).

## What M4 does

- **Cron** `create-reseller-bonus-payout-batch`, `0 2 5 * *`: claims `APPROVED`, unlinked,
  `reviewedAt` before the 1st, contract `MONTHLY_5TH_BY_10TH`, reseller method `WISE`. Gates are checked
  before linking (`HELD_TAX_DOC`, `HELD_NO_RECIPIENT`, `HELD_BANK_CHANGE_72H`,
  `HELD_BOUNCE_UNRESOLVED`, `ROLLED_OVER_BELOW_MIN`); the final-payout sweep waives the minimum. One
  batch per `(method, periodKey)` (R16). Off while the flag is off or payouts are paused.
- **Admin** `/admin/resellers/bonus-payouts`: preview, prepare → complete → mark funded, or cancel.
  Every mutation: `JwtAuthGuard` + `AdminGuard` + `StepUpGuard`; money-service
  `/v1/reseller/payout-batches/*`.
- **Reseller** bank card in the View Bonus tab: `/v1/reseller/wise-recipient*`, password + 2FA step-up
  (`/api/reseller/payout-step-up`), 72-hour hold, the existing `PAYOUT_DETAILS_CHANGED` notice.
- **Webhooks:** `ResellerWiseReducer` handles a transfer only when no Affiliate transfer has that id;
  one transaction per event, compare-and-set ordering, pay once, reverse once. `balances#update` stays
  informational (R18). A retried draft writes the fresh quote before calling Wise (R20 not copied).
- **Guards:** manual `PAY` / `REJECT` refused while linked (R6); breach skips linked claims; account
  deletion blocked while an item is `PENDING` / `PROCESSING`; SLA alerts for a batch nearing the 10th
  and for transfers stuck 72 h or with active issues.

## Deviations and decisions to review

**Davin, 2026-12-23:** keep deviation 1 (bounce hold) and deviation 2 (conservative sweep bound). The
notice wording (7) is left for the M0 / polish follow-up.

1. **Bounce hold (added).** The spec returns claims to `APPROVED` on `bounced_back`, but Wise may still
   deliver a bounced transfer. Without more, the claims could be paid twice. So while any transfer of a
   reseller is `bounced_back`, they are held out of new batches and manual `PAY` is refused
   (`PAYOUT_BOUNCE_UNRESOLVED`); if Wise then sends `outgoing_payment_sent`, the same claims are marked
   `PAID` again. The Affiliate path does not revert on a bounce.
2. **Final-payout sweep bound.** money_svc cannot read `ResellerVideoSubmission`, so "all claim windows
   closed" uses `endDate + window + grace` per monthly contract, and 7 days after the last rejection.
   It is never earlier than the per-video answer, but can be later (also for convenience termination).
3. **`ResellerPayoutItem.claimIds` (added column).** The claims the amount was computed from; needed to
   pay exactly those on a re-delivery after release.
4. **Batch statuses:** `DRAFT`, `NEW`, `AWAITING_MANUAL_FUNDING`, `FUNDED`, `CANCELLED`. A cancelled
   month is not re-drafted (unique `periodKey`): its claims go to next month's batch, or pay manually.
5. **Manual PAY also refuses the reference of a batched transfer** (the unique index no longer covers
   batched claims).
6. **Held summary** is returned by the cron and written as one `BONUS_PAYOUT_HELD` audit row per
   reseller, month and reason; there is no batch column for it.
7. **Payout-change notice wording** says "affiliate account" (operation-service template); not changed
   here (other service, 20 locales). Follow-up.
8. **No reconciliation cron** for reseller transfers (the Affiliate one reads `WiseTransfer` only); a
   lost webhook shows up as a stuck-transfer SLA alert.
9. **Batch group version** is re-read from Wise before `complete` / `cancel` (the Affiliate path uses the
   version stored at creation).

## Verification

| Check                                                                          | Exit | Result                                                   |
| ------------------------------------------------------------------------------ | ---- | -------------------------------------------------------- |
| `npm run prisma:generate` (market-data + non-market-data)                      | 0    |                                                          |
| `money-service`: `npx prisma generate`                                         | 0    |                                                          |
| `npm run validate:types`                                                       | 0    |                                                          |
| `npm run validate:lint`                                                        | 0    |                                                          |
| `money-service`: `tsc --noEmit`                                                | 0    |                                                          |
| `pnpm audit --prod --audit-level=high`                                         | 0    | 8 reported: 7 moderate (2 ignored), 1 high (ignored)     |
| Root Jest                                                                      | 0    | 905 suites / 28100 passed, 89 skipped (4 suites skipped) |
| `wise-payout.test.tsx` (added after that run)                                  | 0    | 4 passed                                                 |
| `money-service` Jest                                                           | 0    | 93 suites / 1785 passed, 53 skipped (the PG suites)      |
| PG 18: `reseller-wise-payout.pg.spec.ts` + `reseller.pg.spec.ts` (`money_svc`) | 0    | 53 passed (8 new + 45)                                   |
| PG 18: `reseller-migration.pg.spec.ts`                                         | 0    | 44 passed                                                |
| `node scripts/agents/check-operating-docs.mjs`                                 | 0    | 52 documents                                             |

- PG runs used a throwaway local PostgreSQL 18: the whole migration history applied cleanly to an empty
  database with `prisma migrate deploy`, then `prisma/roles/roles.sql`; `prisma migrate diff` shows no
  drift from M4 (only the two hand-written composite keys that were already there).
- **Not green, not from M4:** `__tests__/lib/reseller/application.pg.spec.ts` fails (its `wallet()` helper
  lacks a valid TRC-20 checksum; already listed in `waiting-on.md` under M1). It is skipped in CI.
- A first root Jest run exited 1 only because the fresh worktree had not built `packages/types`.
- **Not done:** no screen was viewed in a browser (they need a sign-in, `money-service`, Redis and the flag),
  `next build` was not run, nothing ran against real or sandbox Wise, and the 18 non-English strings are
  drafts no native reader has seen.

## Files

- New: `money-service/src/reseller/wise-payout/**`, `app/api/reseller/wise-recipient/**`,
  `app/api/reseller/payout-step-up/`, `app/api/admin/resellers/payout-batches/**`,
  `app/admin/resellers/bonus-payouts/`, `components/reseller/dashboard/wise-payout-card.tsx`,
  `lib/reseller/wise-payout.ts`, the two migrations,
  `money-service/src/reseller/reseller-wise-payout.pg.spec.ts`.
- Changed: both Prisma schemas, `roles.sql`, Wise module + webhook processor, reseller bonus / admin /
  cron services, scheduler + trigger controller, `account-guard.ts`, system jobs, 20 dictionaries,
  pause-switch copy, both `.env.example`, generated money-api client, guard tests.
