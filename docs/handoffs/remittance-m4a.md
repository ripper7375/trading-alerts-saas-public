# Handoff: Remittance Agent Milestone 4a (queue, orders, expiry and reconciliation)

- **Date:** 2027-01-02. **Role:** Executor (Claude Code). **Branch:** `claude/remittance-m4a`
  (base `8c25976eb`), worktree `.claude/worktrees/remittance-m4a`.
- **Design:** rev 5.3, §3.3 step 4, §4, §10.3-10.4, §11.3-11.4, §13.1 M4a.
- **Status:** built and verified locally; in PR review against `main`, **not merged**.
- **Approved by Davin 2027-01-02:** all 14 choices below as built, and deferring the eligible-agent
  admin alert.
- **Not in scope, not built:** `/pay/local`, proof upload, agent confirm UI.

## Merge notes

- **Needs Davin's explicit sign-off:** merging deploys the web app and money-service, and it touches money.
- No migration, no grant, no new environment variable.
- What runs as soon as it is merged, with the program still off:
  - money-service, if `CRON_ENABLED=true`: the expiry job every minute (no orders yet) and the daily
    reconciliation at 03:20 UTC. **It pauses an agent whose wallet differs from the ledger.**
  - Both Stripe card-checkout handlers and account-deletion confirmation now look for an unpaid
    remittance order (none exist).
  - `GET /api/remittance/countries` answers `programEnabled: false`.
- Follow `.claude/protocols/merge-preflight.md`, then "ทำ catch-up".

## What changed

| Area          | Files                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Locks, retry  | `money-service/src/remittance/remittance-tx.ts`                                                                                             |
| Queue         | `remittance-drr.ts` (arithmetic), `remittance-queue.ts` (eligibility, assignment), `remittance-hours.ts`                                    |
| Orders        | `remittance-order.{service,controller,view}.ts`, `remittance-fx.service.ts`, `remittance-throttle.ts`                                       |
| Ending orders | `remittance-release.ts`, `remittance-release-unpaid.ts`                                                                                     |
| Agent desk    | `remittance-agent-desk.service.ts`, 4 routes on the M3 agent controller                                                                     |
| Jobs          | `remittance.cron.ts`, `remittance-maintenance.service.ts`                                                                                   |
| M3 edits      | `remittance-ledger.ts` (shared markers; `ledgerDrift` queries one after the other), `remittance.schemas.ts` (operating-hours shape), module |
| Hooks         | card checkout in both stacks, `deletion-confirm`, remittance renewal reminder                                                               |
| Web routes    | `app/api/remittance/{orders,orders/[reference],countries,agent/{availability,queue,wallet}}`                                                |
| Web libraries | `lib/remittance/{ledger,tx,release,hours}.ts` (byte-copied blocks), `release-unpaid.ts`, `countries.ts`, `order-limit.ts`                   |
| Registration  | `OBJECT_ROUTES`: `/api/remittance/orders/[reference]`                                                                                       |

## Choices the design did not settle (all 14 approved by Davin, 2027-01-02)

1. **Card checkout:** the release runs just **after** the upgrade commits, in its own transaction,
   and never fails the webhook. Inside the upgrade transaction, a remittance fault would have kept a
   paying card customer from getting PRO. If it fails, the order still ends at its payment time.
2. **The web app now writes remittance rows** (release only), through byte-copied ledger, lock and
   release blocks; `__tests__/lib/remittance/twins.test.ts` holds them equal.
3. **Deletion:** released by the web `deletion-confirm` route (also when it forwards to
   operation-service). operation-service's own endpoints and 24 h worker do not release.
4. **Fee:** `agentFeePctOverride` wins over `remittance_fee_pct` (design §3.3; M3 stored it only).
5. **`fxBufferPct` is a percentage** added to what the customer sends, not to the agent's debit.
6. **IDR code:** every IDR order gets one (`requiresUniqueCode` is not read). It is the lowest code
   whose amount no open order, and none ended in the last day, asks for on that account.
