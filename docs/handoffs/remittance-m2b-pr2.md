# Remittance Agent M2b PR-2: billing twins, reminder and Stripe guard (D-2)

**Date:** 2027-01-02 · **Branch:** `claude/remittance-m2b-pr2` (worktree
`.claude/worktrees/remittance-m2b2`, from `origin/main` at `6fd61fdc4`) ·
**In PR review against `main`, not merged.**

## Merge notes

- **Davin's sign-off is needed:** merging auto-deploys `money-service`.
- No migration, no grant, no new environment variable.
- PR-1 (`operation-service`): Davin reported it Active with `/health` 200; the Railway
  status of `operation-service` and its worker on `6fd61fdc4` is success.
- Preflight by hand: no new Stripe event type, cron registration, flag, dashboard setting,
  backfill or column grant. `money-service` reads and writes only tables `money_svc`
  already has (`prisma/roles/roles.sql`).
- **One live behaviour changes on merge** (D-2, below). The rest is inert until a
  `REMITTANCE_AGENT` subscription row exists, which nothing writes before M4c.
- Follow `.claude/protocols/merge-preflight.md`, then "ทำ catch-up".

## What changed

- `REMITTANCE_AGENT` added to the four byte-copied twins (`prepaid`, `stacked-expiry`,
  `held-plan`, `subscription-actions`). Not added to `isResellerSubscriptionProvider`.
- `lib/reseller/redeem.ts`: a reseller code refuses a running remittance pass (1-a).
- `lib/billing/renew.ts`: "Renew now" goes to `/pay/local` (the page arrives in M4b).
- Revenue, churn, tax-threshold and sample-funnel filters (6 places) count remittance payments.
- Invoice list and receipt: own provider label, own receipt
  (`lib/billing/remittance-receipt.ts`, no agent, account or fee on it).
- Admin user page label; cancel and change-plan page provider unions.
- `money-service` payment reminders: a dedicated query emits `REMITTANCE_RENEWAL_REMINDER`
  7 and 3 days before expiry, not gated on `TH_TRANSFER_ENABLED`. `aggregateId` = buyer;
  payload `{ priceUsd, durationDays, expiresAt }`. Price and duration are today's settings,
  read fail-closed (nothing sent or recorded if either is unreadable). It does not use
  `requirePricing()`, which also needs the never-seeded fee.

## D-2: `isNonStripePrepaidRow` (in `prepaid.ts`, used by both webhook stacks)

Applies when an invoice is matched by Stripe **customer** id to a row with no Stripe
subscription and a prepaid marker. Covers paid and failed invoices.

| Row status                     | Invoice names a subscription | Invoice names none |
| ------------------------------ | ---------------------------- | ------------------ |
| `ACTIVE` (running, or ran out) | ignored                      | ignored            |
| closed (`CANCELED`)            | applied (returning customer) | ignored            |

This protects **existing** dLocal, Thai bank-transfer and Skrill rows too, not only
remittance (reseller rows were already skipped). In the two gap cases, an invoice naming
no subscription or a pass that ran out but is not downgraded yet, an invoice used to
rewrite such a pass or set it to `PAST_DUE`.

Residuals:

- An ignored **paid** invoice is only logged (same as a parked duplicate): no admin alert,
  so a refund would have to be noticed in the logs or in Stripe.
- A returning customer on a pass that ran out but is not yet downgraded would lose the
  record of a first invoice that beat the checkout event. Checkout refuses a PRO account,
  so this needs a checkout session opened earlier.

## Deferred to M4a: expiring unpaid remittance orders on card checkout

No orders and no ledger exist yet. A comment marks both places (`handleCheckoutCompleted`,
next to the `transferOrder` expiry). M4a must expire the user's `WAITING_PAYMENT` orders
there, release `reserveState` with its ledger entry and reverse the DRR charge (clamped),
in one transaction, in both stacks.

## Notes for later milestones

- **M4c activation** must write the row as the bank-transfer approval does:
  `clearedPrepaidFields()`, `billingProvider = 'REMITTANCE_AGENT'`, and
  `stripeSubscriptionId` and the other Stripe columns nulled. A leftover
  `stripeSubscriptionId` hides the pass from the downgrade job and from D-2.
