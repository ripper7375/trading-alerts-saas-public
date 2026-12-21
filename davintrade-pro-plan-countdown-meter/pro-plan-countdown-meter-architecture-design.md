# PRO Plan Countdown Meter — Architecture & Design

|                 |                                                                                                                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Status**      | APPROVED by Davin on 2026-12-21 (v2, with OD-7 = no and OD-8 = option Y). Phase 1 is built and committed (branch `feat/pro-countdown-meter`); Phases 2 and 3 are planned and await approval (§14.4). The build plans are in `plans/`. |
| **Date**        | 2026-12-21                                                                                                                                                                                                                            |
| **Prepared by** | Claude Code, from the live code (file references throughout; where I could not verify something it says so)                                                                                                                           |
| **Surface**     | `/usage` (Usage Meter), PRO users on a **Reseller-code plan** only (D-1)                                                                                                                                                              |
| **Covers**      | Phase 1 in full (buildable without a migration). Phase 2, the top-up history, as a design (also without a migration). Phase 3, push: a sketch here, a full design in `pro-plan-countdown-meter-phase-3-push-design.md`.               |
| **Language**    | English (agent artifact). Chat with Davin follows the language policy.                                                                                                                                                                |

**What changed in v2**

| Davin's feedback (2026-12-21)                                                                      | Where it landed                                                                                         |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1. PRO does not stop when the counter reaches zero: users must be told                             | The access note and two extra phases: §4.5. Finding F-1. The approved hourly check (OD-1): WU-0.        |
| 2. Time cannot be added across channels, so the meter is for Reseller codes only (the top-up plan) | Decision D-1 (§14.1), scope in §0 and §1.3, the resolver in §4.4. Card and wallet channels are dropped. |
| 3. The history of each top-up (each code) is Phase 2                                               | §6                                                                                                      |
| 4. OD-1 to OD-6 accepted as recommended                                                            | §14.1, with the effect of each on the design                                                            |

Also changed while I re-checked the code:

- The plan check runs **twice** a day (01:00 and 04:00 UTC, which is 08:00 and 11:00 in GMT+7), not once. The longest wait after zero is about **21 hours**, not 24 (F-1).
- Phase 2 needs **no ledger table and no trigger**: every redeemed code is already stored with who, when and how many days (F-3, §6). This replaces the "L3 trigger" part of OD-4.
- Two new points were decided when Davin approved v2: **OD-7 = no** and **OD-8 = option Y** (§14.3).

---

## 0. Summary

**What Davin asked for.** On `/usage`, a PRO user sees a live countdown of the PRO time they have left ("3 months : 18 days : 12 hours : 15 minutes"). When the user adds time with a code bought from a Reseller, the remaining time grows by that amount straight away, so the user can see and trust that the code became time on the plan.

**Scope (Davin, D-1).** The meter is for the **Reseller-code top-up plan only**: a PRO plan whose time comes from codes redeemed at `/redeem`. Time cannot be added across channels (F-2): a PRO user cannot pay by card (`ALREADY_PRO`), and a code is refused while a card plan or another prepaid plan is live. So users on a card, dLocal, bank-transfer, Skrill, partner or trial-only plan do not get the meter, and their `/usage` page is unchanged.

**What this document proposes (Phase 1).**

- The server reads the one date that decides when a code plan ends (`Subscription.expiresAt` of a `RESELLER_CODE` row, through the same function that redemption stacks on) and sends the page a snapshot of **absolute timestamps plus the server's clock**.
- The browser ticks every second from those timestamps (no per-second requests) and re-syncs every 30 s and whenever the tab comes back into view.
- When a re-sync moves the end date forward, the page shows "+N days added from a Reseller code".
- **The access note (D-2).** PRO does not stop at 0:00:00. The meter says so in small print at all times, and from 72 hours before the end it shows when PRO is expected to switch off for this user (F-1, §4.5).
- **No database migration. No change to payment, webhook or auth code.** New: one pure library, one read-only API route, one client component, an edit to `app/usage/page.tsx`, and 9 new i18n keys. One approved change outside the page: how often the plan check runs, for Reseller-code plans only (WU-0; OD-1 and OD-8).

**Phase 2 (D-3)** is the **top-up history**: one row per redeemed code (when, how many days, last four characters). It is built from rows that already exist (`ResellerCode`), so it needs no migration either (§6).

**Findings to read before approving** (evidence in §2.7):

| #   | Finding                                                                                                                                                                           | Why it matters                                                                                                                                                                                                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-1 | **PRO does not end when the timer reaches zero.** The job that withdraws expired prepaid plans runs at 01:00 and 04:00 UTC only.                                                  | A user can sit at 0 for up to about 21 h and still have PRO. The meter carries a note and shows the expected switch-off time (§4.5). The approved hourly check (OD-1, WU-0) cuts the wait to about an hour.                                                           |
| F-2 | **Time can only be added inside one channel.** A PRO user cannot pay by card (`ALREADY_PRO`); a reseller code is refused while a card plan or another prepaid plan is live.       | This is why the meter is for Reseller codes only (D-1). The other channels get no meter.                                                                                                                                                                              |
| F-3 | **Nothing on the subscription records what was added** (`expiresAt` is overwritten), **but every redeemed code is kept** in `ResellerCode`, and a redeemed code is never revoked. | Phase 1 shows an addition by observing the end date move. Phase 2 builds a permanent history from the redemption rows, with no ledger (D-3).                                                                                                                          |
| F-7 | **`/redeem` and `/usage` are different pages.**                                                                                                                                   | The "time added" chip appears only when `/usage` is already open (another tab or device) while the code is redeemed. For a user who redeems and then opens `/usage`, the first sign is the new total. Phase 2 addresses this (OD-7: no one-line shortcut in Phase 1). |
| F-8 | **The plan check has no exemption for a bank-transfer slip still in review** (the no-card trial job has one, decision D11).                                                       | Running the check hourly for every prepaid plan would withdraw PRO within the hour from such a customer until the approval re-grants it. **OD-8 ⚠**, decided as option Y, is the narrower, additive way.                                                             |

**How Davin's requirements map to the design**

| Requirement                                                     | How the design meets it                                                                                                                                                            | Where     |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| A real-time countdown for PRO users on a Reseller-code plan     | An absolute end instant, ticked locally every second, corrected for wrong device clocks                                                                                            | §4.6–§4.7 |
| A code bought from a Reseller and redeemed adds time at once    | Redemption writes the new end date inside its own request; an open `/usage` tab shows it within 30 s, instantly when the user returns to the tab                                   | §5        |
| Users see and trust that the code became time                   | A "+N days added from a Reseller code" chip when `/usage` is open; the redeem screen, notification and e-mail already state days and date; the permanent top-up history is Phase 2 | §4.8, §6  |
| Users know PRO outlives zero and when it will really stop (D-2) | A permanent note, then the expected switch-off time from 72 h before the end, then explicit "run out" and "switching" states                                                       | §4.5      |
| Card or wallet payments adding time (the original wording)      | Dropped by D-1: those channels cannot top up a running PRO plan (F-2), so those users get no meter                                                                                 | §1.3      |

**Decisions** are in §14: what Davin decided (§14.1), my own calls (`AD-n`, §14.2; reverse any by saying so) and the two points decided when v2 was approved, OD-7 and OD-8 ⚠ (§14.3). Nothing is open. ⚠ means NEEDS EXPLICIT SIGN-OFF: it touches money or access semantics, so a general approval of this document does not cover it.

---

## 1. Intent, goals, non-goals

### 1.1 Why

The Usage Meter shows what a PRO user has consumed (alerts, LLM tokens) but not how long the time they hold will last. Resellers sell codes worth a fixed number of days; customers redeem them at `/redeem`. The product promise is transparency: a code must visibly turn into time on the plan, and the customer must know when PRO really stops.

### 1.2 Goals

- **G1** Show the remaining PRO time as a live countdown, to the second.
- **G2** Reflect added time within seconds of the database change (instantly when the user returns to the tab), with a visible confirmation of how much was added.
- **G3** Be correct for the Reseller-code plan and honest in the states around its end: running, expiring, run out but not yet withdrawn, and about to be withdrawn.
- **G4** Cost almost nothing at runtime: no per-second traffic, two indexed reads per re-sync, and nothing at all for users who are not on a code plan.
- **G5** Zero risk to money and access in the feature itself: read-only and display-only. The one approved exception, the plan-check schedule (WU-0), is its own change.
- **G6** Fully localized (all 20 dictionaries, including the right-to-left languages) and accessible.
- **G7** Tell the user that PRO outlives the countdown, and when it is expected to stop.

### 1.3 Non-goals (Phase 1)

- A meter for any other plan type: card, dLocal, bank transfer, Skrill, partner complimentary, or a trial with no code (D-1). Those users see `/usage` exactly as today.
- Adding time by any means other than Reseller codes, or lifting the rules that stop mixing channels (OD-2).
- Changing how a code is redeemed (stacking, the 365-day cap, refusals).
- Changing what the plan check withdraws. Only how often it runs changes (WU-0); the new hourly entry covers Reseller-code plans only (OD-8).
- A history of past top-ups (Phase 2) or push over WebSocket (Phase 3).
- Admin "view as user" for `/usage` (the page reads only the signed-in session today).
- The separate mobile app (`davintrade-mobile-app/`): the snapshot is client-agnostic, but this route authenticates with the web session.
- Showing prices or anything about how a code was paid for.
- FREE users: they keep the existing upgrade notice.

### 1.4 Anti-goals (a failure even if it "works")

- A countdown that disagrees with what the server enforces, without saying so (the access note exists for exactly this).
- A promise the system cannot keep: the note says "about", never a guarantee, because the plan check can run late.
- Any use of the countdown as an entitlement check: a user's clock must never grant or remove PRO.
- Leaking reseller-confidential data (Agreement clause 8.2): price, wholesale figure, creator, plaintext code, or the reseller handle that is part of the code string.
- Polling that scales with users × seconds, or any polling for users who have no meter.
- A hydration mismatch.

---

## 2. How it works today (live-code findings)

### 2.1 The page

