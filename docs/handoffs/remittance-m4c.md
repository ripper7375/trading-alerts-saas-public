# Handoff: Remittance Agent Milestone 4c (agent dashboard, activation, admin console, retention)

- **Date:** 2027-01-02. **Role:** Executor (Claude Code). **Branch:** `claude/remittance-m4c`
  (base `afd8905df`), worktree `.claude/worktrees/remittance-m4c`.
- **Design:** rev 5.3, §3.3 steps 7-9, §8.2, §11.1 (M4c), §11.3, §13.1 M4c.
- **Status:** in PR review, **not merged**.
- **Not in scope, not built:** 3-hour SLA cron, force-deduct, appeals, ban hand-off (M5).

## Merge notes

- **Needs Davin's explicit sign-off:** merging deploys the web app and money-service, and it moves
  money and grants PRO.
- No migration, no grant, no new environment variable. The new cron route needs `CRON_SECRET`, which
  the other cron routes already use.
- Visible as soon as it is merged, with the program still off: `/remittance/agent` (says "not an
  agent" to everyone who is not one), `/admin/remittance`, and one new daily Vercel cron
  (`/api/cron/remittance-proof-retention`, 04:29 UTC) that does nothing until
  `remittance_proof_retention_days` is set.
- `operation-service` needs no deploy for this change.
- **Bundle budget raised in this change:** `browserJsGzipMB` 4.1 → 4.25 in `bundle-budget.json`
  (approved as D-1, up to 4.5). PR reason: "Remittance M4c adds the agent dashboard, the admin
  remittance console and 95 strings in 20 locales; browser JavaScript measures 4.15 MB gzip
  (about 0.03 MB dictionaries, 0.04 MB pages)."
- Follow `.claude/protocols/merge-preflight.md`, then "ทำ catch-up".

## What changed

| Area                     | Files                                                                                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Decisions and activation | `money-service/src/remittance/remittance-review.service.ts`, `remittance-activation.ts`; `lockSubscription` in `remittance-tx.ts` (outside the shared block)             |
| Agent routes             | `remittance-agent.controller.ts` (confirm, pending-clearing, reject, amount-mismatch, rail-accounts, funding), `RemittanceMfaGuard`, `remittance-agent-desk.service.ts`  |
| Admin routes             | `remittance-admin-orders.service.ts`; `orders`, `orders/:ref`, `orders/:ref/resolve` on the admin controller                                                             |
| Risk                     | `remittance-proof.service.ts`: editor software and "paid before the order" are `HIGH`                                                                                    |
| Reminder                 | `money-service/src/crons/payment-reminder.service.ts`: no remittance renewal reminder while the program is off or unreadable (other reminders unchanged)                 |
| Guard tests              | `__tests__/lib/reseller/confidentiality-guard.test.ts` allows `amountUsdt` in `components/remittance/agent/wallet.tsx` (the USDT an agent asks to withdraw, not a price) |
| Web routes               | `app/api/remittance/agent/orders/[reference]/{[action],proof-url}`, `agent/funding`, `GET agent/rail-accounts`, `app/api/admin/remittance/orders/**`, the cron route     |
| Web libraries            | `lib/remittance/{proof-view,proof-retention,reference,treasury-file}.ts`                                                                                                 |
| Agent dashboard          | `app/remittance/{layout,agent/page}.tsx`, `components/remittance/agent/*`, 95 `ra.*` keys in 20 dictionaries                                                             |
| Admin console            | `app/admin/remittance/**` (English), nav item in `app/admin/layout.tsx`                                                                                                  |
| Registrations            | `ADMIN_API_ROUTES`, `OBJECT_ROUTES`, `vercel.json`                                                                                                                       |

## Choices made here that the design did not settle (all 8 approved by Davin, 2027-01-02)

1. **Admin confirm and reject are one route**, `POST .../orders/:ref/resolve` with `action`. Confirm is
   allowed on any open order whose float is still held (that is how a `HIGH`-risk proof gets
   decided); reject only on `DISPUTED` / `URGENT_DISPUTE`.
2. **A card or partner plan found at confirm** turns the order into `DISPUTED` (design §3.3 step 8.3);
   an administrator's confirm is refused instead, with `REMITTANCE_OTHER_PLAN_ACTIVE`.
3. **2FA session is required for `confirm` only** (`mfa` in the token and 2FA still on). The other
   three agent answers need the agent guard alone, as the order described.
4. **Disputes are recorded** in `RemittanceDisputeAppeal` (`PAYMENT_DISPUTE` / `AMOUNT_MISMATCH`);
   admin reject closes them `APPROVED`, admin confirm `DENIED`. No administrator e-mail is sent.
5. **Amount mismatch equal to the quote is refused** (`REMITTANCE_AMOUNT_MATCHES`).
6. **Admin "needs a decision"** also lists orders past their confirmation or clearing time, because
   nothing moves them until M5.
7. **Retention** counts from `confirmedAt`, or from `updatedAt` for `REJECTED` / `APPEAL_REVOKED`, and
   keeps files with an open dispute or an open appeal window. 200 files a run.
8. **Agent desk additions** needed by the controls: `GET agent/rail-accounts` and
   `GET agent/funding` (treasury destination, minimum, history). No account number or wallet
   address of an agent leaves in full.

## Not built / follow-ups

- **A late proof can only be rejected** until M5's force-deduct exists: a customer who really paid
  after the order expired cannot be activated from the console.
- `PRO_TIME_SIGNAL_EVENT_TYPES` (`operation-service`) still lacks `REMITTANCE_ORDER_CONFIRMED` and
  `REMITTANCE_ACCESS_REVOKED` (recommended in the M2b PR-2 handoff). An open PRO countdown meter
  shows the old end date until it re-reads.
- `completedVolumeUsd30d` only grows; nothing rolls the 30-day window yet.
- The 20-locale strings are drafts that no native reader has seen.
- The admin step-up dialog is shared with the reseller pages and says "to confirm this payout" under
  the code field, also when rejecting a payment. Left as it is.

## Verification

Local, 2027-01-02, on a scratch PostgreSQL 18 and Redis.

- **Suites on the final code** (`TZ=UTC`): web 32,926 passed, `money-service` 2,083 passed, no
  failures (the Postgres specs skip there and are run separately, below).
- **Type checks:** `tsc --noEmit` clean in both. Changed files pass ESLint (web) and Prettier.

- **Postgres specs as `money_svc`** (orders and money): 42/42. They cover the double-confirm race, a
  confirm alongside a `RESELLER_CODE` redeem (both periods kept, no deadlock; the test fails when the
  user lock is removed), a dead `stripeSubscriptionId` cleared, `HIGH` risk blocking confirm and the
  deficit reversal on reject. `proof-retention.pg.spec.ts`: 1/1.
- **Builds:** `next build` and the money-service `npm run build` pass.
- **Bundle:** browser JavaScript 4.15 MB of 4.25; the other three limits unchanged and met.
- **Browser walkthrough** (production build, signed in with locally minted sessions):
  - Agent (Thai UI): warning banner, three tickets, the edited proof shown `HIGH` with no confirm
    button, the four tabs, confirm, "not received".
  - Database after the confirm: order `CONFIRMED` / `SETTLED`, `Payment` $20 / 1,130 PHP, PRO for 30
    days, `REMITTANCE_ORDER_CONFIRMED` in the outbox, reserved float 51 → 34 USDT.
  - Admin: "needs a decision" list, reject with step-up (float released, dispute `APPROVED`), confirm
    of the `HIGH` order with step-up; the other four pages load their data.
  - Retention cron: 401 without the secret; with it `DONE`, nothing old enough to delete.
- **Not exercised in the browser:** opening a proof file (the R2 credentials were placeholders; the
  link is checked to last 60 s, and a test covers the PDF attachment), and submitting the other
  forms (hours, accounts, top-up, withdrawal, admin edits, treasury import). Their request fields
  were compared with the money-service schemas.

## Working in this worktree (Windows)

As in the M4a and M4b handoffs. The Postgres specs need a scratch PostgreSQL 18 with `money_svc`.
`proof-retention.pg.spec.ts` runs like `remittance-migration.pg.spec.ts`.
