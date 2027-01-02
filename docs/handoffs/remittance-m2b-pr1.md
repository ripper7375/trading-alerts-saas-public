# Remittance Agent M2b PR-1: outbox events and e-mail texts (operation-service)

**Date:** 2027-01-02 · **Branch:** `claude/remittance-m2b-pr1` (worktree
`.claude/worktrees/remittance-m2b1`, on `main` at `32410cd87`) · **Committed, in PR review, not merged.**

## What changed

- `operation-service/src/outbox/outbox-consumer.service.ts`: the 8 events are in
  `KNOWN_EVENT_TYPES` and are handled.
- `operation-service/src/outbox/remittance-notices.ts` (new): payload validators, stale and
  barred-account rules.
- `operation-service/src/email/remittance-email.util.ts` (new): the sender.
- `lib/email/i18n/templates.ts` (8 builders) and `messages/*.ts` (40 keys in 19 files; `en-GB`
  inherits `en-US`), copied byte for byte to `operation-service/src/email/i18n/`.
- Tests: `operation-service/src/outbox/outbox-consumer.remittance.spec.ts`,
  `__tests__/lib/email/i18n/remittance.test.ts`.

No migration, no grant, no new environment variable. `money-service` is untouched.
`operation-service/` is the only caller of the new builders; the monolith gets the same
`lib/email/i18n/` files but calls none of them.

## Payload contract for money-service (PR-2 to M5)

`aggregateId` is the **recipient's** `User.id`. `REMITTANCE_ADMIN_URGENT` is one event per
administrator. `reference` must match `^RMT-[A-Z]{2}-\d{8}-[A-Z0-9]{4,16}$`, so the M4a
generator has to produce that shape. Dates are ISO strings.

| Event                           | Recipient | Payload                                                      | Not sent when           |
| ------------------------------- | --------- | ------------------------------------------------------------ | ----------------------- |
| `REMITTANCE_ORDER_CONFIRMED`    | buyer     | `reference`, `priceUsd`, `durationDays`, `expiresAt`         | -                       |
| `REMITTANCE_RENEWAL_REMINDER`   | buyer     | `priceUsd`, `durationDays`, `expiresAt`                      | date passed, barred     |
| `REMITTANCE_PROVISIONAL_NOTICE` | buyer     | `reference`, `provisionalUntil`                              | date passed             |
| `REMITTANCE_ACCESS_REVOKED`     | buyer     | `reference`                                                  | -                       |
| `REMITTANCE_AGENT_NEW_PROOF`    | agent     | `reference`, `slaDeadlineAt`                                 | deadline passed         |
| `REMITTANCE_AGENT_SLA_WARNING`  | agent     | `reference`, `slaDeadlineAt`, `level`: `REMINDER` or `FINAL` | deadline passed, barred |
| `REMITTANCE_AGENT_AUTO_PAUSED`  | agent     | `reference` (optional)                                       | -                       |
| `REMITTANCE_ADMIN_URGENT`       | admin     | `reference`                                                  | -                       |

- `priceUsd` is the **retail** price of the pass. Any other field is ignored, so
  `remittance_fee_pct` and the settlement debit cannot be printed.
- A payload that fails these rules is answered `skipped`, so the publisher marks it delivered and
  it is not retried.
- Emit `REMITTANCE_ACCESS_REVOKED` only when the days were really removed. The text says they
  were, so do not emit it for `rollbackOutcome = 'MANUAL_REVIEW'`.
- M5 to decide: on `ADMIN_FORCE_DEDUCT`, whether the buyer gets both the confirmation and the
  provisional notice.

## Deviations (all approved by Davin, 2027-01-02)

Deferred with that approval to a follow-up or PR-2: the `TIER_DOWNGRADED` wording (below) and
`PRO_TIME_SIGNAL_EVENT_TYPES`.

1. Placeholders are `{price}` and `{days}`, not `{{price}}` and `{{days}}`. The e-mail catalog
   fills single braces (`catalog.ts`, policy §2.D); double braces would print `{$20.00}`. `S-7`
   is about UI dictionary strings.
2. No SLA length ("3 hours", "60 minutes left") is written into a text, because SystemConfig owns
   it. The agent e-mails print the deadline in the agent's time zone.
3. `level` on the SLA warning and the optional `reference` on the pause are choices made here. The
   design names no payload.
4. The two reminders are skipped for a barred account (user-ban design §9.3).
5. E-mail only. The design's sequence diagram (§3.2) also shows in-app notices ("Localized
   confirmation email & in-app notice", agent "Notification"). They were not in this PR's scope
   and are not built.
6. The PRO countdown signal (`PRO_TIME_SIGNAL_EVENT_TYPES`) was not extended to the confirmation
   or the revocation. Check in PR-2 whether the meter should cover `REMITTANCE_AGENT` plans.

## `TIER_DOWNGRADED` wording for a 30-day pass: needs a change (not made)

The consumer sends the cancellation e-mail for every `TIER_DOWNGRADED`: subject "Your PRO
subscription has been cancelled", body "...has been cancelled", "Changed your mind? You can
upgrade again anytime...", button "View Pricing". A pass that simply ran out was not cancelled.

Once PR-2 adds `REMITTANCE_AGENT` to the prepaid providers, the expiry cron
(`money-service/src/crons/subscription.service.ts`) will emit it with
`{ tier, subscriptionId, reason: 'EXPIRED' }` for these passes. The same is already true today for
other prepaid plans, so the wording is wrong for them too.

**Proposed follow-up:** add `provider` to the `EXPIRED` payload in money-service, and give
operation-service a "your pass has ended" e-mail for prepaid providers, linking `/pay/local` for
`REMITTANCE_AGENT`.

## Not live yet

The links `/pay/local`, `/remittance/agent` and `/admin/remittance` are built in M4b and M4c.
Nothing emits these events before then. The translations are drafts that no native reader has seen.

## Deploy order

**Merge PR-1 first. Confirm operation-service is Active and `/health` answers 200 before merging
M2b PR-2.** An older consumer answers an unknown event type with `skipped` (HTTP 2xx), so
money-service would mark the event delivered and the e-mail would be lost for good.

Before merging, follow `.claude/protocols/merge-preflight.md`.

## Verification

Run on the final, formatted files (tests with `TZ=UTC`):

| Check                                                                         | Result                  |
| ----------------------------------------------------------------------------- | ----------------------- |
| Root `jest __tests__/lib/email` (with `mirror.test.ts`) and the figures guard | 15 suites, 1,754 passed |
| `operation-service` `jest src/outbox src/email`                               | 15 suites, 420 passed   |
| Root `tsc --noEmit`, `operation-service` `tsc --noEmit`                       | clean                   |
| `operation-service` `npm run build` (`nest build`)                            | passed                  |
| `eslint` on `lib/email/i18n` and its tests; `prettier --check` on all files   | clean                   |

Not run: the full root `test:ci`, the Next.js build, and a real e-mail send. No e-mail of these has
been looked at in a mail client.

A fresh worktree needs `pnpm install`, `npm run prisma:generate` and
`pnpm --filter @trading-alerts/types run build` before the root type check is meaningful, and
`npm ci` in `operation-service`.
