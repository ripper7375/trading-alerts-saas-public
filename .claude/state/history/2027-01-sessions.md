---
type: Concept/SessionHistory
status: archived
period: 2027-01-01..2027-01-31
source: .claude/state/current-state.md (rotated entries)
tags: [history, sessions, 2027-01]
---

# Sessions, January 2027

<!-- session 2027-01-02 remittance-m4a -->

> **Remittance M4a is in PR review, not merged (2027-01-02), branch `claude/remittance-m4a`.**
> **Needs from Davin:** sign off the merge of [PR 767](https://github.com/ripper7375/trading-alerts-saas-public/pull/767)
> (`money-service` and the web app deploy). All 14 choices approved 2027-01-02. After the merge, with the program
> still off, the order expiry job runs every minute and the ledger reconciliation at 03:20 UTC (it pauses an agent
> whose wallet differs from the ledger).
> **Changed & verified:** assignment queue, order create and read, agent availability, queue and wallet, public
> country list, ending unpaid orders (time limit, card checkout in both stacks, account deletion). Root Jest 32,577
> passed, `money-service` 2,042, both type checks and builds; PostgreSQL 18: M4a concurrency 17/17, M3 money paths
> 10/10. Handoff: `docs/handoffs/remittance-m4a.md`.
> **Unconfirmed / found:** nothing deployed, no real Redis or Stripe delivery; no admin alert when under two agents
> can take orders; M4c activation must build the end date from `currentExpiryOf`, or reseller days are lost.

<!-- session 2027-01-02 remittance-m3 -->

> **Remittance M3 is in a Draft PR, not merged (2027-01-02), branch `claude/remittance-m3`.**
> **Needs from Davin:** sign off the merge of PR 765 (`money-service` deploys). Migration `20270102030000` is
> applied and `REMITTANCE_DETAILS_ENCRYPTION_KEY` is set (checked 2027-01-02). Money and auth choices approved.
> **Changed & verified:** agent onboarding, wallet ledger, top-ups, withdrawals, treasury import, two step-up
> audiences, agent guard, third R2 store, deletion guards. Root Jest 32,490 passed, `money-service` 1,995, both type
> checks, both builds, lint; PostgreSQL 18: money paths 10/10, database rules 14/14.
> **Unconfirmed / found:** no route has run against a deployed service; locked-deposit release is not built.

<!-- session 2027-01-02 remittance-m2b-pr2 -->

> **Remittance M2b PR-2 is in PR review, not merged (2027-01-02), branch `claude/remittance-m2b-pr2`.**
> **Needs from Davin:** sign off before the merge (`money-service` deploys on merge). Deviations approved 2027-01-02.
> The D-2 guard changes live behaviour: a Stripe invoice no longer rewrites a prepaid pass in its two gap cases.
> **Changed & verified:** `REMITTANCE_AGENT` in the billing twins, filters, invoices and receipt; the renewal
> reminder; the D-2 guard in both webhook stacks. Full root suite (3 old assertions then updated and passed alone),
> `money-service` suite, both type checks and both builds pass. Handoff: `docs/handoffs/remittance-m2b-pr2.md`.
> **Unconfirmed / found:** no real webhook or e-mail; expiring remittance orders on card checkout waits for M4a.
> Existing, from reading the code: a returning customer's invoice that beats the checkout event can get their new
> card subscription parked as a duplicate.

<!-- session 2027-01-02 remittance-m2b-pr1 -->

> **Remittance M2b PR-1 is committed and in PR review, not merged (2027-01-02), branch `claude/remittance-m2b-pr1`.**
> **Needs from Davin:** merge it before PR-2, then check `operation-service` is Active with `/health` 200. Approved
> 2027-01-02: the deviations, and the `TIER_DOWNGRADED` wording and PRO countdown signal wait for a follow-up or PR-2.
> **Changed & verified:** 8 `REMITTANCE_*` events in `operation-service` with payload checks, 40 e-mail keys in
> 20 locales and the mirror. Root e-mail tests 1,754 passed, operation-service outbox and e-mail specs 420, both
> type checks, `nest build`, lint and format clean. Payload contract: `docs/handoffs/remittance-m2b-pr1.md`.
> **Unconfirmed / found:** no real e-mail sent; translations unread by a native speaker; full `test:ci` and the
> Next.js build not run here; the design's in-app notices are not built; the links open pages that M4b and M4c build.

<!-- session 2027-01-01 ub6-detection -->

> **Security detection (UB-6a, UB-6b) is in Production, switched off (2027-01-01).**
> **Needs from Davin:** a lawyer reads the security paragraph on `/privacy`, which shows now; then `user_ban.mode` may be
> set to `shadow` (records only, nothing is blocked) and one test sample checked on the Watchlist tab.
> **Changed & verified:** [PR #744](https://github.com/ripper7375/trading-alerts-saas-public/pull/744) (`47b9be1d2`) and [PR #746](https://github.com/ripper7375/trading-alerts-saas-public/pull/746) (`4a1a49d09`) are merged;
> [PR #747](https://github.com/ripper7375/trading-alerts-saas-public/pull/747) (`a913bcb02`) fixes one test that failed from 2027-01-01 because of a fixed date. All 6 deployment
> statuses are success; `/`, `/login`, `/register`, `/privacy` and `/pricing` answered 200, two signed-in APIs 401, no
> runtime error in Vercel. UB-6b was tried end to end on a local production build with PostgreSQL, Redis and the worker.
> For switch-on: `UB_KEYRING` is there by name on Vercel, `operation-service` and its worker, and the Admin kill switch
> card reads from Redis in Production.
> **Unconfirmed / found:** detection has not run in Production; the web proxy now opens its own database and Redis
> connections, also while off; browser JavaScript is 4.07 of 4.1 MB; the remaining work is listed in the private folder.

<!-- session 2027-01-02 ub6-complete -->

> **Security detection now covers the web app and both APIs, still switched off (2027-01-02).**
> **Needs from Davin:** unchanged: a lawyer reads the security paragraph on `/privacy`; then `user_ban.mode` may be
> set to `shadow` (records only, nothing is blocked) and one test sample checked on the Watchlist tab.
> **Changed & verified:** [PR #749](https://github.com/ripper7375/trading-alerts-saas-public/pull/749) (`bdead04cd`), [PR #750](https://github.com/ripper7375/trading-alerts-saas-public/pull/750) (`f8fadbcf5`),
> [PR #751](https://github.com/ripper7375/trading-alerts-saas-public/pull/751) (`88ec1a9e6`), [PR #752](https://github.com/ripper7375/trading-alerts-saas-public/pull/752) (`872d7847e`) and
> [PR #754](https://github.com/ripper7375/trading-alerts-saas-public/pull/754) (`9cc4ddcdd`) are merged, all 6 deployment statuses success for each.
> [PR #756](https://github.com/ripper7375/trading-alerts-saas-public/pull/756) (`b594c3dcb`) fixes `GET /alerts/line`, which answered 404. After the last two:
> `/`, `/login` and both API health checks answered 200, no Vercel runtime error in 15 minutes, and `main` CI was
> green except the held trendline migration check. Merged by other sessions: [PR #755](https://github.com/ripper7375/trading-alerts-saas-public/pull/755) (FX
> fallback accepts rates dated one day ahead) and [PR #753](https://github.com/ripper7375/trading-alerts-saas-public/pull/753) (Remittance M1a).
> **Unconfirmed / found:** detection has not run in Production; the line-alert list was not tried on the live site;
> browser JavaScript is 4.08 of 4.1 MB and `.next` 79.47 of 80 MB, so the next UI change needs room first; the
> rules not built yet moved to UB-7 (private folder).