`app/usage/page.tsx` is a server component. A PRO user gets two `StatsCard`s (alert count from Postgres, monthly LLM tokens from Redis); a FREE user gets an upgrade notice. The tier comes from `session.user.tier`. Strings are resolved on the server (`getDictionary()`) and passed down as props. The alert count already "fails soft" (a `.catch` shows 0), and the page mounts its own `AppHeader` (`app/usage/layout.tsx`). The countdown becomes a third block under the two cards, as in Davin's mock.

### 2.2 Where "PRO until" is stored

`Subscription` has one row per user (`userId` is unique). `User` carries the tier and the no-card trial dates. Only the highlighted row gets the meter (D-1); the others are listed so the resolver's "no meter" branch is understood.

| Situation                                 | `User`                                | `Subscription` columns that matter                                                                                                              | The end instant               | Gets the meter?       |
| ----------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | --------------------- |
| No-card trial (LINE-verified)             | `tier=PRO`, `trialStatus=ACTIVE`      | **no row**                                                                                                                                      | `User.trialEndDate`           | No                    |
| Card trial (Stripe `trialing`)            | `tier=PRO`                            | `stripeSubscriptionId`, `stripeCurrentPeriodEnd` (an estimate until the first webhook corrects it), `status` ACTIVE then TRIALING; `TrialGrant` | `stripeCurrentPeriodEnd`      | No                    |
| Card subscription                         | `tier=PRO`                            | `stripeSubscriptionId`, `stripeCurrentPeriodEnd` and `expiresAt` (written equal), `cancelAtPeriodEnd`                                           | `stripeCurrentPeriodEnd`      | No                    |
| dLocal / bank transfer / Skrill (prepaid) | `tier=PRO`                            | `dLocalPaymentId` or `billingProvider`, `expiresAt`, `prepaidReference`                                                                         | `expiresAt`                   | No                    |
| **Reseller code pass**                    | `tier=PRO`                            | `billingProvider=RESELLER_CODE`, `status=ACTIVE`, `expiresAt`, `amountUsd=0`, every Stripe column cleared                                       | `expiresAt`                   | **Yes**               |
| Partner complimentary plan                | `tier=PRO`                            | `billingProvider=RESELLER_COMP`, `expiresAt` = contract end                                                                                     | `expiresAt`                   | No (it is not a code) |
| Failed card renewal                       | PRO while Stripe retries (`PAST_DUE`) | `status=PAST_DUE`; `UNPAID` pauses PRO (tier FREE)                                                                                              | past `stripeCurrentPeriodEnd` | No                    |

Sources: `lib/billing/prepaid.ts`, `lib/stripe/subscription-actions.ts`, `lib/reseller/redeem.ts`, `prisma/non-market-data/schema.prisma`.

### 2.3 How time is added today

| Channel                          | Who writes the end date                                                                                          | Rule                                                                                        | Stacks on remaining time?                 | Refused when                                                                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Reseller code** (in scope)     | `lib/reseller/redeem.ts` (monolith; one transaction, `User` row lock)                                            | `max(now, trial end, running pass end) + code days`; at most 365 days ahead                 | yes, onto a trial or a running code pass  | live card plan (`LIVE_CARD_SUBSCRIPTION`), prepaid dLocal/bank/Skrill (`OTHER_PREPAID_PLAN_ACTIVE`), partner plan, cap exceeded (`MAX_STACK_EXCEEDED`) |
| **Card: first purchase / trial** | `handleCheckoutCompleted` (money-service)                                                                        | `expiresAt = stripeCurrentPeriodEnd =` Stripe's period end; clears prepaid markers          | n/a                                       | any PRO user (`ALREADY_PRO`, both checkout routes)                                                                                                     |
| **Card: renewal / plan change**  | `handleSubscriptionUpdated`, `handleInvoiceSucceeded`                                                            | Stripe's new period end                                                                     | n/a (Stripe-managed)                      | —                                                                                                                                                      |
| **dLocal (prepaid)**             | `money-service/src/dlocal/dlocal-webhook.controller.ts` and its monolith twin `app/api/webhooks/dlocal/route.ts` | `max(now, current prepaid expiry) + days` (`stackedExpiry`)                                 | yes (dLocal, bank, Skrill, reseller pass) | — (dLocal declined to open a production account and is to be retired)                                                                                  |
| **Bank transfer (PromptPay)**    | `lib/transfer/review.ts` (admin approval)                                                                        | `max(now, trial end, current expiry) + months`, plus one bonus month if paid during a trial | yes                                       | live card plan                                                                                                                                         |
| **Skrill wallet**                | not built: `money-service` has no Skrill module (design only, gitignored folder)                                 | planned: same stacked-expiry contract                                                       | planned yes                               | —                                                                                                                                                      |

Time is topped up **inside** a channel and never across channels. Only the first row is in scope; the rest show why.

### 2.4 What a redemption does (`lib/reseller/redeem.ts`)

1. Under a row lock on the `User`, everything is re-read. Refusals that matter here: a live card subscription, a partner plan (`COMP_ACCOUNT_BLOCKED`), another prepaid plan that is still running, self-redemption, and a result more than 365 days ahead.
2. **A prepaid plan that has run out is "over".** The code says so in a comment: "a prepaid plan that has run out (the downgrade job has not reached it yet) is over". It does not block a redemption.
3. The new end date is `stackedExpiry(max(trial end, running code-pass end), days, now) = max(now, that base) + days`. A code redeemed after zero, or after the plan was withdrawn, therefore starts **from the moment of redemption**. The lapsed hours are not credited, and no days are lost.
4. It writes the plan (`billingProvider=RESELLER_CODE`, `status=ACTIVE`, `expiresAt`, `amountUsd=0`, tier PRO; an active no-card trial becomes `CONVERTED`), marks the code `REDEEMED` with `redeemedByUserId`, `redeemedAt` and `subscriptionId`, creates the in-app notice "PRO pass activated … active until <date>", an audit row, and the outbox event `RESELLER_CODE_REDEEMED` (payload: `expiresAt`, `durationDays`, `codeLast4`).
5. The redeem screen (`app/redeem/page.tsx`, `components/reseller/redeem-view.tsx`) then shows "PRO is active" with the days and the end date, and links to the dashboard, not to `/usage`.

### 2.5 How PRO ends

- **Prepaid plans, including code plans:** `downgradeExpiredSubscriptions` (`money-service/src/crons/subscription.service.ts`) selects `ACTIVE` prepaid rows (`prepaidRowsWhere()`: dLocal, bank transfer, Skrill, reseller code and partner plans, with no Stripe subscription) whose `expiresAt` is **before now**. For each row, in one transaction, it sets `User.tier = FREE` and `Subscription.status = CANCELED`, creates the notice "Subscription Expired", and writes an outbox `TIER_DOWNGRADED`.
- **When it runs (today):** at **01:00 UTC** (its own entry, `@Cron('0 1 * * *')`, 08:00 in GMT+7) **and at 04:00 UTC** as task 3 of 3 of `daily-maintenance` (`@Cron('0 4 * * *')`, 11:00 in GMT+7). Nothing else runs it. The schedule spec pins the 01:00 expression (`crons.scheduler.spec.ts`, "leaves every other job on its original vercel.json timing").
- So a code plan that ends just after 04:00 UTC keeps PRO until 01:00 UTC the next day: **about 21 hours** (F-1).
- **The job has no exemption for a bank-transfer slip that is still in review.** The separate no-card trial job does (decision D11). See F-8.
- **No-card trial:** `expireNoCardTrials`, hourly at :10 (not in scope).
- **Card plans:** Stripe and its webhooks manage the lifecycle (not in scope).
- The code already acknowledges the lag: `isWithinExpiringWindow` says a plan "whose date has passed but is not yet downgraded by the daily cron still counts: it is still PRO and can still be renewed".
- Hourly schedule slots already in use: :00 (Wise reconciliation), :10 (no-card trials), :20 (transfer orders), :40 (payment reminders).

### 2.6 Freshness chain

A database write is visible to the user's session after at most 30 s: the JWT callback refreshes `tier` from the database through a 30 s cache (`lib/auth/auth-options.ts`, jwt callback: "a demotion or a PRO expiry shows without a new sign-in"; the cache itself is in `lib/auth/user-active.ts`). The `/usage` gate uses that session tier. The countdown reads the database directly, so it is never staler than the page gate.

### 2.7 Findings

| #       | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Evidence                                                                                                                                                        |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **F-1** | PRO outlives the timer by up to about 21 h for prepaid plans: the withdrawal job runs only at 01:00 and 04:00 UTC and selects rows with `expiresAt < now` at the time it runs.                                                                                                                                                                                                                                                                                                      | `crons.scheduler.ts` (`@Cron('0 1 * * *')`, `@Cron('0 4 * * *')`, `handleDailyMaintenance` task 3), `subscription.service.ts` (`downgradeExpiredSubscriptions`) |
| **F-2** | Card checkout refuses any PRO user (`ALREADY_PRO`). A reseller code is refused while a card plan or another prepaid plan is live; bank transfer is refused while a card plan is live. There is no cross-channel top-up.                                                                                                                                                                                                                                                             | `stripe-checkout.controller.ts:74`, `app/api/checkout/route.ts:130`, `lib/reseller/redeem.ts`, `lib/transfer/review.ts`                                         |
| **F-3** | `Subscription.expiresAt` is overwritten in place, so the subscription records nothing about additions. But each redeemed code stays in `ResellerCode` (`redeemedByUserId` indexed, `redeemedAt`, `durationDays`, `status=REDEEMED`), and no path in `lib/reseller` moves a code out of `REDEEMED` (admin revoke accepts only unredeemed codes; contract expiry revokes only unpaid codes; refund and dispute handling revokes only `ACTIVE` codes and merely counts redeemed ones). | `prisma/non-market-data/schema.prisma` (`ResellerCode`), `lib/reseller/inventory-ops.ts`, `lib/reseller/contract-ops.ts`, `lib/reseller/stripe-wholesale.ts`    |
| **F-4** | `GET /api/subscription` calls Stripe twice per request (`getSubscription`, `getCustomerPaymentMethods`). It is built for a billing page opened now and then, not for polling.                                                                                                                                                                                                                                                                                                       | `app/api/subscription/route.ts`                                                                                                                                 |
| **F-5** | A redemption after zero is safe: the new end is `max(now, current end) + days`, and a lapsed prepaid plan does not block it. After the plan was withdrawn (`status=CANCELED`), `currentExpiryOf` returns null and the new period also starts at `now`.                                                                                                                                                                                                                              | `lib/reseller/redeem.ts`, `lib/dlocal/stacked-expiry.ts`                                                                                                        |
| **F-6** | Reseller confidentiality is a contractual rule: no price, wholesale figure, creator or plaintext code on any customer surface; only the last four characters of a code are kept for support. The code string itself embeds the reseller handle (`DAVIN-<HANDLE>-…`), and `sequenceLabel` is a reseller chat label.                                                                                                                                                                  | `lib/reseller/redeem.ts` header, `ResellerCode` model comments                                                                                                  |
| **F-7** | The screen where a code is redeemed shows the days and the new end date, then links to the dashboard. It does not link to `/usage`.                                                                                                                                                                                                                                                                                                                                                 | `components/reseller/redeem-view.tsx`                                                                                                                           |
| **F-8** | The plan-check job writes `tier = FREE` and `status = CANCELED` for every expired prepaid row with no check for a bank-transfer slip in review. The approval of a slip re-grants PRO (`tier: 'PRO'`, `status: 'ACTIVE'`), so a customer would see a short FREE spell and an "expired" notice before the approval, if the check ran hourly for all plans.                                                                                                                            | `subscription.service.ts`, `lib/transfer/review.ts` (lines around 202–253), the trial job's D11 rule                                                            |