7. **Receiving limits** are computed from held and settled orders, in the agent's time zone.
   `usedTodayLocal` / `usedMonthLocal` are not maintained.
8. **Eligibility adds** `pendingReservedUsdt + debit <= hardCapPendingUsdt`. "Agent blocked from this
   customer" is only "an agent never serves their own order"; no block list exists.
9. **Saved-up turn:** dropped when an agent is passed over for being offline, paused or short of
   float, and when they go online again. A ticket cap, an account limit or out of hours drops nothing.
10. **Operating hours** are `{ "mon": [["09:00","18:00"]], ... }`. Anything else reads as closed.
    The admin's agent-create body is now validated to this shape.
11. **A running `RESELLER_CODE` plan does not refuse** an order (the design lists bank transfer,
    Skrill and dLocal). The pass stacks and no day is lost. This is an asymmetry to record beside
    D-4: a reseller code refuses a running remittance pass (`lib/reseller/redeem.ts`), but a
    remittance order is sold over a running reseller pass.
12. **The account is hidden** (`paymentBlocked: true`) if it is no longer ACTIVE or its agent is not
    in good standing.
13. **Thailand** is refused when the routing mode is empty or `DIRECT_ONLY`; `HYBRID_OVERFLOW` sells.
14. **Limits:** 5 tickets an hour per account (money-service), 20 per address or IPv6 /64 (web).

## Not built / follow-ups

- Admin alerts for fewer than 2, or no, eligible agents (§4.3): no outbox event fits
  (`REMITTANCE_ADMIN_URGENT` needs an order reference).
- money-service does not report refused direct calls to `/v1/remittance/orders/:ref` to security
  signals (the web route does).
- The generated money-service API client was not regenerated.

## For M4b and M4c

- Lock with `remittance-tx.ts`, in order; never bypass `postLedger`.
- `proof-attached` must lock User, queue, order and move only `WAITING_PAYMENT`. The expiry job
  re-reads the status under those locks, so whichever is first wins.
- Rejecting a held order (M4c/M5) must give the queue charge back with `reversedDeficit` and the
  order's `queueShareSnapshotJson`; `expireOrderInTx` covers only expiry.
- The order view has `paymentBlocked` and `newPayee` for the page to explain.
- **Choice 11 depends on M4c:** build `newExpiresAt` from `currentExpiryOf` (it counts a
  `RESELLER_CODE` row) as design §3.3 step 8.5 says, or the reseller days are lost.

## Verification

| Check                                                                       | Result                             |
| --------------------------------------------------------------------------- | ---------------------------------- |
| `remittance-orders.pg.spec.ts`: real services as `money_svc`, PostgreSQL 18 | 17 of 17                           |
| `remittance-money.pg.spec.ts` (M3, same database)                           | 10 of 10                           |
| money-service Jest, whole suite, `TZ=UTC`                                   | 2,042 passed, 87 skipped (gated)   |
| money-service `tsc --noEmit`, `npm run build`                               | pass                               |
| Root `tsc --noEmit`; ESLint on the changed web files                        | pass                               |
| Root `npm run test:ci`, `TZ=UTC`                                            | 32,577 passed, 107 skipped (gated) |
| Root `npm run build`                                                        | pass                               |

Two deliberate breaks checked the PG spec: storing the raw instead of the applied queue change fails
it. Removing the country-queue lock does **not**: the per-country wallet locks serialize assignments
too, so that lock is a second layer (its "missing row" assertion has its own test).

**Not run:** PostgreSQL 15 (CI), any call against a deployed service, a real Redis, a real Stripe
delivery.

## Working in this worktree (Windows)

Use `pnpm exec` at the root (`npx` resolves the wrong folder). In money-service delete
`tsconfig.tsbuildinfo` after `tsc --noEmit`, or `nest build` succeeds and writes nothing. Before a
commit run `pnpm exec husky`, or the hooks are silently skipped. To run the PG spec, see its header.
