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