### 2.8 What already exists and is reused

- `lib/billing/prepaid.ts` (`prepaidProviderOf`, `prepaidRowsWhere`) and `lib/dlocal/stacked-expiry.ts` (`currentExpiryOf`, `stackedExpiry`, byte-mirrored in `money-service`): the resolver reads the end date through the **same** function redemption uses to find what to stack on, so the meter counts down to exactly the base the next code adds to.
- `lib/billing/plan-cadence.ts` (`addCalendarMonths`): the calendar-month arithmetic that produced the end dates also produces the breakdown.
- `lib/stripe/subscription-actions.ts`: `EXPIRING_WINDOW_HOURS = 72`, imported rather than copied.
- A precedent for a test that fails when code in two packages drifts apart: `__tests__/lib/dlocal/stacked-expiry.test.ts` reads `money-service/src/dlocal/stacked-expiry.ts` and compares bytes. The plan-check mirror in §4.5 follows it.
- Client countdown precedents: `components/currency-index-pro/hooks/use-session-countdown.ts` (compute after mount to avoid a hydration mismatch) and `components/ads/preview-countdown.tsx` (`role="timer"`, `aria-live="off"`, `tabular-nums`, polite announcements in a separate region).
- `lib/ads/preview-format.ts` (`fillTemplate`, `formatCount` over `Intl.NumberFormat`), `lib/i18n/format-datetime.ts` (user time zone), `lib/rate-limit.ts` (`checkRateLimit`).
- Existing keys: `billing.ends_on` ("PRO ends on:"), `billing.status.expiring`, `usage.upgrade_to_pro_plan`, `redeem.title` ("Activate your PRO pass", used for the action link) and the `redeem.success_*` keys.

---

## 3. Approaches considered

| Approach                                                  | What it is                                                                                                | For                                                                                                                 | Against                                                                                                                                                                             | Verdict                                         |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **A. Snapshot + client ticking + light re-sync endpoint** | Server sends absolute timestamps and its clock; the browser ticks locally; a read-only endpoint re-syncs. | No per-second load; accurate; no new infrastructure; testable; matches existing countdown precedents; no migration. | "Immediately" on an already-open tab means up to 30 s (instant on returning to the tab).                                                                                            | **Chosen for Phase 1**                          |
| B. Extend `GET /api/subscription`                         | Add `endsAt` fields to the billing page's endpoint and poll it.                                           | No new route.                                                                                                       | It calls Stripe twice per request (F-4): cost, Stripe rate limits, latency. Its states describe billing _actions_, not time. Changing it touches the billing pages and their tests. | Rejected                                        |
| C. Push first (WebSocket)                                 | Emit a "time changed" event to the user's room on the existing Socket.IO gateway.                         | Sub-second propagation.                                                                                             | The gateway carries only alert and notification events today; it adds a long-lived connection to a page that has none; polling stays needed as a safety net.                        | Deferred (Phase 3)                              |
| D. Ledger first (record every addition)                   | Append-only table written whenever the end date moves; the page reads history from it.                    | A true history for every channel.                                                                                   | Touches every money flow (sign-off), needs a migration, grants and hand-mirrors. **Not needed for codes:** the redemption rows already hold the history (F-3).                      | Withdrawn for codes; history from rows, Phase 2 |

**Recommendation: A now. For history, read the existing redemption rows in Phase 2 (§6) instead of building a ledger. C only if open-tab latency matters in practice.** A's contract (§4.3) is the one C would also feed, so neither forces a rewrite.

---

## 4. Architecture (Phase 1)

### 4.1 Principles

- **P1 — Absolute instants, never counters.** The countdown is `endsAt − now`, recomputed every tick. Nothing stores or decrements "remaining". Throttled background tabs, sleeping laptops and slow timers cannot drift it.
- **P2 — Count down to the end of the code time, and say what the server will do after it.** `endsAt` is `Subscription.expiresAt`. PRO access itself ends at the next plan check after it, and the meter shows both (AD-1, AD-16).
- **P3 — The server decides policy; the client ticks.** The server classifies the plan, picks `endsAt`, the "expires soon" threshold and the expected switch-off time. The client only compares timestamps.
- **P4 — The API returns codes, not words.** Route handlers must not reach the dictionaries (`.claude/rules/i18n-compliance.md`: 7.8 MB chunks). The page resolves all strings once and the client chooses among them.
- **P5 — Read-only.** No writes anywhere. The database stays the only truth; the redemption path and the plan-check job stay the only writers.
- **P6 — Display-only.** Nothing in the product may gate access on the countdown. A wrong clock cannot grant or remove PRO. (AD-14)

### 4.2 Components and data flow

```
                ┌──────────────────────────── Postgres ─────────────────────────────┐
                │  User(tier)        Subscription(status, billingProvider, expiresAt…)│
                │  ← written ONLY by existing code paths (redeem, plan-check job)     │
                └───────────────▲──────────────────────────────▲─────────────────────┘
                                │ 2 indexed point reads         │
          ┌─────────────────────┴────────────┐   ┌─────────────┴──────────────────┐
          │ app/usage/page.tsx  (server)      │   │ GET /api/usage/pro-countdown    │
          │  Promise.all(alerts, tokens,      │   │  session → throttle → read →    │
          │   readProCountdownSnapshot)       │   │  resolve → no-store JSON        │
          └─────────────────────┬────────────┘   └─────────────▲──────────────────┘
                                │ initialSnapshot (JSON)        │ re-sync
          ┌─────────────────────▼────────────────────────────────┴─────────────────┐
          │ <ProPlanCountdown> (client, mounted only when state is ACTIVE)           │
          │   useProCountdown: clock skew · 1 s tick · phase · breakdown ·           │
          │   visibility · re-sync + backoff · "time added" detection                │
          │   renders: segments · status lines · access note · chip · action link    │
          └──────────────────────────────────────────────────────────────────────────┘
   lib/billing/pro-countdown/{types,resolve,plan-check}.ts   ← server side, pure, no I/O
   lib/billing/pro-countdown/{breakdown,phase}.ts            ← shared with the client, pure
```

### 4.3 The contract

```ts
export type ProCountdownState =
  | 'NONE' //   nothing to show: the user is not on a Reseller-code plan
  | 'ACTIVE'; // a Reseller-code plan is running, or has run out and awaits the plan check

export interface ProCountdownSnapshot {
  version: 1;
  /** ISO-8601 UTC, read once when the snapshot is built: the clock-skew anchor. */
  serverNow: string;
  state: ProCountdownState;
  /** ISO-8601 UTC: Subscription.expiresAt, the end of the code time. Null when NONE. */
  endsAt: string | null;
  /** When the "expires soon" treatment starts: endsAt − 72 h. Null when NONE. */
  expiringAt: string | null;
  /** The next plan check after endsAt: when PRO is expected to be withdrawn. Null when NONE. */
  accessEndsAt: string | null;
}
```

There is no `channel` field: there is one channel. A later channel (a separate decision) would add it with a version bump.

**Deliberately absent:** price, `amountUsd`, `prepaidReference`, any code (not even the last four), creator, wholesale figure, Stripe ids, card details, plan type. A test pins the key set (§11).

### 4.4 The resolver (`resolveProCountdown`, pure)