- **M4c reminder:** it skips a user with a Thai slip in review, but not one with a
  remittance order under review. Add that when orders exist.
- The reminder does not read `remittance_program_enabled`: after a kill switch it would
  still point at `/pay/local`.
- `/settings/billing` shows "No payment method on file." for a remittance pass. It needs a
  label with 20-locale strings (not in the §11.1 list; suggested for M4b).
- `checkExpiringSubscriptions` now also flags remittance rows (`renewalReminderSent`). It
  mails nobody, so there is no second reminder.

## Deviations and choices

All approved by Davin, 2027-01-02, with the D-2 table and the deferred notes above.

1. Expiring remittance orders is deferred to M4a, as the order allowed.
2. D-2 lives in the byte-copied `prepaid.ts` so both stacks share one rule.
3. An invoice naming no subscription is refused even on a closed pass. The order asked not
   to skip every **paid** invoice on a dead row; one that names a subscription still applies.
4. Remittance reminders reuse the `RENEWAL_7` / `RENEWAL_3` kinds in `ReminderSend` (no
   migration).
5. New file `lib/billing/remittance-receipt.ts`: the dLocal builder would have mislabelled it.

## Check: `PRO_TIME_SIGNAL_EVENT_TYPES` (`operation-service`, not changed)

**Recommendation: add both `REMITTANCE_ORDER_CONFIRMED` and `REMITTANCE_ACCESS_REVOKED`
before M4c first emits them.** The meter counts down only Reseller-code plans and sample
trials. A user on either who buys a remittance pass would keep an open meter showing the
old end date until it re-reads. The signal only says "re-read", so extra sends are harmless.
Whether the meter should **show** remittance passes is a separate product decision.

## Follow-up plan: `TIER_DOWNGRADED` "pass has ended" wording

Today the e-mail says the subscription was cancelled, also for a pass that simply ran out.

1. `operation-service` first: accept an optional `provider` in the payload; for a prepaid
   provider send a "your pass has ended" e-mail (20 locales and the byte-copied mirror),
   linking `/pay/local` for `REMITTANCE_AGENT`. Without the field, keep today's e-mail.
2. Then `money-service`: add `provider: prepaidProviderOf(subscription)` to the `EXPIRED`
   payload in `crons/subscription.service.ts`.

## Found while testing D-2 (existing behaviour, not changed)

For a returning customer whose row is closed, if `invoice.payment_succeeded` arrives
before `checkout.session.completed`, the invoice sets the row to `ACTIVE` with a future
end date. The checkout handler then reads it as a held plan and parks the new card
subscription as a duplicate. Found by reading both handlers; not reproduced in a test.

## Verification

| Check                                                             | Result                     |
| ----------------------------------------------------------------- | -------------------------- |
| New tests run against the original source                         | 48 fail; 1 suite no build  |
| Root `jest` on billing, Stripe, analytics, invoices, guards (UTC) | 65 suites, 1,786 passed    |
| `money-service` `jest` (all)                                      | 102 suites, 1,969 passed   |
| Root `tsc --noEmit`, `money-service` `tsc --noEmit`               | clean                      |
| `money-service` `npm run build`                                   | passed                     |
| `eslint` on changed root files; `prettier --check` (EOL auto)     | clean                      |
| Root `npm run test:ci` (UTC)                                      | 1,080 suites passed, 3 not |
| Those 3 after updating their pinned provider list                 | 33 tests passed            |
| Root `npm run build` (Next.js)                                    | passed                     |

The 3 suites pinned the old provider list (`check-expiring-subscriptions`,
`downgrade-expired-subscriptions`, `admin-analytics-users`); only assertions changed, and
the full root suite was not run a second time. 32,393 tests passed in that run. 7 root
suites are skipped on this machine, as are the 5 `money-service` Postgres specs.

Not run: a real webhook delivery, a real reminder e-mail, the money-service Postgres specs,
and no page was looked at in a browser.

A fresh worktree on this machine needs `git -c core.longpaths=true worktree add`,
`pnpm install`, `npm run prisma:generate`, `pnpm --filter @trading-alerts/types run build`,
then `npm ci` **and `npm run prisma:generate`** in `money-service`.
