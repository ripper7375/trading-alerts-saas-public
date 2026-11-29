# Handoff: 2026-11-29-terminal-chart-phase2a-ohlcv-api / Phase 2A

Date: 2026-11-29, Asia/Bangkok
From / to: Claude Code (Executor) to Davin (Owner) and Antigravity (Advisor, Exit Gate review)
Task / order: [Architecture and plan](../architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md) §3.2 A and §5,
Phase 2A only (Davin's authorization of 2026-11-29; settled D2, D3, D5; no commit, push, merge or deploy)
Phase/session: Milestone 2 of 4
Source: `D:\SaaS Project\trading-alerts-saas-public`, branch `main`, base and head
`6827b0e5027a5e907970621167229e09ea8d9a87` (nothing committed)
Uncommitted review snapshot (SHA-256):

- `app/api/market-data/ohlcv/route.ts`: `7e6f67efa9605eb87e98a7821ad99d44437526b6e9bd463789016eb2696e9424`
- `lib/charts/ohlcv-validation.ts`: `5cf51a45bd1c6ff19dbe34a9af8e6b2f6b56c0e9ce7313d45f100dcb5f6f98dc`
- `__tests__/api/market-data/ohlcv.test.ts`: `77d1b7b4208646cdf2130414d170845f7d478d7fb8f57e7375eb866fbc7631de`
- `__tests__/lib/db/market-data-v6-select-guard.test.ts`: `fa2df026bbda298832cdb2bfc04319fed74262220c2e35b196193224d233aa54`

Status: built and verified with unit tests; awaiting Phase 2A Exit Gate review. Not committed, not deployed.

## Needs from Davin

Exit Gate review with Antigravity. One choice to confirm there: the `limit` rule below.

## Summary

`GET /api/market-data/ohlcv` now returns closed `XAUUSD` `M5`/`M15` bars from `market_data_v6` to any signed-in user
(FREE and PRO), oldest first. It reads the monolith's own database client and does not call `operation-service`.
Nothing on screen changes yet: no client code calls the route until Phase 2B.

## Changed files

| Path                                                                                              | Change                                                                           |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| [route.ts](../../app/api/market-data/ohlcv/route.ts)                                              | New route handler.                                                               |
| [ohlcv-validation.ts](../../lib/charts/ohlcv-validation.ts)                                       | New pure helper: query parsing and bar sanitization. No dictionary imports.      |
| [ohlcv.test.ts](../../__tests__/api/market-data/ohlcv.test.ts)                                    | New route tests (real `next/server` and helper; session and database mocked).    |
| [market-data-v6-select-guard.test.ts](../../__tests__/lib/db/market-data-v6-select-guard.test.ts) | OHLCV route added to the monitored readers and to the strict-database behaviour. |
| This file                                                                                         | New.                                                                             |

## Exact API contract

`GET /api/market-data/ohlcv?symbol=XAUUSD&timeframe=M5&limit=300`

Order of checks: session, then `symbol`, then `timeframe`, then the database read.

| Input       | Rule                                                                               |
| ----------- | ---------------------------------------------------------------------------------- |
| Session     | `session.user.id` required. No tier check.                                         |
| `symbol`    | Default `XAUUSD`; uppercased; must be in `SYMBOLS`. Present but empty is rejected. |
| `timeframe` | Default `M5`; uppercased; must be in `TIMEFRAMES`. Present but empty is rejected.  |
| `limit`     | A positive whole number written in digits, capped at 1000. Everything else is 300. |

**`limit` rule (never a 400):** `1` to `1000` are used as given; larger is `1000`; absent, empty, `0`, negative,
decimal (`2.5`), exponent (`1e3`), hex or text is the default `300`. This follows plan §3.2 A ("non-numeric or `<= 0`
falls back safely to default 300"). It differs from `/api/market-data/channel`, which turns a negative value into `1`
and accepts forms such as `1e3`.

Query: `marketDataV6.findMany({ where: { symbol, timeframe }, orderBy: { timestamp: 'desc' }, take: limit,
select: { timestamp, open, high, low, close, volume } })`.

| Status | Body                                                                      |
| ------ | ------------------------------------------------------------------------- |
| 200    | See below                                                                 |
| 400    | `{ success: false, error: 'Unsupported symbol (XAUUSD only)' }`           |
| 400    | `{ success: false, error: 'Unsupported timeframe (M5, M15 only)' }`       |
| 401    | `{ success: false, error: 'Unauthorized' }`                               |
| 500    | `{ success: false, error: 'Failed to fetch OHLCV data' }` (detail logged) |

Every response above carries `Cache-Control: private, no-store`.

```ts
{
  success: true,
  symbol: string,
  timeframe: string,
  ohlcv: Array<{ time, open, high, low, close, volume }>, // time = Unix UTC seconds, bar open; ascending
  metadata: {
    timestamp: number | null, // newest returned time; null when ohlcv is empty
    bars: number,             // ohlcv.length
    bars_requested: number,   // the limit applied
    bars_received: number,    // database rows, before filtering
    source: 'database',
  },
}
```

A row is dropped when: `timestamp` is not a positive integer; a price is not a finite number above 0; `volume` is not
finite or is negative; `high < low`; or `open` or `close` is outside `[low, high]`. A repeated timestamp keeps one
bar. Timestamps are passed through unchanged, so they match `/api/market-data/channel` for the same row. No row is
removed for being the newest (Check (b): only closed bars are stored).

## Deviations

1. No dev server or browser check: the route has no UI, and a signed-in call needs a login the Executor does not
   enter. The route has not been run by Next.js itself or against a real database.
2. The tests were not seen failing one by one: before implementation the new suite failed to load
   (`Cannot find module` for the route), and 2 guard tests failed.
3. Beyond the order: root `tsc` skips tests, so the two test files were type-checked with a temporary
   `tsconfig.phase2a.tmp.json` in the repository root, removed in the same command.
4. In the guard test, the strict mock now returns a valid candle for the six OHLCV columns (the old placeholder values
   would be filtered out as an inverted bar), and one self-test was added for a `select` naming a missing column.
5. Prettier reformatted the new test file; all checks below ran after that edit. This handoff is the only later write.
6. Subagents: 0. `.claude/state/**` not modified. No checkpoint saved.

## Verification

Cwd for every row: the repository root.

| Command                                                                                                                                                                                                  | Cwd       | Exit | Pass/fail/skip             | Evidence / limitation                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ---- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `npx jest <ohlcv test> <guard test> --coverage=false` before implementation                                                                                                                              | repo root | n/a  | 13 pass, **2 fail**        | Both suites failed on the missing route; exit code was not captured (piped)                                                        |
| Same, after implementation                                                                                                                                                                               | repo root | n/a  | 66 pass                    | Before the Prettier rewrite                                                                                                        |
| Mutation: `select` removed from the route, guard suite                                                                                                                                                   | repo root | 1    | 13 pass, 2 fail (expected) | Source guard reported `ohlcv/route.ts:76 ... no select`; strict database gave 500, not 200                                         |
| Mutation: `zigzag_category` added to the `select`, guard suite                                                                                                                                           | repo root | 1    | 14 pass, 1 fail (expected) | Strict database gave 500, not 200. Route restored; SHA-256 identical before and after                                              |
| `npx tsc --noEmit`                                                                                                                                                                                       | repo root | 0    | pass                       | Does not type-check tests                                                                                                          |
| `npm run lint`                                                                                                                                                                                           | repo root | 0    | pass                       | 0 errors, 5 warnings, none in the changed files                                                                                    |
| `npx jest __tests__/api/market-data/ohlcv.test.ts __tests__/lib/db/market-data-v6-select-guard.test.ts __tests__/lib/i18n/route-handlers-and-dictionaries.test.ts --coverage=false`                      | repo root | 0    | 71 pass, 0 fail, 0 skip    | 3 suites                                                                                                                           |
| `npx prettier --check --end-of-line auto app/api/market-data/ohlcv/route.ts lib/charts/ohlcv-validation.ts __tests__/api/market-data/ohlcv.test.ts __tests__/lib/db/market-data-v6-select-guard.test.ts` | repo root | 0    | pass                       | First run exit 1 (new test file); fixed with `--write`, then passed                                                                |
| `npx tsc -p tsconfig.phase2a.tmp.json` (temporary)                                                                                                                                                       | repo root | 0    | pass                       | The two test files                                                                                                                 |
| `git diff --stat` and `git status -s`                                                                                                                                                                    | repo root | 0    | pass                       | New from this session: the guard test change, `app/api/market-data/ohlcv/`, `lib/charts/`, `__tests__/api/market-data/`, this file |

`npm run test:ci` and `npm run build` were not run (planned for Phase 2C).

Everything else in `git status` was already dirty or untracked at session start and was left alone. The two Phase 1
source files still have the SHA-256 values recorded in the
[Phase 1 handoff](2026-11-28-terminal-chart-phase1-step0-and-checks.md).

## Open items / Phase 2B notes

- `metadata.timestamp` is `number | null`; `OhlcvSocketData.metadata.timestamp` in `hooks/use-ohlcv-socket.ts` is
  `number`. `useOhlcvFeed` must widen the type or handle the empty case.
- The body adds `success` and `metadata.source`; an error body has no `ohlcv`. The hook should check the status and
  `success` before reading bars.
- `bars < bars_received` means rows were dropped. The route does not log it.
- The route has no rate limit of its own (neither does the channel route). Phase 2B's slot-aligned refresh sets the
  normal load.
- Data freshness is unchanged from Phase 1: bars are only as new as the last ingest.
- Do not deploy Step 0 (Phase 1) alone; see the Phase 1 handoff.
- The plan's master tracker was not updated (outside the allowed write paths).
- Shared state files are for the owning agent to update later.

## Next owner

Davin + Antigravity for Phase 2A Exit Gate review. Phase 2B has **not** been started.