Inputs come from two explicit-`select` reads (the repo's convention, enforced by guard tests in several areas: a whole-row `User` or `Subscription` read breaks when a column is added and the code deploys before its migration): `user {tier}` and `subscription {status, billingProvider, dLocalPaymentId, stripeSubscriptionId, expiresAt}`.

Evaluation order, first match wins:

| #   | Condition                                                                                        | Result                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | no user row, or `user.tier !== 'PRO'`                                                            | `NONE`                                                                                                                      |
| 2   | no subscription row, or `prepaidProviderOf(row) !== 'RESELLER_CODE'`                             | `NONE`: not a Reseller-code plan (card, dLocal, bank transfer, Skrill, partner complimentary, or a trial with no code)      |
| 3   | `currentExpiryOf(row)` is null (`status` is not `ACTIVE`, or `expiresAt` is empty or unreadable) | `NONE` + anomaly log. The meter never invents a date.                                                                       |
| 4   | otherwise                                                                                        | `ACTIVE`, `endsAt = currentExpiryOf(row)`, `expiringAt = endsAt − 72 h`, `accessEndsAt = nextPlanCheckAfter(endsAt)` (§4.5) |

- `prepaidProviderOf` and `currentExpiryOf` are the repo's own rules (§2.8). A row that carries a Stripe subscription id is never a code plan, and the end date is read through the function redemption stacks on.
- The 72 h window is `EXPIRING_WINDOW_HOURS`, imported, not copied.
- A no-card trial user who redeems a code gets one `RESELLER_CODE` row ending at `max(trial end, …) + days`, and the trial becomes `CONVERTED`: the meter counts down the whole combined time. A trial user with no code has no row and gets no meter.
- **Odd rows.** A `RESELLER_CODE` row that is not `ACTIVE` while the user is PRO (the plan-check job writes both together, so this should not happen) or has no readable `expiresAt` (redemption always writes it) gets no meter and is logged as an anomaly (§10).
- The resolver and the plan-check helper are used only on the server, so the client bundle carries neither.

### 4.5 Phases, what the user sees, and the access note

_State_ is the server's classification; _phase_ is where "now" sits relative to the timestamps. `derivePhase(snapshot, nowMs)` needs no network, so the screen changes at the exact second.

| Phase         | When                       | Digits            | Lines shown                                                                                      | Look    | Action                             | Announced (polite, once) |
| ------------- | -------------------------- | ----------------- | ------------------------------------------------------------------------------------------------ | ------- | ---------------------------------- | ------------------------ |
| **RUNNING**   | now before `expiringAt`    | live              | `PRO ends on: {date}` and the permanent note (`note`)                                            | neutral | —                                  | —                        |
| **EXPIRING**  | `expiringAt` to `endsAt`   | live              | chip "Expires soon", `PRO ends on: {date}`, and `access_until` with the expected switch-off time | amber   | Activate your PRO pass → `/redeem` | on entering the phase    |
| **ENDED**     | `endsAt` to `accessEndsAt` | all zeros, dimmed | `ended` ("Your PRO time has run out.") and `access_until`                                        | amber   | Activate your PRO pass             | on entering the phase    |
| **SWITCHING** | at or after `accessEndsAt` | all zeros, dimmed | `switching` ("Your account is switching to the FREE plan.")                                      | amber   | Activate your PRO pass             | on entering the phase    |

When a re-sync answers `NONE` (the plan check has run, or the plan changed), the page re-renders into its normal state through a guarded `router.refresh()` (at most once per 30 s): a FREE user then sees the existing upgrade notice.

**Why the note exists (F-1, D-2).** The plan check withdraws PRO at its next run after `endsAt`, not at `endsAt`. Without a note, a user who sees 0:00:00 and still has PRO cannot tell which to believe. The meter therefore says three things, in plain words: the countdown is the end of the code time; PRO features stay on until the next automatic plan check; and here is when that is expected.

**When the plan check runs.** `accessEndsAt = nextPlanCheckAfter(endsAt)`: the first scheduled run strictly after `endsAt`. The schedule is a constant in `lib/billing/pro-countdown/plan-check.ts` that lists the cron expressions of **every scheduler entry that runs the withdrawal job for code plans**:

| Time                | Entries that run the job (UTC)                                                                                             | Constant                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Today               | `0 1 * * *` (its own entry) and `0 4 * * *` (`daily-maintenance`, task 3)                                                  | `['0 1 * * *', '0 4 * * *']`               |
| After WU-0 (hourly) | a new entry every hour at :50 that covers Reseller-code plans only (`50 * * * *`), plus the unchanged 01:00 and 04:00 runs | `['50 * * * *', '0 1 * * *', '0 4 * * *']` |

`nextPlanCheckAfter` supports exactly two expression shapes, `M * * * *` (hourly) and `M H * * *` (daily), and throws on anything else, so an unexpected scheduler change fails loudly in tests instead of silently showing a wrong time.

**The constant cannot drift silently.** A guard test, in the style of the `stacked-expiry.ts` byte-mirror test, reads `money-service/src/crons/crons.scheduler.ts`, extracts the `@Cron('…')` expression above each method that runs the job (`scheduledDowngradeExpiredSubscriptions`, `scheduledDailyMaintenance`, and the new hourly entry `scheduledDowngradeExpiredResellerCodePlans`), and fails if the set differs from the constant. This also assumes the Railway service interprets the expressions in UTC (the scheduler's header says its UTC expressions are copied verbatim; **verify at build** that no time-zone override exists).

Worked examples (UTC; Bangkok is UTC+7 with no daylight saving):

| `endsAt`            | Today                                                   | After WU-0 (hourly :50, plus the 01:00 and 04:00 runs) |
| ------------------- | ------------------------------------------------------- | ------------------------------------------------------ |
| 2027-04-08 18:00:00 | 2027-04-09 01:00 (08:00 in Bangkok), 7 h later          | 2027-04-08 18:50                                       |
| 2027-04-09 03:30:00 | 2027-04-09 04:00                                        | 2027-04-09 03:50                                       |
| 2027-04-09 03:55:00 | 2027-04-09 04:00                                        | 2027-04-09 04:00 (the maintenance run beats :50)       |
| 2027-04-09 04:00:01 | 2027-04-10 01:00, about **21 h** later (the worst case) | 2027-04-09 04:50                                       |

Under the decided schedule the 01:00 run also beats the :50 run for an `endsAt` between 00:50 and 01:00 (for example 00:55 gives 01:00).

**The expected time is "about".** The job can run late or not at all (service down). The `SWITCHING` phase covers that: once `accessEndsAt` has passed the page stops promising a time and says the account is switching. A re-sync that finds `NONE` ends the state within 30 s of the job actually running.

**What the user can do.** Redeem a code at any time. Before the check runs, PRO continues without a break and the new time starts at the moment of redemption (F-5). After the check, PRO resumes at once.

### 4.6 The breakdown (`breakdown(nowMs, endMs)`, pure)

Output `{months, days, hours, minutes, seconds}`. **Months are the largest unit** (the mock has no years). A plan is capped at 365 days ahead (`MAX_STACK_DAYS`), so months never exceed 12. (AD-7)

```
if endMs <= nowMs → all zeros
months = (end.year − now.year) × 12 + (end.month − now.month)        // UTC fields
if addCalendarMonths(now, months) > end → months −= 1
rest   = endMs − addCalendarMonths(now, months)
days = ⌊rest / 1 day⌋, hours, minutes, seconds from the remainder     // floors
```

- Calendar months use the **existing** `addCalendarMonths` (clamps to month end), so "1 month" means the same thing as in the code that computed the end dates.
- Everything is in UTC: the plan ends at an instant, so a time zone or a DST change never moves the count. The user's time zone is used only to print dates and times.
- The same function powers the "added" amount, but in days only (§4.8).

Worked examples (UTC):

| Now                 | End                 | Result                                  |
| ------------------- | ------------------- | --------------------------------------- |
| 2026-12-21 05:44:18 | 2027-04-08 18:00:00 | 3 months · 18 days · 12 h · 15 m · 42 s |
| 2027-01-31 12:00:00 | 2027-03-01 00:00:00 | 1 month · 0 days · 12 h · 0 m · 0 s     |
| 2027-02-01 00:00:01 | 2027-03-01 00:00:00 | 0 months · 27 days · 23 h · 59 m · 59 s |
| 2028-02-29 00:00:00 | 2029-02-28 00:00:00 | 12 months · 0 days · 0 h · 0 m · 0 s    |
| 2026-12-21 05:44:18 | 2026-12-21 05:44:18 | 0 · 0 · 0 · 0 · 0 (phase `ENDED`)       |

`Temporal` and `Intl.DurationFormat` were considered and **not used** (AD-8): Temporal is not in Safari and not in the Node 24 floor this repo tests on (a 15 KB polyfill would be needed), and `addCalendarMonths` already defines this product's month. If Temporal becomes Baseline, `breakdown.ts` is the single seam to swap.

### 4.7 Client engine (`useProCountdown`)

| Concern             | Rule                                                                                                                                                                                                                                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hydration**       | The first client render computes from `snapshot.serverNow`, not `Date.now()`, so it equals the server HTML. The tick starts in `useEffect`.                                                                                                                                                                                                                   |
| **Clock skew**      | `skew = serverNow − clientNow`. For the page's own snapshot the gap includes network and render latency, so a **30 s dead-band** applies (smaller gaps are treated as 0; a larger one is a wrong device clock and is corrected at once). For a re-sync, `serverNow + RTT/2 − clientNow` with a **2 s dead-band**. The corrected clock is `Date.now() + skew`. |
| **Tick**            | A chained `setTimeout` aligned to the next whole second of the corrected clock (`delay = 1000 − (clock % 1000)`), so the seconds change on the boundary and a coalesced timer never shows a skipped or doubled second. Each tick recomputes `breakdown` and `derivePhase` from absolute times.                                                                |
| **Visibility**      | Hidden tab: stop ticking. Visible again (`visibilitychange`), `focus` or `online`: tick at once and re-sync (if the last re-sync was over 5 s ago).                                                                                                                                                                                                           |
| **Re-sync cadence** | Visible: every **30 s** (±10 % jitter), in every phase, so a code redeemed in another tab and the withdrawal of PRO are both noticed within 30 s. Minimum gap between calls: 5 s.                                                                                                                                                                             |
| **Failure**         | 401 → `router.refresh()` (the session ended; the layout redirects). 429 → obey `Retry-After`. 5xx or network → exponential backoff 30 → 60 → 120 → 300 s, keep ticking from the last good snapshot; after 10 minutes without success show the muted "Could not refresh" line.                                                                                 |
| **New snapshot**    | Replace the snapshot, recompute skew, run "time added" detection (§4.8). A `NONE` answer triggers `router.refresh()` (guarded to once per 30 s so a stale session cannot loop).                                                                                                                                                                               |
| **Many tabs**       | Each tab polls on its own. At 30 s and two point reads this is negligible (§9); leader election is not worth its complexity in Phase 1. (AD-15)                                                                                                                                                                                                               |

### 4.8 "Time added" confirmation

The client already holds the previous `endsAt`. When a re-sync returns a later one:

| Δ = newEndsAt − oldEndsAt | Treatment                                                                                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Δ ≥ 1 h**               | The digits re-anchor and a green chip shows for 12 s: "**{amount} added from a Reseller code**" (`role="status"`, announced once).                               |
| 0 < Δ < 1 h               | Silent re-anchor (jitter).                                                                                                                                       |
| Δ < 0                     | Silent re-anchor plus a polite note "Your PRO end date was updated." (a support correction, for example after a refund). No celebratory UI, no scary one either. |

`{amount}` is **whole days, rounded down** (hours if under a day): a 30-day code reads "30 days". Calendar months would mislead for day-based codes (a 30-day code on 31 January is "1 month 2 days"). (AD-10) When a code is redeemed after zero but before the plan check, the observed movement also contains the lapsed hours (F-5); rounding down to whole days still shows the code's days as long as the plan check is not more than a day late. Reduced motion: the chip appears and disappears without animation.

**Where it can and cannot fire (F-7).** It fires when `/usage` is open in one tab or device while the code is redeemed in another (and on returning to the tab). It does not fire when the user redeems and then opens `/usage` in the same tab: a fresh page load has no "before". In that flow the proof is the redeem screen ("PRO is active", days, end date), the in-app notice, the e-mail, and from Phase 2 the permanent history. A one-line "last top-up" in Phase 1 was considered and declined (OD-7).

This needs no ledger and no backend change: it _is_ the observed movement of the displayed date, which is exactly what the user is asking to trust.

### 4.9 API: `GET /api/usage/pro-countdown`

| Aspect         | Decision                                                                                                                                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth           | NextAuth session (as `GET /api/subscription`). No query or path parameters: the user is always the session user, so there is no id to tamper with.                                                                                  |
| Success        | `200` with `ProCountdownSnapshot`, `Cache-Control: no-store`, `export const dynamic = 'force-dynamic'` (as the redeem route).                                                                                                       |
| Errors         | `401 {code:'UNAUTHORIZED'}`, `429 {code:'RATE_LIMITED'}` + `Retry-After`, `503 {code:'DISABLED'}` (kill switch), `500 {code:'SNAPSHOT_FAILED'}`. Bodies never carry internals.                                                      |
| Throttle       | `checkRateLimit`, 30 requests/min/user. **Fails open** when Redis is down: this endpoint is display-only, unlike redemption, which fails closed because it guards money.                                                            |
| Reads          | `User` (by id, `tier` only) and `Subscription` (unique `userId`), in parallel, explicit `select`. **No Stripe call** (AD-4): the redemption path and the plan-check job are the writers, so the meter shows what the database says. |
| Not importable | The handler must not import `lib/i18n/get-dictionary.ts` or any dictionary (guard test `route-handlers-and-dictionaries.test.ts`).                                                                                                  |
| CSRF           | GET, so `proxy.ts`'s CSRF check does not apply. The route sets no cookies.                                                                                                                                                          |

### 4.10 Page integration

In `app/usage/page.tsx` (PRO branch only): add `readProCountdownSnapshot(userId).catch(() => null)` to the existing `Promise.all`, and render `<ProPlanCountdown initialSnapshot={…} labels={…} />` under the token card **only when `state === 'ACTIVE'`**. For every other PRO user (card, bank transfer, partner, trial) nothing is rendered, no client component is mounted and nothing is polled (AD-18). A failed read renders nothing (the page must never fail because of the countdown, like the alert count today). `PRO_COUNTDOWN_ENABLED=false` hides the block and the route (AD-13). The session tier can lag the database by up to 30 s, so a PRO page may receive `NONE` for a user who was just withdrawn: the initial render shows no meter, and the normal page follows on the next load.

The client uses `useLocale()` for `t`, `language` and `formatDateTime` (`.claude/rules/i18n-compliance.md`; `AppHeader` on the same page already needs the provider). Tests wrap it in `LocaleProvider` with seeded `localStorage`, as the rules require.

### 4.11 UI and accessibility

All times in the sketches are UTC; the page prints the user's time zone (a user in Bangkok would see 01:00 and 01:50 on 9 April).

```
RUNNING (desktop, ≥ md)
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ ⏱  Remaining Time on PRO Plan      3 months : 18 days : 12 hours : 15 minutes : 42 seconds │
│    PRO ends on: 8 Apr 2027, 18:00            ( +30 days added from a Reseller code )        │
│    ⓘ When the countdown reaches zero, your PRO features stay on until our next automatic   │
│      plan check. After that, your account returns to the FREE plan.                         │
└─────────────────────────────────────────────────────────────────────────────────────────┘

ENDED (the counter is at zero, PRO is still on)
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ ⏱  Remaining Time on PRO Plan         0 months : 0 days : 0 hours : 0 minutes : 0 seconds │
│    Your PRO time has run out.                                                               │
│    PRO features stay available until about 8 Apr 2027, 18:50, when the next automatic      │
│    plan check runs.                                           [ Activate your PRO pass ]    │
└─────────────────────────────────────────────────────────────────────────────────────────┘
Mobile (< md): title, then the five segments as a wrapping grid (number over unit), then the lines.
```

- **Segments.** Each is a number (`tabular-nums`, large) over a small unit label. The label comes from `Intl.NumberFormat(language, {style:'unit', unit, unitDisplay:'long'}).formatToParts(n)`, so the word and its plural are right in all 20 dictionary languages with **no dictionary keys** (AD-8). Segments never disappear (stable layout, as in the mock); leading zero segments are dimmed. **Seconds are the fifth segment** (AD-7, OD-3).
- **Separators** are decorative (`aria-hidden`), laid out with `flex` and `gap`, so right-to-left (`ar`, `ur`) mirrors with no special code. Numerals follow the app's digit policy (`formatCount` precedent), not a hard-coded `latn`.
- **Screen readers.** The digits container is `role="timer"` with `aria-live="off"` (no per-second chatter) and an `aria-label` such as "Remaining time on PRO plan: 3 months, 18 days, 12 hours and 15 minutes", built with `Intl.NumberFormat` units and `Intl.ListFormat`, refreshed once a minute. The end date is `<time dateTime={endsAt}>`, and so is the expected switch-off time. Announcements (added, expiring, ended, switching) go through one polite `role="status"` region.
- **Motion and theme.** No animation on the digits. The chip fades only under `motion-safe`. Light and dark use the existing card tokens (amber for expiring, ended and switching).
- **Contrast.** Use existing tokens; the check in §11 covers each phase in both themes.

### 4.12 i18n

`/usage` is a PRO user page, so it is **compulsory**: every new key needs all 20 dictionaries in `lib/i18n/dictionaries/` (the 20 languages of `lib/i18n/languages.ts`, `ms-MY` included; the rules file's "19" predates it), with a real translation in the 18 non-English ones, or `compulsory-translation-coverage.test.ts` fails. Placeholders use `fillTemplate`.

New keys, 9 (English text shown; unit words need none). "FREE plan" follows the product's current wording (the in-app expiry notice says "FREE tier"): **verify at build** and match whatever the billing page says.

| Key (`usage.pro_time.…`) | English text                                                                                                                                       | Shown when                              |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `title`                  | Remaining Time on PRO Plan                                                                                                                         | always                                  |
| `note`                   | When the countdown reaches zero, your PRO features stay on until our next automatic plan check. After that, your account returns to the FREE plan. | phase `RUNNING`                         |
| `access_until`           | PRO features stay available until about {time}, when the next automatic plan check runs.                                                           | phases `EXPIRING` and `ENDED`           |
| `ended`                  | Your PRO time has run out.                                                                                                                         | phase `ENDED`                           |
| `switching`              | Your account is switching to the FREE plan.                                                                                                        | phase `SWITCHING`                       |
| `added`                  | {amount} added from a Reseller code                                                                                                                | chip                                    |
| `date_changed`           | Your PRO end date was updated.                                                                                                                     | the end date moved backwards            |
| `stale`                  | Could not refresh. Showing the last known time.                                                                                                    | 10 minutes without a successful re-sync |
| `aria_label`             | Remaining time on PRO plan: {duration}                                                                                                             | the timer's accessible name             |

Reused: `billing.ends_on`, `billing.status.expiring` and `redeem.title` ("Activate your PRO pass", the action link). Phase 2 adds about 5 keys (§6).

---

## 5. Walkthroughs and the "immediately" budget

```mermaid
sequenceDiagram
    autonumber
    participant R as Browser (/redeem, or a phone)
    participant U as Browser (/usage open)
    participant DB as Postgres
    participant A as GET /api/usage/pro-countdown
    R->>DB: redeem: write expiresAt (existing code, unchanged)
    Note over U: ticking locally from endsAt, no traffic
    U->>A: re-sync (every 30 s, or on focus)
    A->>DB: 2 indexed point reads
    A-->>U: snapshot {state, endsAt, expiringAt, accessEndsAt, serverNow}
    U->>U: endsAt moved forward by Δ ≥ 1 h → re-anchor + "+Δ added from a Reseller code"
```

| Situation                                                        | The database changes                                          | What the user sees on `/usage`                                                                                          | Notes                                                                        |
| ---------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| A code is redeemed while the plan runs (stacking)                | inside the redeem request                                     | An open tab: within 30 s, instantly on returning to the tab, with the chip. A fresh load: the new total, no chip (F-7). | The redeem screen shows days and end date.                                   |
| A FREE user redeems a code                                       | inside the request: tier PRO, a code plan starts              | The page was the FREE notice; the next load shows the meter. The session tier follows within 30 s (§2.6).               | —                                                                            |
| A code is redeemed after zero, before the plan check             | inside the request: `max(now, end) + days`                    | An open tab: within 30 s, chip with the code's days. PRO never dropped.                                                 | The lapsed hours are not credited (F-5).                                     |
| A code is redeemed after the plan check                          | inside the request: tier PRO again                            | The user saw the FREE notice; the next load shows the meter.                                                            | There was a short FREE spell.                                                |
| A code is redeemed during a no-card trial                        | trial becomes `CONVERTED`; end = trial end + days             | The meter appears on the next load and counts down the trial remainder plus the code time.                              | —                                                                            |
| A redemption is refused (live card, other prepaid, partner, cap) | nothing                                                       | nothing                                                                                                                 | The meter cannot explain a refusal; the redeem screen does (F-2).            |
| The plan check runs                                              | `tier = FREE`, `status = CANCELED`, notice, `TIER_DOWNGRADED` | An open tab: within 30 s a `NONE` answer, then the page re-renders into the FREE notice.                                | Until it runs the user is in phase `ENDED` or `SWITCHING` and still has PRO. |
| Support corrects the date                                        | direct edit                                                   | Within 30 s; a decrease shows `date_changed` and no chip.                                                               | No ledger, so the page says only what moved.                                 |

---

## 6. Phase 2 — Top-up history (D-3)

**Goal.** A permanent "Top-up history" under the meter: one row per Reseller code the user redeemed, with when, how many days and which code (last four characters). It includes top-ups made while the page was closed and **everything redeemed before Phase 2 ships**, because the rows already exist.

**Why no ledger is needed.** At redemption the code row is updated with `status = REDEEMED`, `redeemedByUserId`, `redeemedAt` (the same `now` that set the new end date) and `subscriptionId`; `durationDays` is on the row; `redeemedByUserId` is indexed. No path in `lib/reseller` moves a code out of `REDEEMED` (F-3), so the list is stable. The earlier L2 (explicit append) and L3 (database trigger) ledger options are **withdrawn** for codes; they would be needed only for a history that spans card, dLocal and bank transfer (not in scope).

```
Top-up history
┌──────────────────────────────────────────────────────────┐
│ 21 Dec 2026, 14:03       +30 days       Code ending 7K3Q   │
│ 21 Nov 2026, 09:41       +30 days       Code ending 9XPD   │
└──────────────────────────────────────────────────────────┘
```

**Read.** Server-rendered in `app/usage/page.tsx` (no polling), in the same `Promise.all`:

```ts
prisma.resellerCode.findMany({
  where: { redeemedByUserId: userId, status: 'REDEEMED' },
  orderBy: { redeemedAt: 'desc' },
  take: 50,
  select: { redeemedAt: true, durationDays: true, code: true },
});
// On the server, immediately reduce to { redeemedAt, dayCount, codeLast4 }.
```

- The full code never leaves the server: it embeds the reseller handle (F-6). `resellerId`, `batchId`, `contractId`, `sequenceLabel`, prices and the row `id` are not selected. A key-allowlist test pins the shape (§11).
- When the Phase 1 chip fires, the client calls the same guarded `router.refresh()` so the new row appears without a reload.
- The history is shown only to users on a code plan (the meter's audience). Showing it to users whose code plan has ended is a later, separate choice.

**Not included.** The PRO end date after each top-up. It is not stored per redemption, and reconstructing it is approximate whenever support has edited a date. If Davin wants it exact, it needs one nullable column written inside `redeemInTransaction`: a migration and a change in the redeem money flow, so its own ⚠ order.

**Confidentiality.** Days and the last four characters of the user's own code already appear in the redemption outbox payload and support records; **verify against Agreement clause 8.2** that showing them back to the owner is within it.

**Work units** (after Phase 1 ships; no migration):

| Unit | Content                                                                                                                                                       | Verified by                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| P2-1 | `lib/billing/pro-countdown/top-ups.ts` (`server-only`): the read above and the reduction to `{redeemedAt, dayCount, codeLast4}`                               | unit tests with a seeded user, allowlist test |
| P2-2 | `components/usage/top-up-history.tsx` and about 5 keys (`history_title`, `history_amount`, `history_code`, `history_empty`, `history_note`) × 20 dictionaries | RTL, `compulsory-translation-coverage`        |
| P2-3 | Page wiring, `router.refresh()` on the chip, page test extension                                                                                              | `npm run test:ci`, `npm run build`            |

## 7. Phase 3 sketch — push

**Status (2026-12-21):** designed in `pro-plan-countdown-meter-phase-3-push-design.md` (D-4, §14.4); the sketch below is kept for history.

Reuse the Socket.IO gateway in `operation-service` (`user:{id}` rooms, JWT-authenticated). Add one event, `pro_time_changed`, carrying **no data**: it only tells the client to re-sync now, so policy stays in one place. Both in-scope writers already write an outbox row in their transaction (`RESELLER_CODE_REDEEMED` at redemption, `TIER_DOWNGRADED` at withdrawal), so the outbox consumer is a complete publisher and no money code changes. Polling stays as the safety net. Worth building only if a 30 s lag on open tabs proves to matter (OD-6: wait).

---

## 8. Security, privacy and confidentiality

- **Own data only.** The user id comes from the session; there is no parameter to tamper with.
- **Reseller clause 8.2.** The snapshot has no price, wholesale figure, creator or code. A key-allowlist test fails the build if a field is added. Phase 2 selects only days, time and the last four characters.
- **No secrets, no Stripe ids, no card data** in the response, the logs or the client.
- **Throttled** and `no-store`; error bodies carry codes only.
- **Display-only invariant (AD-14).** Entitlements stay on the server-side tier gates. Changing the device clock changes only the digits.
- **No third-party scripts, no tracking.** `/usage` carries no token in its URL, so no `PIXEL_FREE_ROOTS` change is needed.
- **Tracked-file hygiene.** This repository is public: this document contains no hosts, addresses or credentials (non-negotiable 9).

## 9. Performance and capacity

- **Per page view:** +2 indexed point reads in the existing `Promise.all`, so no added latency. Users who are not on a code plan pay only these two reads, once, and never poll.
- **Per open meter:** 2 reads per 30 s (jittered), none while hidden. 1,000 simultaneous tabs would be about 33 requests/s, about 66 trivial reads/s. The `/usage` page is not a dashboard people leave open, and the code-plan base is small.
- **Client:** one component re-renders once a second; the bundle adds only the hook and component code (no library, no polyfill).
- **No Stripe traffic** (AD-4). Phase 2 adds one indexed read per page view.

## 10. Observability

- Server: one structured warning per anomaly (a `RESELLER_CODE` row that is not `ACTIVE` while the user is PRO; a code plan with no readable `expiresAt`), with the anomaly code only, never an email or a code. These are data-quality signals for support.
- The plan-check job already logs how many users it withdrew each run; WU-0 keeps that log, which is also the evidence that the hourly run works.
- Client: none beyond the existing error handling; no analytics events (consent rules unchanged).
- Optional: Vercel custom metrics (`snapshot` by state, `error`) if Observability Plus is enabled. Not required.

## 11. Test plan

| Layer                          | What                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unit: `breakdown`**          | Table-driven: month-end clamps (31 Jan → 1 Mar), leap day, year boundary, `end ≤ now`, exactly 1 and 12 months, seconds roll-over. Run under `TZ=Asia/Bangkok` and `TZ=America/New_York` to prove UTC independence.                                                                                                                                                                      |
| **Unit: `resolve`**            | The §4.4 table, one case per row, plus every provider × status combination: **only `RESELLER_CODE` with `status=ACTIVE` and a readable `expiresAt` is `ACTIVE`**; Stripe, dLocal, bank transfer, Skrill, `RESELLER_COMP`, a trial with no row, FREE, and a row with a Stripe id are all `NONE`; boundary at `endsAt − 72 h`; **allowlist test** that the snapshot keys are exactly §4.3. |
| **Unit: `nextPlanCheckAfter`** | Table-driven with the §4.5 examples under both constants; day, month and year roll-over; strictly-after at an exact tick; both supported shapes; an unsupported expression throws.                                                                                                                                                                                                       |
| **Guard: plan-check mirror**   | Reads `money-service/src/crons/crons.scheduler.ts`, extracts the `@Cron` expressions above the methods that run the withdrawal job, and fails if they differ from `PLAN_CHECK_SCHEDULE`.                                                                                                                                                                                                 |
| **Unit: `derivePhase`**        | Boundaries at `expiringAt`, `endsAt` and `accessEndsAt`.                                                                                                                                                                                                                                                                                                                                 |
| **Hook (fake timers)**         | Second-aligned ticks; skew dead-bands (page anchor 30 s, re-sync 2 s) with a device clock set ±10 minutes; hidden/visible/online; cadence and backoff; **delta thresholds (59 min / 1 h / negative)**; first render equals SSR output (no hydration mismatch); a `NONE` answer triggers one guarded refresh.                                                                             |
| **Component (RTL)**            | Every row of §4.5 (the note in `RUNNING`; the expected time in `EXPIRING` and `ENDED`; `SWITCHING`); `ar` (RTL) and `th`; units via `Intl`; `role="timer"`, `aria-live="off"`, `aria-label`; reduced motion; a manual contrast and accessibility check in light and dark (the repo has no axe library today).                                                                            |
| **Route**                      | 401, 429 + `Retry-After`, 200 shape, `no-store`, 503 kill switch, 500 without internals, **no dictionary import** (existing guard test).                                                                                                                                                                                                                                                 |
| **Page**                       | Extend `__tests__/app/usage-page.test.tsx`: a code-plan PRO user renders the block from a snapshot; a card, bank-transfer, partner or trial PRO user renders **no** block and mounts no client component; FREE is unchanged; a failing read still renders the two cards.                                                                                                                 |
| **i18n**                       | `compulsory-translation-coverage.test.ts` passes; no hard-coded English in the component.                                                                                                                                                                                                                                                                                                |
| **E2E (Playwright)**           | A seeded PRO user on a `RESELLER_CODE` plan with a known `expiresAt`: digits tick; set `expiresAt` forward in the dev database, return focus to the tab → chip "N days added"; set it to the past → the "run out" state, then `NONE` after the plan check. Staging only, never production data.                                                                                          |
| **Manual**                     | Fixtures: a running code plan, one inside 72 h, one at zero, one past `accessEndsAt`, a trial plus a code, and a card, bank-transfer, partner and FREE user (no meter). Safari, Chrome, Firefox; `ar`; reduced motion; VoiceOver or NVDA smoke test; OS clock +10 minutes.                                                                                                               |
| **WU-0 (money-service)**       | Its own spec: the new `@Cron` expression, the hourly job is idempotent when run twice in a row, and the hourly entry touches only `RESELLER_CODE` rows.                                                                                                                                                                                                                                  |
| **Phase 2**                    | The select returns only the allowlisted fields; the full code and the reseller handle never reach the response; ordering and the 50-row cap.                                                                                                                                                                                                                                             |

Gates from `CLAUDE.md` §4: `npx tsc --noEmit`, `npm run lint`, `npm run test:ci`, `npm run build`; the NestJS service has its own commands (verification checklist). Format check with `prettier --check --end-of-line auto` on the changed files only.

## 12. Rollout and rollback

- **Deploy order matters once.** WU-0 (Railway, `money-service`) goes first, then the monolith (Vercel). A monolith that is live before the new schedule would show an expected switch-off time that is earlier than the real one. If WU-1 lands first, its constant carries today's two entries and WU-0 changes the scheduler, its spec and the constant together.
- Phase 1 itself has **no migration**. Verify on a Vercel preview against the dev database (`<STAGING_DB>`).
- **Kill switch:** `PRO_COUNTDOWN_ENABLED` (server env). Unset or `true` = on; `false` = the block is not rendered and the route answers 503. Follows the repo's env-flag pattern (`RESELLER_PROGRAM_ENABLED`, `PRICING_V2_ENABLED`); no new flag provider.
- **Rollback:** the kill switch, or revert the PR. There is no data to unwind. WU-0 is rolled back by restoring the previous schedule line (and the constant), which brings back the longer wait that the note describes.
- **Build-time reading:** the repo is on Next.js 16.5.1 with React 19. Read the relevant guide in `node_modules/next/dist/docs/` before writing the route and the client component (`CLAUDE.md`).

## 13. Work breakdown

| Unit        | Content                                                | Files (new unless noted)                                                                                                                                                                                                                                          | Verified by                                |
| ----------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| **WU-0 ⚠** | Hourly plan check for Reseller-code plans (OD-1, OD-8) | `money-service/src/crons/crons.scheduler.ts` (a new hourly entry; the 01:00 and 04:00 entries are not edited) and `crons.scheduler.spec.ts` (the new expression and the entry-point lists); the `resellerCodeOnly` option of the job in `subscription.service.ts` | money-service tests; own PR; deploys first |
| **WU-1**    | Pure core                                              | `lib/billing/pro-countdown/{types,breakdown,phase,resolve,plan-check}.ts`; `__tests__/lib/billing/pro-countdown/*` including the mirror guard                                                                                                                     | unit tests, `tsc`                          |
| **WU-2**    | Server read and route                                  | `lib/billing/pro-countdown/read.ts` (`server-only`); `app/api/usage/pro-countdown/route.ts`; route tests                                                                                                                                                          | route tests, explicit-`select` check       |
| **WU-3**    | Client engine and component                            | `components/usage/{use-pro-countdown.ts,pro-plan-countdown.tsx,pro-countdown-format.ts}`; hook and component tests                                                                                                                                                | RTL + fake timers                          |
| **WU-4**    | Page, i18n, kill switch                                | edit `app/usage/page.tsx`; the 20 dictionaries (9 keys); update `__tests__/app/usage-page.test.tsx`                                                                                                                                                               | `npm run test:ci`, `npm run build`         |
| **WU-5**    | E2E and state notes                                    | `e2e/` spec; `.claude/state/current-state.md` entry per `session-lifecycle.md`                                                                                                                                                                                    | Playwright run, operating-docs check       |

**Suggested split:** Session A = WU-0 alone (its own PR; the only change outside the web app). Session B = WU-1 + WU-2 (no UI, nothing user-visible). Session C = WU-3 + WU-4 + WU-5. WU-1 and WU-2 start once WU-0 is merged; the schedule constant in WU-1 mirrors what WU-0 ships (`['50 * * * *', '0 1 * * *', '0 4 * * *']`), and its guard test fails until both agree. Phase 2 (P2-1 to P2-3, §6) is a later session.

**Left to the builder:** exact tints and spacing, the 18 translations, the constants in §4.7, e2e fixtures, and the items under "Verify at build" below.

**Verify at build** (I could not prove these from the code alone):

1. The Railway service reads the `@Cron` expressions in UTC. The mirror and the note rely on it.
2. WU-0: two overlapping runs of the job could both read the same expired row, and the per-row write is an unconditional `update`, so a duplicate notice and outbox event are possible. A far-apart minute makes this negligible; a conditional write removes it.
3. WU-0: when the `TIER_DOWNGRADED` notice (and any e-mail that event drives) is sent. After WU-0 it goes out within the hour at any time of day instead of at 08:00 or 11:00 in GMT+7.
4. (Resolved: `ms-MY` is a supported language with its own dictionary and the coverage test counts it, so there are 20 dictionaries and 18 translations.)
5. Whether keys or wording already exist for "FREE plan" and "Manage billing" (the action link reuses `redeem.title`, which exists).
6. Whether admin tools edit `expiresAt` directly (how often `date_changed` would appear).
7. Phase 2: Agreement clause 8.2 and showing the last four characters back to the owner.

---

## 14. Decisions

### 14.1 Decided by Davin (2026-12-21)

On 2026-12-21 Davin gave the three decisions D-1 to D-3 and accepted my recommendation for every open decision of the first draft (OD-1 to OD-6), including the three marked ⚠ (OD-1, OD-2, OD-4). Two answers were then narrowed by his own D-1 and D-3 (OD-4, OD-5); the rows say how, and he can reverse either. He then approved this revised document, taking my recommendation for the two points it raised: **OD-7 = no** and **OD-8 = option Y** (§14.3).

| ID          | Decision                                                                        | Effect on the design                                                                                                                                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **D-1**     | The countdown meter is for the Reseller-code top-up plan only.                  | The resolver returns `ACTIVE` only for a `RESELLER_CODE` row (§4.4). No `channel`, card, renewal, past-due, trial, partner or open-ended states. Other PRO users get no block and no polling (AD-18).                                                                                          |
| **D-2**     | Users must be told that PRO outlives the counter (the 24-hour-style gap).       | The access note, the expected switch-off time, and the `ENDED` and `SWITCHING` phases (§4.5); keys in §4.12.                                                                                                                                                                                   |
| **D-3**     | The history of top-ups (each code redeemed) is Phase 2.                         | §6. Built from existing redemption rows; no ledger table.                                                                                                                                                                                                                                      |
| **OD-1 ⚠** | PRO outlives the timer (F-1): **(a) run the plan check hourly.**                | WU-0. The wait after zero drops from about 21 h to about an hour. It changes when users lose access, and the in-app notice and any e-mail from `TIER_DOWNGRADED` arrive within the hour instead of at 08:00 or 11:00 in GMT+7. Its scope is Reseller-code plans only (**OD-8 ⚠**, option Y).  |
| **OD-2 ⚠** | Cross-channel top-ups (F-2): keep as is for Phase 1.                            | No change to checkout or redemption rules. It is now a stated product rule: the meter covers the one plan type where codes top up (D-1).                                                                                                                                                       |
| **OD-3**    | Seconds as a fifth segment.                                                     | Included (AD-7).                                                                                                                                                                                                                                                                               |
| **OD-4 ⚠** | Phase 2: go, later, as its own order; I had recommended an L3 database trigger. | Go, as the top-up history (D-3). **The L3 trigger part is superseded:** with codes only, the existing rows are the record (F-3), so no table, trigger, grant or backfill is needed and Phase 2 is no longer a money-flow change. Say so if you still want a general ledger for other channels. |
| **OD-5**    | Partner and no-end-date accounts show the meter (I had recommended "yes").      | **Narrowed by D-1:** a partner complimentary plan is not a Reseller code (it is blocked from redeeming), and open-ended accounts are not code plans, so neither gets a meter. Say so if you want partner accounts to keep one.                                                                 |
| **OD-6**    | Phase 3 push: wait.                                                             | §7 stayed a sketch until D-4 (§14.4) superseded this.                                                                                                                                                                                                                                          |

### 14.2 Decisions I took (my calls; reverse any by saying so)

| ID        | Decision                                                                                                                                                                           | Why                                                                                                                                     |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **AD-1**  | The countdown measures the **end of the code time** (`expiresAt`); the note and `accessEndsAt` say when PRO is actually withdrawn.                                                 | The meter must agree with what the server enforces, or say why not (anti-goal 1).                                                       |
| **AD-2**  | Phase 1 is read-only: no migration, no change to money, webhook or auth code. The one exception is WU-0, its own approved change.                                                  | Money and auth changes escalate; this feature does not need them.                                                                       |
| **AD-3**  | A new light endpoint, not `GET /api/subscription`.                                                                                                                                 | F-4.                                                                                                                                    |
| **AD-4**  | DB-only read, no live Stripe call.                                                                                                                                                 | Code plans have no Stripe object; cost and rate limits for no benefit.                                                                  |
| **AD-5**  | The contract carries absolute instants plus `serverNow`; the server decides state and thresholds; the API returns codes, not words.                                                | P1, P3, P4.                                                                                                                             |
| **AD-6**  | Clock: skew from `serverNow` with dead-bands; second-aligned ticks; paused when hidden.                                                                                            | Correct on wrong device clocks; no drift; no background work.                                                                           |
| **AD-7**  | Months are the largest unit, via `addCalendarMonths` in UTC; stable five segments with leading zeros dimmed; **seconds shown**.                                                    | Matches the mock and the 365-day cap; makes "real time" visible. Seconds extend the mock (OD-3, accepted).                              |
| **AD-8**  | Unit words from `Intl.NumberFormat` units and `Intl.ListFormat`; no unit keys; no Temporal; no `Intl.DurationFormat`.                                                              | 20 dictionary languages with correct plurals at no translation cost; widely available APIs; Temporal not in Safari or the test runtime. |
| **AD-9**  | Re-sync: 30 s visible in every phase, instant on focus, backoff on failure.                                                                                                        | "Immediately" within seconds at negligible load; also notices the withdrawal of PRO.                                                    |
| **AD-10** | "Added" = a client-observed forward move of at least 1 h, shown in whole days rounded down; decreases are silent.                                                                  | Truthful without a ledger; avoids calendar-month confusion.                                                                             |
| **AD-11** | Snapshot read inside the page's `Promise.all`, fail-soft, hydrated from `serverNow`.                                                                                               | No loading flicker; the page never fails because of the meter.                                                                          |
| **AD-12** | The client component uses `useLocale()`.                                                                                                                                           | The repo's rule for client components.                                                                                                  |
| **AD-13** | Kill switch `PRO_COUNTDOWN_ENABLED`, default on.                                                                                                                                   | Cheap safety for a user-facing change; matches existing env flags.                                                                      |
| **AD-14** | The countdown is display-only; nothing gates on it.                                                                                                                                | A user's clock must never affect access.                                                                                                |
| **AD-15** | No cross-tab coordination in Phase 1.                                                                                                                                              | Load is negligible.                                                                                                                     |
| **AD-16** | `accessEndsAt` is computed on the server from a schedule constant that mirrors the scheduler, guarded by a test; wording is "about"; an extra `SWITCHING` phase covers a late job. | A per-user time is far clearer than "up to 24 hours", stays true when WU-0 changes the cadence, and cannot drift silently.              |
| **AD-17** | The end date is read through `prepaidProviderOf` and `currentExpiryOf`, the rules redemption and the withdrawal job already use.                                                   | The meter can never disagree with the base the next code stacks on.                                                                     |
| **AD-18** | Users who are not on a code plan get no component, no client code path and no polling.                                                                                             | D-1; zero added load or risk for everyone else.                                                                                         |
| **AD-19** | Phase 2 history is read from `ResellerCode`, server-rendered, with only time, days and the last four characters.                                                                   | F-3, F-6: a complete history with no migration and no confidential field.                                                               |

### 14.3 Decided when v2 was approved (2026-12-21)

| ID          | Question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Decision (Davin approved my recommendation)                                                                                                                                                                                                                                                                                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **OD-7**    | Phase 1 proves a top-up only when `/usage` is already open (F-7). Do you want a one-line "Last top-up: +30 days on 21 Dec 2026, 14:03" under the meter in Phase 1? It is the first row of the Phase 2 list: one more indexed read and 2 keys.                                                                                                                                                                                                                                                                                                                            | **No.** Keep the history in Phase 2 as you phased it; the redeem screen, notice and e-mail already show days and date. Take it only if Phase 2 will be weeks away, since nothing is thrown away when the full list arrives.                                                                                                                                                                             |
| **OD-8 ⚠** | What does the hourly check (OD-1) cover? **X:** every prepaid plan (the one-line schedule change you approved). **Y:** Reseller-code plans only, as a new hourly entry that runs the same job with a provider filter; the 01:00 and 04:00 runs stay as they are. **Z:** every prepaid plan plus the slip-in-review exemption that the no-card trial job already has. The reason to ask: under X a bank-transfer customer whose slip is still in review when the plan ends loses PRO within the hour and gets an "expired" notice, until the approval re-grants it (F-8). | **Y.** It gives the meter's plans the hourly check, changes nothing for bank-transfer customers, and is additive (no existing schedule line is edited). X is acceptable if you prefer the smallest change and accept the bank-transfer effect. Z is the most code. The note, the meter and the mirror constant work the same under X, Y and Z. Decide before WU-0 is ordered; nothing else waits on it. |

### 14.4 Decided after Phase 1 was built (2026-12-21)

| ID      | Decision (Davin)                                                                                                                                                 | Effect                                                                                                                                   |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **D-4** | Build Phase 2 (top-up history) and Phase 3 (push) now, before Phase 1 is opened to users.                                                                        | Supersedes OD-6 ("Phase 3: wait") and the §13 note that Phase 2 is a later session. Plans 4 and 5; the Phase 3 design is its own file.   |
| **D-5** | The e2e run and the translation review wait: Phase 1 is not opened to users meanwhile.                                                                           | The e2e spec stays opt-in and unrun; the 18 translations stay drafts no native reader has seen. Both are due before the meter is opened. |
| **D-6** | Phase 1 is committed on branch `feat/pro-countdown-meter` (four commits: money-service, core and route, UI and translations, documents). Not pushed, not merged. | Plan 1 (money-service) still has to be merged and deployed first when the meter is opened (§12).                                         |

## 15. Risks

| Risk                                                              | Impact                                     | Mitigation                                                                                                                            |
| ----------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| The plan check is late or down, so "until about T" passes         | The note becomes untrue                    | Wording is "about"; phase `SWITCHING` after `accessEndsAt`; a re-sync notices the withdrawal within 30 s of the job running.          |
| The schedule constant drifts from the scheduler                   | A wrong time in the note                   | Guard test reading the scheduler source; deploy order WU-0 first; the helper throws on unexpected expressions.                        |
| The hourly check withdraws PRO up to about 20 h sooner than today | Users lose PRO earlier                     | Approved (OD-1). The note and the meter make the end visible; the notice arrives within the hour.                                     |
| Bank-transfer customers with a slip in review lose PRO sooner     | A short FREE spell and an "expired" notice | Avoided by OD-8 option Y: the hourly entry covers Reseller-code plans only.                                                           |
| Overlapping runs of the withdrawal job                            | A duplicate notice or outbox event         | A minute far from 04:00; a conditional per-row write (verify at build).                                                               |
| Wrong device clock                                                | Digits off by minutes or hours             | Skew from `serverNow` (30 s / 2 s dead-bands); corrected on the first render if the gap is large.                                     |
| An open tab shows the old time for up to 30 s after a redemption  | A short mismatch after a redemption        | Honest by construction (shows the database); the re-sync and the focus re-sync pick it up; the redeem screen already states the date. |
| Hydration mismatch                                                | React warning; flicker                     | First render from `serverNow`; dedicated test.                                                                                        |
| Reseller-confidential field added later                           | Contract breach                            | Key-allowlist tests on the snapshot and on the Phase 2 select.                                                                        |
| Translation cost and quality (9 keys × 18 languages)              | Delay; awkward wording                     | Unit words come from `Intl`; reuse existing keys.                                                                                     |
| Users on other plans ask where their countdown is                 | Support questions                          | D-1 is explicit; the billing page already shows their end or renewal date (verify wording at build).                                  |

---

## Appendix A — Example snapshots

A running code plan, after WU-0 (hourly :50):

```json
{
  "version": 1,
  "serverNow": "2026-12-21T05:44:18.000Z",
  "state": "ACTIVE",
  "endsAt": "2027-04-08T18:00:00.000Z",
  "expiringAt": "2027-04-05T18:00:00.000Z",
  "accessEndsAt": "2027-04-08T18:50:00.000Z"
}
```

The same plan under today's schedule (01:00 and 04:00 UTC):

```json
{
  "version": 1,
  "serverNow": "2026-12-21T05:44:18.000Z",
  "state": "ACTIVE",
  "endsAt": "2027-04-08T18:00:00.000Z",
  "expiringAt": "2027-04-05T18:00:00.000Z",
  "accessEndsAt": "2027-04-09T01:00:00.000Z"
}
```

A PRO user who is not on a code plan (card, bank transfer, partner, trial), or a user who was just withdrawn:

```json
{
  "version": 1,
  "serverNow": "2026-12-21T05:44:18.000Z",
  "state": "NONE",
  "endsAt": null,
  "expiringAt": null,
  "accessEndsAt": null
}
```

## Appendix B — References

| Topic                 | Where                                                                                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The page              | `app/usage/page.tsx`, `app/usage/layout.tsx`, `components/dashboard/stats-card.tsx`, `__tests__/app/usage-page.test.tsx`                                          |
| Redemption            | `lib/reseller/redeem.ts`, `app/api/reseller/redeem/route.ts`, `app/redeem/page.tsx`, `components/reseller/redeem-view.tsx`                                        |
| Code lifecycle        | `lib/reseller/inventory-ops.ts` (revoke rules), `lib/reseller/contract-ops.ts`, `lib/reseller/stripe-wholesale.ts` (refund and dispute)                           |
| Data model            | `prisma/non-market-data/schema.prisma` (`Subscription`, `ResellerCode`, `TrialGrant`, `OutboxEvent`)                                                              |
| Provider rules        | `lib/billing/prepaid.ts`, `lib/billing/plan-cadence.ts`, `lib/stripe/subscription-actions.ts`, `lib/dlocal/stacked-expiry.ts` (byte-mirrored in `money-service`)  |
| Plan check (cron)     | `money-service/src/crons/subscription.service.ts` (`downgradeExpiredSubscriptions`), `crons.scheduler.ts`, `crons.scheduler.spec.ts` (schedule metadata)          |
| Mirror-test precedent | `__tests__/lib/dlocal/stacked-expiry.test.ts`                                                                                                                     |
| Session freshness     | `lib/auth/auth-options.ts` (jwt callback), `lib/auth/user-active.ts`                                                                                              |
| Billing API           | `app/api/subscription/route.ts`, `app/api/checkout/route.ts`, `money-service/src/stripe/stripe-checkout.controller.ts`, `lib/transfer/review.ts`                  |
| Realtime (Phase 3)    | `operation-service/src/realtime/realtime.gateway.ts`, `operation-service/src/outbox/outbox-consumer.service.ts`                                                   |
| Countdown precedents  | `components/currency-index-pro/hooks/use-session-countdown.ts`, `components/ads/preview-countdown.tsx`, `lib/ads/preview-format.ts`                               |
| Conventions           | `.claude/rules/i18n-compliance.md`, `.claude/rules/non-negotiables.md`, `.claude/architecture/database-traps.md`, `.claude/architecture/microservices-cutover.md` |
| Reseller design       | `davintrade-reseller-program/reseller-architecture-design.md` (AD-09, D2 stacking rules; clause 8.2)                                                              |
| Web platform          | Modern Web Guidance: `calculate-event-differentials` (Temporal and `Intl.DurationFormat` support; why they are not used here, AD-8)                               |

## Appendix C — Glossary

- **Top-up plan:** a PRO plan whose time comes from Reseller codes (`billingProvider = RESELLER_CODE`). The only plan type the meter covers (D-1).
- **Top-up:** one redeemed code. It adds its days starting at `max(now, current end)`.
- **Plan check:** the scheduled job that withdraws PRO from prepaid plans whose `expiresAt` has passed (`downgradeExpiredSubscriptions`).
- **`endsAt` / `accessEndsAt`:** the end of the code time / the next plan check after it, when PRO is expected to be withdrawn.
- **State / phase:** the server's classification of the plan (`NONE`, `ACTIVE`) / where "now" sits against its timestamps (`RUNNING`, `EXPIRING`, `ENDED`, `SWITCHING`).
- **Stacking:** a new code starting where the running period ends, so remaining days are kept.
- **Dead-band:** a difference small enough to be treated as network noise rather than a wrong clock.
