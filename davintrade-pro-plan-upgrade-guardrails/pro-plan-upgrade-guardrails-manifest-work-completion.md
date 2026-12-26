# PRO Plan Upgrade Guardrails: Work Completion Manifest

Reference for any agent that changes, extends or debugs the guardrails that stop a customer from
losing money when buying or receiving PRO. Written 2026-12-22.

**Status:** merged as PR [#625](https://github.com/ripper7375/trading-alerts-saas-public/pull/625)
(work commit `28f6a33d`, merge commit `5302c338`) and deployed to production on 2026-12-21.
**Two defects found afterwards (D1, D2) were fixed, merged as PR
[#628](https://github.com/ripper7375/trading-alerts-saas-public/pull/628) (work commit `673c84e3`,
merge commit `3495b0a1`) and deployed on 2026-12-22. Read section 2.**

Where this file and the code disagree, the code wins. Line numbers are left out on purpose: search
for the symbol names.

---

## 1. Read this first (60 seconds)

- A user can be PRO through: (1) card (Stripe), (2) transfer / wallet, (3) partner, (4) trial,
  (5) a code bought from a reseller.
- The goal: **a customer never pays twice for the same days, and never loses days already held.**
- Creation-time checks refuse a payment that would be wasted. A webhook-time check parks a card
  payment that arrives anyway. Stacking payments keep the old days and tell the customer.
- One small pure module decides "what does this account hold?":
  `lib/billing/held-plan.ts`, byte-copied to `money-service/src/stripe/held-plan.ts`.
- Card checkout and the Stripe webhook exist **twice** (monolith and money-service). Change both.

## 2. Defects found after the first release (fixed 2026-12-22)

Both were found, fixed and released on 2026-12-22 (PR #628). The first release (`5302c338`) has
both, so **never roll `money-service` or the monolith back to it**.

### D1. The parked subscription's invoice could overwrite the existing plan (money)

**Cause.** The webhook parks a duplicate checkout (section 6.2) and cancels the new subscription,
but Stripe still sends that subscription's `invoice.*` events. `findSubscriptionForInvoice` found no
row by its id and fell back to `stripeCustomerId`; a row sharing the customer (a returning card
customer; transfer approval and code redemption keep `stripeCustomerId`) then had `status`,
`expiresAt`, `planType` and `amountUsd` rewritten. A bank-transfer plan could be cut short.

**Fix.** In both stacks `findSubscriptionForInvoice` returns null for the customer-id fallback when
the invoice names a subscription and `cardCheckoutConflictOf(row, thatId)` is not null. A dead row
still matches, so a returning customer's first invoice can arrive before the checkout event.

**Rule for the future:** never match a Stripe event to a row by customer id alone without this check.

### D2. The web checkout page blocked a trial user (broken rule)

**Cause.** `CheckoutAccess` (`components/payments/checkout-access.tsx`) stopped every session with
`tier === 'PRO'`, which includes a no-card trial, although the API accepted them.

**Fix.** For a PRO session the gate reads `GET /api/subscription` and lets through an account that is
only in a running trial (`subscription: null`, `trial.status = ACTIVE`, `trial.endsAt` ahead), next
to the existing dLocal renewal exception. A failed read still stops them. A PRO visitor now sees the
loading state for one request before the "already PRO" notice.

## 3. The owner's rules and decisions (Davin, 2026-12-21)

1. PRO from card, transfer, partner or trial: no further card, transfer, partner, trial or code
   until PRO ends. The trial is granted once only.
2. PRO from a code: no card, transfer, partner or trial until PRO ends; another code extends it.
3. **Amendment:** a user may subscribe before the trial ends.
4. **Decision:** keep day-stacking where the code allows it (below), but **tell the customer** how
   many days were carried over and the new end date and time.
5. **Decision:** a duplicate card payment is refunded **by an admin**, not automatically.

### Deliberate exceptions to rules 1 and 2 (days stack, nothing is lost; do not "fix" them)

| Case                                                | Why it stays                                           |
| --------------------------------------------------- | ------------------------------------------------------ |
| Transfer paid on a transfer plan or a code plan     | `PREPAID_EXPIRING_REMINDER` mails invite early renewal |
| Transfer paid during a trial (+1 bonus month, once) | Existing conversion feature                            |
| Code redeemed during a no-card trial                | Follows the "subscribe before the trial ends" rule     |
| dLocal early renewal (`renew_now`)                  | Existing feature; dLocal is being retired              |

**Free sample codes (D-2, Davin 2026-12-22):** a trial that came from a free sample code
(`TrialGrant.path = 'sample_code'`) earns **no** bonus month on a transfer paid during it. Its
days are still carried over (`start = max(now, trial end, current expiry)`). The `no_card` and
`card` trials keep the bonus (`lib/transfer/review.ts`).

## 4. Eligibility matrix as implemented

Rows are what the account holds, columns what the user tries.

| Holds \ Tries                          | Card checkout          | Bank transfer       | Redeem code                         |
| -------------------------------------- | ---------------------- | ------------------- | ----------------------------------- |
| Live card (incl. cancel-at-period-end) | refused `ALREADY_PRO`  | closed (404)        | refused `LIVE_CARD_SUBSCRIPTION`    |
| Bank-transfer plan                     | refused `ALREADY_PRO`  | **allowed, stacks** | refused `OTHER_PREPAID_PLAN_ACTIVE` |
| Partner comp (`RESELLER_COMP`)         | refused `ALREADY_PRO`  | closed (404)        | refused `COMP_ACCOUNT_BLOCKED`      |
| Reseller code plan                     | refused `ALREADY_PRO`  | **allowed, stacks** | **allowed, stacks** (365-day cap)   |
| Running no-card trial                  | **allowed** (since D2) | **allowed, stacks** | **allowed, stacks**                 |
| Nothing                                | allowed                | allowed             | allowed                             |

Trial starts are refused when a subscription row exists, or a trial or LINE identity was used
(`lib/trial/start-no-card-trial.ts`, `TrialGrant`, `VerifiedIdentity`). A card trial is a Stripe
`TRIALING` subscription, so it counts as a live card. "Partner (Affiliate)" was read as the
reseller partner's complimentary plan: no code grants PRO to an affiliate.

## 5. The shared rule module (`held-plan.ts`)

| Symbol                                       | Meaning                                                                                                                                                         |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `heldPlanKindOf(row, now)`                   | `CARD`: Stripe id and status `ACTIVE`, `TRIALING`, `PAST_DUE` or `UNPAID`. `PARTNER_COMP` / `PREPAID`: `ACTIVE` row whose end is ahead or empty. Otherwise null |
| `blocksPrepaidPayment(kind)`                 | True for `CARD` and `PARTNER_COMP` (cannot be stacked)                                                                                                          |
| `cardCheckoutConflictOf(row, newSubId, now)` | Held kind that a paid card checkout would destroy or duplicate; null for the same subscription (replay)                                                         |
| `runningTrialEndOf(user, now)`               | End date while `trialStatus = ACTIVE` and ahead                                                                                                                 |
| `trialEndForCheckout(end, now)`              | That date if at least `CHECKOUT_MIN_TRIAL_LEAD_MS` (2 days 10 minutes) away, else null                                                                          |

A `CANCELED` card row can still carry a future date. It is **not** paid time: do not treat it as
`CARD`. The module has no imports so the two copies stay byte-identical (a test compares them):
edit `lib/`, then copy.

## 6. Flows

### 6.1 Card checkout (`POST /api/checkout`, money-service `POST /v1/stripe/checkout`)

1. Read the subscription row and the user's trial columns.
2. Refuse `ALREADY_PRO` when `tier = PRO`, unless a trial is running **and** no plan is held.
3. A running trial never gets a second `trial_period_days`.
4. If `trialEndForCheckout` returns a date, pass it as the last argument `carryTrialUntil` of
   `createCheckoutSession`, which sets `subscription_data.trial_end`. No `trial: '1'` metadata
   (it is not a new trial). Under 2 days 10 minutes left: charged at once (accepted loss).

`MIGRATE_WRITE_APIS_MONEY_STRIPE=true` makes the monolith forward checkout to money-service.

### 6.2 Stripe webhook, `checkout.session.completed`

If `cardCheckoutConflictOf` is not null, do **not** touch user or subscription. Instead:
cancel the **new** subscription, write `FraudAlert` (`DUPLICATE_PRO_PAYMENT`, `HIGH`,
`additionalData: {sessionId, subscriptionId, customerId, held, cancelled}`), write an in-app
notice. Never throws. An admin refunds from the alert. The parked subscription's invoice events are ignored by
`findSubscriptionForInvoice` (D1).

- Monolith: `lib/stripe/webhook-handlers.ts`, `lib/stripe/duplicate-card-payment.ts`.
- money-service: `stripe-webhook.service.ts` (`parkDuplicateCardPayment`), with a narrow
  `FraudAlert` model in `money-service/prisma/schema.prisma` (same table, no migration).
- Both endpoints claim the event id before handling, so a redelivery is skipped.

### 6.3 Bank transfer

- `lib/transfer/availability.ts` (`isTransferAvailable`): closed for `CARD` and `PARTNER_COMP`;
  the answer is a boolean, never a reason.
- `lib/transfer/review.ts` (`approveTransfer`): refuses `LIVE_CARD_SUBSCRIPTION` or
  `PARTNER_PLAN_ACTIVE` (409). The money has arrived, so the admin refunds. Period start is
  `max(now, trial end, current prepaid expiry)`.

### 6.4 "Days carried over" notice

When the start is later than now, `carriedDays = ceil((start - now) / 1 day)`.

| Where                                                                             | What                                                            |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `approveTransfer` result and `TIER_UPGRADED` outbox payload                       | `carriedDays`, `endsAt` (ISO)                                   |
| In-app notification (monolith, English)                                           | days and `DD/MM/YYYY HH:mm UTC`                                 |
| Confirmation e-mail (operation-service `outbox-consumer.service.ts`, `carriedOf`) | paragraph `subscription.carried`, reader's zone and date format |

`buildSubscriptionConfirmationEmail` takes `carry` and `showTrial`; `showTrial: false` for
`provider: BANK_TRANSFER` (no free-trial line on a transfer). `lib/email/i18n/` is byte-copied to
`operation-service/src/email/i18n/`. The catalog has 20 locales: `en-US` source, `en-GB` inherits
it, 18 translated (unreviewed drafts).

## 7. File inventory

| Area                  | Files                                                                                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rule module           | `lib/billing/held-plan.ts`, `money-service/src/stripe/held-plan.ts`                                                                                                  |
| Card checkout         | `app/api/checkout/route.ts`, `lib/stripe/stripe.ts`, `money-service/src/stripe/stripe-checkout.controller.ts`, `stripe.service.ts`                                   |
| Checkout page gate    | `components/payments/checkout-access.tsx`                                                                                                                            |
| Webhook               | `lib/stripe/webhook-handlers.ts`, `lib/stripe/duplicate-card-payment.ts`, `money-service/src/stripe/stripe-webhook.service.ts`, `money-service/prisma/schema.prisma` |
| Transfer              | `lib/transfer/availability.ts`, `review.ts`, `admin-route.ts`                                                                                                        |
| E-mail                | `lib/email/i18n/templates.ts`, `messages/*.ts` and their copies; `operation-service/src/email/email.util.ts`, `src/outbox/outbox-consumer.service.ts`                |
| Unchanged but related | `lib/reseller/redeem.ts`, `lib/dlocal/stacked-expiry.ts`, `lib/trial/start-no-card-trial.ts`, `money-service/src/stripe/subscription-actions.ts`                     |

## 8. Tests and verification

| Test                                                                                                                                              | Covers                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `__tests__/lib/billing/held-plan.test.ts`                                                                                                         | the rule module and the two-copies check |
| `__tests__/api/checkout-trial-eligibility.test.ts`, `money-service/src/stripe/stripe-checkout.controller.spec.ts`                                 | refusal and trial carry                  |
| `__tests__/lib/stripe/stripe.test.ts`, `money-service/src/stripe/stripe.service.spec.ts`                                                          | `trial_end`                              |
| `__tests__/lib/stripe/webhook-handlers.test.ts`, `duplicate-card-payment.test.ts`, `money-service/src/stripe/stripe-webhook.service.spec.ts`      | parking                                  |
| `__tests__/components/payments/checkout-access.test.tsx`, `__tests__/pages/checkout/provider-choice.test.tsx`, `dlocal-renewal.test.tsx`          | the page gate                            |
| `__tests__/lib/transfer/review.test.ts`, `config-availability.test.ts`                                                                            | refusals, carried days                   |
| `__tests__/lib/email/i18n/templates.test.ts`, `catalog.test.ts`, `mirror.test.ts`, `operation-service/src/outbox/outbox-consumer.service.spec.ts` | e-mail                                   |

```powershell
npx jest __tests__/lib/billing __tests__/lib/transfer __tests__/lib/stripe __tests__/lib/email __tests__/api
```

Also run `npx jest` in `money-service` and in `operation-service`, and `npx tsc --noEmit` in all
three. After a schema edit run `npx prisma generate` in `money-service`.

At release (2026-12-21): monolith related suites 227 suites / 5513 tests, money-service 92 / 1714,
operation-service 82 / 1379, all passing; PR CI 34/34. The tests did not catch D1 or D2.

After the D1 / D2 fixes (2026-12-22, local run): monolith `components`, `pages`, `lib`, `api` and
`integration` 811 suites / 26202 tests passed, with one unrelated suite failing on this machine
(`__tests__/lib/user-ban/shared-package-imports.test.ts` cannot resolve
`@trading-alerts/types/user-ban`); money-service 92 suites / 1739 tests; `tsc` clean. A stale generated Prisma client gives false `tsc` errors after a pull: run
`npm run prisma:generate` in the root and `npx prisma generate` in `money-service`.

## 9. Deploy

- Monolith: Vercel, on every push to `main`.
- `operation-service` and worker: automatic when `operation-service/**` changes.
- `money-service`: **manual**. Deploy the merged commit (dashboard "Deploy Latest Commit", or
  Railway `redeploy` with `commitSha`). A plain redeploy reuses the old build.
- Read [docs/runbooks/railway-services-deploy.md](../docs/runbooks/railway-services-deploy.md)
  first. A change to `money-service` needs Davin's sign-off before the push.
- 2026-12-21: all three services Active at `5302c338`, money-service `/health` healthy.
- 2026-12-22: `money-service` deployed at `3495b0a1`, `/health` healthy, Vercel success
  (`operation-service` unchanged). Build logs were not read line by line.

## 10. Not verified and known limits

- Nothing ran against live Stripe or a mail client. The 2-day `trial_end` minimum comes from
  Stripe's testing docs. No real payment has exercised the new paths.
- A Checkout session stays payable for 24 hours; the webhook is the backstop. The webhook's
  read-then-write is not atomic.
- A card customer who gets no trial (returning) still reads "7-Day Free Trial" in the
  confirmation e-mail.
- A code redeemed on a code plan shows the new end date, but not "days carried over".
- dLocal create still checks only `tier = PRO` with an `ACTIVE` row (dead once
  `PRICING_V2_ENABLED`). Skrill has no customer payment code.
- Private offers require `tier = FREE`, so a trial user cannot redeem one.
- The `FraudAlert` written by money-service has not been viewed on the admin fraud page.

## 11. How to change this safely

1. Changing who may buy what: update `held-plan.ts`, copy it, then check every column of
   section 4, **server and UI**.
2. Changing a webhook: change both stacks, and follow every event Stripe sends for the same
   subscription (`invoice.*`, `customer.subscription.*`, `charge.*`), not only checkout.
3. Changing what a PRO account may do at checkout: change the API **and** `CheckoutAccess`.
4. Changing a customer message: e-mail catalogs (20 locales, both copies) and, for page text, the
   dictionaries.
5. Changing the outbox payload: add optional fields only; an old consumer must still send the mail.
6. Money, auth and secrets changes need Davin's approval (`.claude/rules/non-negotiables.md`).
