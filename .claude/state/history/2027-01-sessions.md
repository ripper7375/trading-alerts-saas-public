---
type: Concept/SessionHistory
status: archived
period: 2027-01-01..2027-01-31
source: .claude/state/current-state.md (rotated entries)
tags: [history, sessions, 2027-01]
---

# Sessions, January 2027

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
