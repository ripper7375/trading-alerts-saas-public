---
type: Concept/Handoff
status: g-c-passed-phase-d-blocked
created_at: 2026-11-30
updated_at: 2026-12-01
branch: feat/zoom-h1-h4-candles (from origin/main 43a2caa1; PR 557 merged to main as cbee4ab6)
---

# ZOOM bird's-eye view: handoff for the H1/H4 backend and rollout

> **For agentic workers:** If installed on this machine, use `superpowers:executing-plans` to run
> Phase A task by task (`superpowers:subagent-driven-development` only if Davin asks for subagents);
> otherwise follow the checkbox (`- [ ]`) TDD and verification steps directly.

**Goal:** `/terminal` and `/free` offer the Zoom menu in Production, and its three profiles
(`M15 - M5`, `H1 - M15`, `H4 - H1`) draw real candles.

**Architecture:** `GET /api/market-data/ohlcv` builds `H1` and `H4` bars on the server from the
stored `M15` rows of `market_data_v6`, and each chart pane asks for the bar count of its profile.
Nothing upstream of the database changes.

**Tech stack:** Next.js 16 App Router, React 19, Prisma (market client), lightweight-charts,
Jest 29, Vercel.

**Spec:** `davintrade-zoom-bird-eye-view-only/ZOOM-BIRD-EYE-VIEW-ARCHITECTURE-AND-PLAN.md`
(untracked, on Davin's machines; SHA-256 begins `50056240f9ac2c66`). It is a DRAFT of 2026-11-29.
Where it differs from this handoff, this handoff wins. Where either differs from live code, live
code wins and the Executor reports the difference.

## 0. Roles, order of work and gates

| Role     | Who         | Does                                                                                     |
| -------- | ----------- | ---------------------------------------------------------------------------------------- |
| Owner    | Davin       | decides D1 to D7, signs in, runs SQL, changes dashboards, approves merge and the flag    |
| Executor | Claude Code | implements, verifies, reports evidence, stops at every gate                              |
| Advisor  | Antigravity | reads the Executor's reports, recommends, drafts Davin's replies; advice is not approval |

Order: A, then B, C, D. A phase starts only when the gate before it passed. Inside A:
`A0` (gate G0), `A1`, `A2`, `A3`, `A4` (gate G-A).

| Phase | Result                                    | Gate | Status                |
| ----- | ----------------------------------------- | ---- | --------------------- |
| A     | `H1`/`H4` served and requested; PR open   | G-A  | passed 2026-11-30     |
| B     | the Vercel Preview behaves as section 7   | G-B  | passed 2026-12-01     |
| C     | merged to `main`; users see no change yet | G-C  | passed 2026-12-01     |
| D     | the Zoom menu is on in Production         | G-D  | blocked by `D7` (E31) |

**This document grants no authorization.** What is allowed comes from Davin's prompt or message.
Each of these needs his explicit yes at the time: merge; any Vercel variable change or redeploy;
any database write, copy or migration; any dashboard change. Never: enter credentials, apply a
production migration.

**Where the current copy lives:** the tracked file for this backend/rollout job is a **new** file:
`docs/handoffs/2026-11-30-zoom-h1-h4-backend.md`. Do **not** overwrite
`docs/handoffs/2026-11-30-zoom-bird-eye-view-ui.md`, which is the historical verification record of
the merged UI session (PR 556). Davin's shared copy is
`davintrade-zoom-bird-eye-view-only/HANDOFF-ZOOM-H1-H4-BACKEND.md` (synced between his machines via
Syncthing, never committed from that folder). After every gate the Executor updates the tracked file
and copies it over the shared one, so that Davin and the Advisor read the same state.

**Branches:** Phase A is one PR. The Phase B to D records go into a later documentation commit that
Davin approves.

## 1. State on 2026-11-30

| Item                 | State                                                                                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI                   | merged to `main` by PR 556, merge commit `43a2caa1` (09:30 UTC)                                                                                                                                               |
| Production           | deployment `dpl_2CGKMFs7Fhva4ATToDBCfsHtvMtc` Ready and serving `davintrade.app`                                                                                                                              |
| Signed-out checks    | on `www`: `/` 200; `/free`, `/terminal` 307 to login; candle, channel, news APIs 401; `/dev/workspace` 404                                                                                                    |
| CI on `43a2caa1`     | Tests, Next.js CI, API Integration, Security, SAST, Bundle Size passed (179 MB reported on the PR); `Check Production Migration Status` failed (section 11)                                                   |
| `CHART_ZOOM_ENABLED` | set on Vercel for **Preview only** (all preview branches); unset in Production                                                                                                                                |
| Main checkouts       | Machine 1 (`D:\SaaS Project\trading-alerts-saas-public`) and Computer 2 (`D:\SaaS`) both had `main` at `8b6a1f2a` (8 behind `origin/main`) with unrelated uncommitted work: leave the main checkout untouched |
| Old worktree         | `.claude/worktrees/zoom-ui` at `4f27276f` existed on Computer 2 only (not present on Machine 1; merged, may be removed on Computer 2)                                                                         |
| **Not verified**     | signed-in `/terminal` and `/free` on `43a2caa1` in Production; contents of the Preview database; whether the Thailand Windows VPS collector has resumed advancing Production candles past `2026-11-26`        |

## 2. What the UI session built (done: do not rebuild)

Commits: `82b2370a` (UI), `c49ccb4b` (docs), `5bf96906` (preview sample data), `4f27276f` (docs).

Sidebar, under Notifications: **Zoom** opens a submenu beside the sidebar with three profiles; the
one on screen has a green check. It works on the collapsed rail, for FREE and PRO. The browser
remembers the choice (localStorage `davintrade:charts:zoom-profile`, shared by `/terminal` and
`/free`).

| Element                                | `M15 - M5` (default) | `H1 - M15` and `H4 - H1`              |
| -------------------------------------- | -------------------- | ------------------------------------- |
| Drawing toolbar                        | shown                | replaced by `TF Profile : H1 - M15`   |
| M5 Overlay button and overlay          | shown                | removed                               |
| Market Context badges (instant prompt) | shown                | replaced by `XAUUSD H1 (View-Only)`   |
| `/api/drawings`, fired-alert markers   | active               | not requested, not drawn (both panes) |
| FREE "tools unavailable" banner        | shown                | hidden                                |
| EDT/USP/FT/SR/ZZ, Padlock TF, modes    | shown                | shown                                 |
| FREE watermark on both panes           | shown                | shown                                 |
| News lines (PRO), empty bars at right  | 12                   | `H1` 3, `H4` 1, `M15` 12              |

| File                                         | Role                                                    |
| -------------------------------------------- | ------------------------------------------------------- |
| `lib/charts/zoom-profiles.ts`                | The profile list and the view-only rule (any `H1`/`H4`) |
| `lib/charts/zoom-flag.ts`                    | `CHART_ZOOM_ENABLED`, read by the two pages             |
| `components/sidebar/zoom-menu.tsx`           | Sidebar item and submenu                                |
| `components/workspace/trading-workspace.tsx` | Passes the chosen profile's timeframes to the charts    |
| `hooks/use-zoom-profile-preference.ts`       | Remembers the chosen profile in the browser             |
| `components/charts/mtf-stacked-charts.tsx`   | Applies view-only; each chart is keyed by timeframe     |
| `components/charts/mtf/MtfTopBar.tsx`        | TF Profile label, no toolbar or overlay button          |
| `components/charts/mtf/ChartPaneLabel.tsx`   | `XAUUSD H1 (View-Only)` pane label                      |
| `components/charts/trading-chart.tsx`        | `viewOnly` prop; right offset per timeframe             |
| `app/dev/workspace/ohlcv-stand-in.ts`        | Made-up candles for the development preview only        |
| `app/dev/workspace/market-stand-in.ts`       | Made-up M5 channel, news and containment, preview only  |

Also: 19 dictionaries (`nav.zoom`, five `charts.zoom.*`; the two `charts.tf_sync.*` tooltips use
`{upper}` and `{lower}`) and `scripts/i18n-identical-ok.json`.

**Settled by Davin or the design images (`1.png` to `4.png`); reopen only on new evidence:** a
sidebar submenu, not a toolbar control; both panes view-only outside `M15 - M5`; no M5 overlay
there; `(View-Only)` pane labels; the profile remembered per browser (no schema change); FREE
watermark on all profiles; the server switch `CHART_ZOOM_ENABLED`.

**Evidence from the UI session:** full Jest at `4f27276f` (pre-push) 654 suites passed, 6 skipped,
21,831 tests; PR 556 had all 28 checks green; the Vercel Production build succeeded. Browser on
`/dev/workspace`: three profiles, PRO and FREE, `en-US`, `th`, `ar`, the M5 Overlay returning
after `H4 - H1`. Not run: `npm run build` locally; any signed-in page.

**Development preview** (`/dev/workspace`, no login, no database, 404 on Vercel): candles, M5
channel, news and containment are made up and the charts read the tier from a stand-in session.
The candle stand-in honours `limit`. It answers inside the page, so those requests do not show in a
network panel; wrap `window.fetch` to see their URLs. From a nested worktree: `next dev` needs
`--webpack`; `preview_start` reads the main checkout's `.claude/launch.json` (add a temporary entry
and restore it); `next dev` rewrites `next-env.d.ts` (restore it).

## 3. Facts Phase A builds on (read from code at `4f27276f`)

- `app/api/market-data/ohlcv/route.ts`: signed-in users only (401), no tier gate; one `findMany`
  naming `timestamp, open, high, low, close, volume`, newest first, `take: limit`;
  `Cache-Control: private, no-store`; not forwarded to operation-service.
- `lib/charts/ohlcv-validation.ts`: the allow-list is `TIMEFRAMES` of `lib/tier-config`, so `H1`
  answers 400 `Unsupported timeframe (M5, M15 only)`. Default limit 300, maximum 1000, an invalid
  limit never rejects. `toOhlcvBars` drops unusable and repeated rows and returns ascending bars.
- `market_data_v6`: unique and indexed on `(symbol, timeframe, timestamp)`; `timestamp` is the bar
  open in Unix UTC seconds; `marketPrisma` connects with `DATABASE_URL`.
- `hooks/use-ohlcv-db-feed.ts`: asks `ohlcvFeedLimit(timeframe)` bars (`M5` 900, otherwise 300),
  again 90 s after each 5-minute slot; state keyed by symbol and timeframe.
- `TradingChart` calls `useOhlcvFeed(symbol, timeframe)` and fits all bars on first load. News
  lines (`components/charts/drawing/eventPlacement.ts`) and Padlock TF
  (`components/charts/mtf/linkTimeScales.ts`) measure the bar length from the data, so they need no
  `H1`/`H4` change (from reading the code; confirm in Phase B).
- Two accepted limits of the stacked charts apply to the new profiles too
  (`docs/handoffs/2026-11-29-terminal-chart-phase2b1-m5-limit.md`): `F4`, a locked view that
  reaches left of the oldest bar goes out of step; `F2`, a narrow pane (375 px) cannot fit every
  bar. Do not fix them here.
- Today an `H1` or `H4` pane shows "Error loading chart" under its label.

## 4. Global constraints (every task includes these)

- Every app `TIMEFRAMES` stays `['M5', 'M15']`: `packages/types/src/tier/constants.ts`,
  `packages/types/src/validations/alert.ts`, `lib/utils/constants.ts`, `lib/engine4/levels.ts`,
  `lib/intake/roster.ts`.
- No schema change, no migration, no new dependency, no `package.json` override change.
- No change under `backend-stack-c/`, `railway-gateway/`, `operation-service/`, `money-service/`.
- Every `marketDataV6` read names its columns in `select`.
- A route handler reaches no dictionary.
- The response shape of the OHLCV route is unchanged.
- `M15 - M5` behaves as today: it asks `M15&limit=300` and `M5&limit=900`.
- The repository is public: no secrets, connection strings, proxy `host:port` or server IP
  addresses in tracked files. SQL results may be recorded; credentials never.
- `seed-code/**` is read-only; never `git stash`; commit and push only as authorized.
- Files in English; chat with Davin in Thai. The checkout is CRLF:
  `npx prettier --check --end-of-line auto <changed files>`.

## 5. Decisions for Davin

| ID  | Question                                                                                                   | Recommendation and cost                                                                                                                                                                                                                        | Status      |
| --- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| D1  | Where does an `H4` candle start? (plan `Q1`)                                                               | UTC 00:00, 04:00 and so on (anchor 0): stable all year and matches the axis and news lines. Cost: differs from MT5 `H4` candles if the broker clock is not a multiple of 4 h from UTC; `H1` matches for whole-hour offsets. Undo: one constant | decided     |
| D2  | How much history at launch? (plan `Q5`)                                                                    | Launch with what exists. On 2026-11-29 the table held 1,738 `M15` rows (about 434 h): about 109 of 120 `H4` bars and 434 of 480 `H1` bars. Two more trading days of data fill both, if the feed is running. A backfill is a separate task      | decided     |
| D3  | `H1` request cap. The plan contradicts itself: 400 in its 3.1, but `H4 - H1` asks 480 `H1` bars in its 3.2 | Cap `H1` at 500 (reads at most 2,004 `M15` rows, below `H4`'s 3,216); cap `H4` at 200                                                                                                                                                          | decided     |
| D4  | First bucket when the history starts part way into it                                                      | Keep it (it is real data). Technical; the Executor may proceed                                                                                                                                                                                 | recommended |
| D5  | How Davin signs in on the Preview (Phase B)                                                                | Email and password accounts that exist in the Preview database, one PRO and one FREE. Google answers `redirect_uri_mismatch` (each branch has its own preview address) and sign-up fails there                                                 | decided     |
| D6  | Keep or remove the switch after launch                                                                     | Keep it for the first weeks; remove it in a later small task                                                                                                                                                                                   | later       |
| D7  | Phase D rollout timing while Stack C awaits the Thailand Windows VPS (candles paused at `2026-11-26`)      | Clarify before Phase D: either switch `CHART_ZOOM_ENABLED=true` on with existing `market_data_v6` bars (same as Phase 2C launch), or hold Phase D until SQL 3 shows live candles `< 30 min` old after the Thailand Windows VPS resumes         | decided     |

## 6. Phase A: serve and request `H1` and `H4`

| File                                                                             | Change                                  |
| -------------------------------------------------------------------------------- | --------------------------------------- |
| `lib/charts/ohlcv-aggregation.ts`                                                | new: pure aggregation                   |
| `lib/charts/ohlcv-validation.ts`                                                 | the route's own timeframe list and caps |
| `app/api/market-data/ohlcv/route.ts`                                             | `H1`/`H4` from `M15` rows               |
| `lib/charts/zoom-profiles.ts`                                                    | bar counts per profile                  |
| `trading-workspace.tsx`, `mtf-stacked-charts.tsx`, `trading-chart.tsx`           | pass the count down                     |
| `hooks/use-ohlcv-feed.ts`, `hooks/use-ohlcv-db-feed.ts`                          | accept a count                          |
| `lib/charts/zoom-flag.ts`, `app/dev/workspace/ohlcv-stand-in.ts`, `.env.example` | comments and documentation              |

### Task A0: Entry checks (no product code)

- [ ] `git fetch`; create a worktree on branch `feat/zoom-h1-h4-candles` from `origin/main`, which
      must contain `43a2caa1`. If `git worktree add` fails with `Filename too long`, check out
      sparsely without `seed-code/`.
- [ ] Set it up with pnpm 10: `pnpm install --frozen-lockfile` (its postinstall generates both
      Prisma clients and builds `packages/types`), then `pnpm exec husky`. Without that the git
      hooks are skipped silently.
- [ ] Copy the shared handoff (`davintrade-zoom-bird-eye-view-only/HANDOFF-ZOOM-H1-H4-BACKEND.md`)
      to the new tracked path `docs/handoffs/2026-11-30-zoom-h1-h4-backend.md` (do **not** overwrite
      `docs/handoffs/2026-11-30-zoom-bird-eye-view-ui.md`) and commit
      `docs: add the Zoom backend handoff`.
- [ ] Baseline, all must pass:
      `npx jest __tests__/api/market-data/ohlcv.test.ts __tests__/hooks/use-ohlcv-db-feed.test.ts __tests__/lib/charts __tests__/components/charts __tests__/components/workspace __tests__/lib/db/market-data-v6-select-guard.test.ts __tests__/lib/i18n/route-handlers-and-dictionaries.test.ts --coverage=false`
- [ ] Check section 3 against the code and report any difference.
- [ ] Give Davin SQL 1 (appendix) for the Production **and** the Preview database; record the
      results (`off_grid` is expected to be 0).
- [ ] Present Decisions `D1, D2, D3, D5` and `D7` together in one concise table for Davin, then
      record his answers in section 12.

**Gate G0:** baseline green; `D1, D2, D3, D7` answered; `off_grid` 0 or explained. Do not start
Task A1 before Gate G0 passes and Davin confirms implementation of Tasks A1 to A4. A Preview
database without `M15` rows blocks Phase B, not Phase A.

### Task A1: Build `H1` and `H4` bars from `M15` bars

**Files:** create `lib/charts/ohlcv-aggregation.ts`; test
`__tests__/lib/charts/ohlcv-aggregation.test.ts`.

**Interfaces.** Consumes `OhlcvBar` from `lib/charts/ohlcv-validation`. Produces:

```ts
export type DerivedTimeframe = 'H1' | 'H4';
export const SOURCE_TIMEFRAME = 'M15';
export function isDerivedTimeframe(value: string): value is DerivedTimeframe;
/** M15 rows to read for `limit` bars: one extra bucket, so the oldest bar returned is complete. */
export function sourceRowsNeeded(
  timeframe: DerivedTimeframe,
  limit: number
): number;
/** Ascending M15 bars in; the newest `limit` bars of `timeframe` out, ascending. */
export function deriveOhlcvBars(
  bars: readonly OhlcvBar[],
  timeframe: DerivedTimeframe,
  limit: number
): OhlcvBar[];
```

Rules: period `H1` 3600 s, `H4` 14400 s; bucket =
`floor((time - anchor) / period) * period + anchor` with anchor 0 (D1; if Davin chooses a non-zero
`H4` anchor in D1, adjust the constant, the `H4` test below, and SQL 2 accordingly); return `[]`
immediately when `limit <= 0 || bars.length === 0`; per bucket `open` is the first, `high` the
highest, `low` the lowest, `close` the last, `volume` the sum, `time` the bucket; a period without
data has no bar; rows needed = `limit * k + k` with `k = period / 900`. The module imports no
database, session or dictionary.

- [ ] **Write the failing test**

```ts
import {
  deriveOhlcvBars,
  isDerivedTimeframe,
  sourceRowsNeeded,
} from '@/lib/charts/ohlcv-aggregation';

/** 2026-11-30 00:00:00 UTC, a multiple of 14400. */
const T = 1_795_996_800;

const m15 = (
  time: number,
  open = 100,
  high = 101,
  low = 99,
  close = 100,
  volume = 1
) => ({ time, open, high, low, close, volume });

describe('deriveOhlcvBars', () => {
  it('makes one H1 bar of four M15 bars', () => {
    const bars = [
      m15(T, 100, 105, 99, 104, 10),
      m15(T + 900, 104, 110, 103, 108, 20),
      m15(T + 1800, 108, 109, 101, 102, 30),
      m15(T + 2700, 102, 106, 100, 105, 40),
    ];
    expect(deriveOhlcvBars(bars, 'H1', 10)).toEqual([
      { time: T, open: 100, high: 110, low: 99, close: 105, volume: 100 },
    ]);
  });

  it('starts H4 bars at 00:00, 04:00 UTC and so on', () => {
    const bars = [m15(T + 14400 - 900), m15(T + 14400)];
    expect(deriveOhlcvBars(bars, 'H4', 10).map((b) => b.time)).toEqual([
      T,
      T + 14400,
    ]);
  });

  it('uses what a bucket has when the market was shut for part of it', () => {
    const bars = [
      m15(T, 100, 102, 98, 101, 5),
      m15(T + 2700, 101, 104, 100, 103, 7),
    ];
    expect(deriveOhlcvBars(bars, 'H1', 10)).toEqual([
      { time: T, open: 100, high: 104, low: 98, close: 103, volume: 12 },
    ]);
  });

  it('makes no bar for an hour without data', () => {
    const bars = [m15(T), m15(T + 7200)];
    expect(deriveOhlcvBars(bars, 'H1', 10).map((b) => b.time)).toEqual([
      T,
      T + 7200,
    ]);
  });

  it('keeps the first bucket when the history starts part way into it', () => {
    const bars = [m15(T + 1800), m15(T + 3600)];
    expect(deriveOhlcvBars(bars, 'H1', 10).map((b) => b.time)).toEqual([
      T,
      T + 3600,
    ]);
  });

  it('returns the newest bars, complete except the one still forming', () => {
    // 11.5 hours of M15 bars, cut to the read the route makes for 3 H1 bars
    const all = Array.from({ length: 46 }, (_, i) => m15(T + i * 900));
    const read = all.slice(-sourceRowsNeeded('H1', 3));
    expect(
      deriveOhlcvBars(read, 'H1', 3).map((b) => [b.time, b.volume])
    ).toEqual([
      [T + 9 * 3600, 4],
      [T + 10 * 3600, 4],
      [T + 11 * 3600, 2],
    ]);
  });

  it('answers nothing for nothing', () => {
    expect(deriveOhlcvBars([], 'H4', 120)).toEqual([]);
  });
});

describe('sourceRowsNeeded', () => {
  it.each([
    ['H1', 180, 724],
    ['H1', 500, 2004],
    ['H4', 120, 1936],
    ['H4', 200, 3216],
  ] as const)('%s x %i reads %i M15 rows', (timeframe, limit, rows) => {
    expect(sourceRowsNeeded(timeframe, limit)).toBe(rows);
  });
});

describe('isDerivedTimeframe', () => {
  it('is true for H1 and H4 only', () => {
    const all = ['M5', 'M15', 'H1', 'H4', 'H2'];
    expect(all.filter(isDerivedTimeframe)).toEqual(['H1', 'H4']);
  });
});
```

- [ ] **Run it:** `npx jest __tests__/lib/charts/ohlcv-aggregation.test.ts --coverage=false`.
      Expected: FAIL, the module is not found.
- [ ] **Implement** the interfaces above.
- [ ] **Run it again.** Expected: PASS.
- [ ] **Commit** `feat(charts): build H1 and H4 bars from M15 bars`.

### Task A2: The route serves `H1` and `H4`

**Files:** modify `lib/charts/ohlcv-validation.ts` and `app/api/market-data/ohlcv/route.ts`; test
`__tests__/api/market-data/ohlcv.test.ts`.

**Interfaces.** Consumes Task A1. Produces:

```ts
export const OHLCV_TIMEFRAMES = ['M5', 'M15', 'H1', 'H4'] as const;
/** M5 1000, M15 1000, H1 500 (D3), H4 200. */
export const MAX_OHLCV_LIMIT_BY_TIMEFRAME: Readonly<
  Record<(typeof OHLCV_TIMEFRAMES)[number], number>
>;
```

`parseOhlcvQuery` returns `limit = min(parseOhlcvLimit(raw), cap of the timeframe)`, rejects with
`Unsupported timeframe (M5, M15, H1, H4 only)` and no longer imports `TIMEFRAMES`.
`parseOhlcvLimit` is unchanged.

Route: keep one `findMany` with the same `select`. For a derived timeframe it asks
`timeframe: SOURCE_TIMEFRAME` and `take: sourceRowsNeeded(timeframe, limit)`, then
`deriveOhlcvBars(toOhlcvBars(rows), timeframe, limit)`. `timeframe` echoes the request,
`bars_requested` is the limit, `bars_received` counts the rows read (`M15` rows for `H1`/`H4`: say
so in the type's comment). Update the header comment.

- [ ] **Change and add tests.** In the "answers 400" table replace the two timeframe rows with
      `?timeframe=H2` and `?timeframe=`, both expecting
      `Unsupported timeframe (M5, M15, H1, H4 only)`. Add:

```ts
import { TIMEFRAMES } from '@/lib/tier-config';

describe('GET /api/market-data/ohlcv: H1 and H4 built from M15', () => {
  const H = 1_795_996_800; // 2026-11-30 00:00 UTC

  it('answers one H1 bar for four stored M15 bars', async () => {
    signedIn('FREE');
    mockFindMany.mockResolvedValue([
      row(H + 2700, {
        open: 2002,
        high: 2006,
        low: 2000,
        close: 2005,
        volume: 40,
      }),
      row(H + 1800, {
        open: 2008,
        high: 2009,
        low: 2001,
        close: 2002,
        volume: 30,
      }),
      row(H + 900, {
        open: 2004,
        high: 2010,
        low: 2003,
        close: 2008,
        volume: 20,
      }),
      row(H, { open: 2000, high: 2005, low: 1999, close: 2004, volume: 10 }),
    ]);

    const { status, body } = await call('?timeframe=h1&limit=180');

    expect(status).toBe(200);
    expect(queryArgs()).toMatchObject({
      where: { symbol: 'XAUUSD', timeframe: 'M15' },
      orderBy: { timestamp: 'desc' },
      take: 724,
    });
    expect(body.timeframe).toBe('H1');
    expect(body.ohlcv).toEqual([
      { time: H, open: 2000, high: 2010, low: 1999, close: 2005, volume: 100 },
    ]);
    expect(body.metadata).toEqual({
      timestamp: H,
      bars: 1,
      bars_requested: 180,
      bars_received: 4,
      source: 'database',
    });
  });

  it('leaves an unusable M15 row out of the bar', async () => {
    mockFindMany.mockResolvedValue([row(H + 900, { high: 1 }), row(H)]);

    const { body } = await call('?timeframe=H1');

    expect(body.ohlcv).toEqual([
      { time: H, open: 2000, high: 2005, low: 1995, close: 2001, volume: 120 },
    ]);
  });

  it.each([
    ['H1', '', 300, 1204],
    ['H1', '480', 480, 1924],
    ['H1', '1000', 500, 2004],
    ['H4', '', 200, 3216],
    ['H4', '120', 120, 1936],
    ['H4', '1000', 200, 3216],
  ])(
    '%s with limit "%s" asks %i bars and reads %i rows',
    async (timeframe, limit, bars, take) => {
      const { body } = await call(`?timeframe=${timeframe}&limit=${limit}`);

      expect(body.metadata?.['bars_requested']).toBe(bars);
      expect(queryArgs()['take']).toBe(take);
    }
  );

  it('does not widen the timeframes the rest of the app accepts', () => {
    expect([...TIMEFRAMES]).toEqual(['M5', 'M15']);
  });
});
```

- [ ] **Run:** `npx jest __tests__/api/market-data/ohlcv.test.ts --coverage=false`. Expected: the
      new and changed tests fail (the `TIMEFRAMES` guard already passes).
- [ ] **Implement.**
- [ ] **Run** that file, `__tests__/lib/db/market-data-v6-select-guard.test.ts` and
      `__tests__/lib/i18n/route-handlers-and-dictionaries.test.ts`. Expected: PASS.
- [ ] **Commit** `feat(api): serve H1 and H4 candles built from stored M15 bars`.

### Task A3: Each profile asks for its own number of bars

**Files:** modify `lib/charts/zoom-profiles.ts`, `components/workspace/trading-workspace.tsx`,
`components/charts/mtf-stacked-charts.tsx`, `components/charts/trading-chart.tsx`,
`hooks/use-ohlcv-feed.ts`, `hooks/use-ohlcv-db-feed.ts`; tests as below.

**Interfaces.**

- `ZoomProfile` gains `upperBars: number; lowerBars: number`: `M15_M5` 300 and 900, `H1_M15` 180
  and 720, `H4_H1` 120 and 480.
- `MtfStackedChartsProps` gains `upperBarLimit?: number; lowerBarLimit?: number`, passed by
  `TradingWorkspace` from the chosen profile.
- `TradingChartProps` gains `barLimit?: number`. Also include `barLimit` in the
  `isFirstLoadRef.current = true` reset `useEffect` dependencies (`[symbol, timeframe, barLimit]`)
  in `components/charts/trading-chart.tsx`, so changing `barLimit` on a mounted chart still refits
  cleanly instead of holding an empty view.
- `useOhlcvFeed(symbol: string, timeframe: string, limit?: number)`, and `useOhlcvDbFeed` the same:
  the URL asks `limit ?? ohlcvFeedLimit(timeframe)`, and both the state key and the effect
  dependencies include that number.
- The M5 overlay keeps asking `ohlcvFeedLimit('M5')` (900), equal to the `M5` pane.

- [ ] **Tests first.**

`__tests__/lib/charts/zoom-profiles.test.ts`:

```ts
it('asks each pane for bars that cover the same span', () => {
  expect(ZOOM_PROFILES.map((p) => [p.upperBars, p.lowerBars])).toEqual([
    [300, 900],
    [180, 720],
    [120, 480],
  ]);
});
```

`__tests__/hooks/use-ohlcv-db-feed.test.ts` (give `mountFeed` an optional third argument that it
hands to the hook):

```ts
it('asks for the number of bars it is given', async () => {
  await mountFeed('XAUUSD', 'M15', 720);

  expect(mockFetch.mock.calls[0]![0]).toBe(
    '/api/market-data/ohlcv?symbol=XAUUSD&timeframe=M15&limit=720'
  );
});

it('drops the old bars and asks again when only the number changes', async () => {
  const { result, rerender } = renderHook(
    (limit: number) => useOhlcvDbFeed('XAUUSD', 'H1', limit),
    { initialProps: 180 }
  );
  await advance(0);
  mockFetch.mockImplementation(hang);

  rerender(480);

  expect(result.current.data).toBeNull();
  await advance(0);
  expect(mockFetch.mock.calls[1]![0]).toContain('timeframe=H1&limit=480');
});
```

`__tests__/components/charts/trading-chart.test.tsx`: Jest 29 counts a trailing `undefined` as a
difference, so the expectations under "feed hook integration" become
`toHaveBeenCalledWith(<symbol>, <timeframe>, undefined)`. Add:

```tsx
it('asks for the number of bars it is given', () => {
  render(<TradingChart symbol="XAUUSD" timeframe="H1" barLimit={480} />);

  expect(mockUseOhlcvFeed).toHaveBeenCalledWith('XAUUSD', 'H1', 480);
});
```

`__tests__/components/charts/mtf-stacked-charts.test.tsx`:

```tsx
it('asks each pane for its own number of bars', () => {
  render(
    <MtfStackedCharts
      symbol="XAUUSD"
      upperTimeframe="H1"
      lowerTimeframe="M15"
      upperBarLimit={180}
      lowerBarLimit={720}
    />
  );

  expect(mockUseOhlcvFeed).toHaveBeenCalledWith('XAUUSD', 'H1', 180);
  expect(mockUseOhlcvFeed).toHaveBeenCalledWith('XAUUSD', 'M15', 720);
});
```

`__tests__/components/workspace/trading-workspace.test.tsx`: add `upperBarLimit?: number` and
`lowerBarLimit?: number` to the chart stub's props and
``data-limits={`${props.upperBarLimit},${props.lowerBarLimit}`}``; in the zoom tests expect
`300,900` before a choice and `120,480` after choosing `H4 - H1`.

- [ ] **Run** those five files. Expected: the new assertions fail.
- [ ] **Implement.**
- [ ] **Run** `npx jest __tests__/lib/charts __tests__/hooks __tests__/components __tests__/app --coverage=false`.
      Expected: PASS.
- [ ] **Commit** `feat(charts): give each zoom profile its own bar counts`.

### Task A4: Documentation, verification, review, pull request

- [ ] Correct the comments that become false: `lib/charts/zoom-flag.ts` and
      `app/dev/workspace/ohlcv-stand-in.ts` (both say the route does not serve `H1`/`H4`; note that
      `ohlcv-stand-in.ts` still uses a flat `MAX_LIMIT = 1000`, which is fine for profile counts
      `180/720` and `120/480` or may be aligned to per-TF caps), and the header of
      `hooks/use-ohlcv-db-feed.ts`.
- [ ] `.env.example`: document `CHART_ZOOM_ENABLED=false` (on only when exactly `true`).
- [ ] `npx tsc --noEmit` (note: root `tsc` excludes `__tests__/**`, so also verify changed test
      files type-check cleanly), `npm run lint`,
      `npx prettier --check --end-of-line auto <changed files>`, `npm run test:ci`,
      `pnpm run build`: all pass; `.next` without `.next/cache` under 200 MB.
- [ ] Browser, `/dev/workspace`: on each profile the URLs asked carry that profile's counts, and
      the oldest candle of both panes is at about the same time; Padlock TF keeps both panes on the
      same time within the loaded history on both zoomed-out profiles (left of the oldest bar is
      the known limit `F4`); `M15 - M5` is unchanged.
- [ ] Fresh-context review of the branch diff; fix findings and rerun what they touch.
- [ ] Update section 12 of `docs/handoffs/2026-11-30-zoom-h1-h4-backend.md` (copying it back over
      the shared file), `.claude/state/current-state.md` (at most 2 entries) and
      `.claude/state/waiting-on.md`, then run `node scripts/agents/check-operating-docs.mjs` and
      `node scripts/agents/check-operating-docs.mjs --tracked-only` (heeding `current-state.md`'s
      commit-bundle link note). Both must PASS.
- [ ] If authorized by Davin after Gate G0: push and open a PR into `main` with the repository's
      template. Do not merge.

**Gate G-A:** each check above reported with its output; PR open with green checks; deviations
written down.

## 7. Phase B: test on the Vercel Preview

**Entry:** G-A, and the Preview deployment of the PR is Ready.

**Preconditions (Davin):** SQL 1 on the Preview database shows `XAUUSD M15` rows (if none, stop:
loading data is a database operation that needs his approval); a way to sign in (D5), where
`/terminal` needs a PRO account and `/free` any account. `CHART_ZOOM_ENABLED` is already set for
Preview.

Davin signs in; the Executor never enters credentials. If he signs in inside the app's browser
pane, the Executor can read the requests there; otherwise he sends screenshots.

| #   | Check              | Expected                                                                                                                                                      |
| --- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Sidebar            | Zoom with three profiles                                                                                                                                      |
| B2  | `M15 - M5`         | `M15&limit=300`, `M5&limit=900`; drawing tools, M5 Overlay and the news row (when an event is upcoming) as before                                             |
| B3  | `H1 - M15`         | `H1&limit=180`, `M15&limit=720`, both 200 with `private, no-store`; no `/api/drawings`, no `/api/market-data/channel`                                         |
| B4  | `H4 - H1`          | `H4&limit=120`, `H1&limit=480`, same conditions                                                                                                               |
| B5  | Candle values      | 3 finished `H1` and 3 finished `H4` candles equal SQL 2 run on the same database                                                                              |
| B6  | Padlock TF         | both panes start at about the same oldest time; locked, they stay on the same time within the loaded history (left of the oldest bar is the known limit `F4`) |
| B7  | Refresh            | after the next slot plus 90 s the forming candle updates and a scrolled-back view stays (only if this database receives new data; otherwise "not testable")   |
| B8  | Tiers and memory   | PRO news lines; FREE watermark and no drawing banner on view-only profiles; profile remembered after reload                                                   |
| B9  | Health             | `H4` response time recorded; no errors for the route in Vercel runtime logs                                                                                   |
| B10 | Phone width 375 px | note whether 720 bars fit; the chart library's minimum bar spacing is a known limit: report, do not fix                                                       |

Record PASS, FAIL or NOT TESTABLE for each in section 12. A FAIL returns to Phase A on the same
branch.

**Gate G-B:** Davin accepts the table.

## 8. Phase C: merge to `main`

**Entry:** G-B; PR checks green on the tested head; branch up to date with `main` (if `main` moved,
merge it in and rerun the checks).

- [ ] Davin approves this PR by its number. Never merge on green checks alone.
- [ ] `gh pr merge <number> --merge --match-head-commit <sha>` (a merge commit, as PR 556).
- [ ] CI on the merge commit passes except `Check Production Migration Status` (section 11). Do not
      apply that migration.
- [ ] Vercel Production Ready. Signed out on `www.davintrade.app`: `/` 200; `/free` and `/terminal`
      307; `/api/market-data/ohlcv?timeframe=H1` 401; `/dev/workspace` 404.
- [ ] The flag is still unset in Production: Davin, signed in, sees no Zoom menu and `M15 - M5` as
      before.

**Gate G-C:** the results above recorded.

## 9. Phase D: switch the menu on in Production

**Entry:** G-C, and both:

- Production candle freshness matches Davin's decision `D7`:
  - If `D7` requires live candles first: SQL 3 on Production, run while the market is open, shows
    the newest `M15` bar opened less than 30 minutes before. If not, stop until the Thailand
    Windows VPS Stack C collector resumes (section 11, item 1).
  - If `D7` authorizes launching with existing `market_data_v6` historical bars (same as Phase 2C):
    confirm SQL 3 matches the expected paused timestamp (`2026-11-26` or newer).
- Davin approves the flag change explicitly, at that moment.

- [ ] Add `CHART_ZOOM_ENABLED=true` to the Production environment (Davin in Vercel, or the Executor
      only if he says so).
- [ ] Redeploy the current Production deployment (a variable reaches new deployments only); wait
      for Ready.
- [ ] Davin, signed in: B1 to B8 in Production, PRO and FREE.
- [ ] Watch the route's runtime errors and response time for 30 minutes.

**Rollback:** remove the variable (or set anything but `true`) and redeploy. The menu disappears
and the charts are `M15 - M5` whatever a browser remembers. Vercel Instant Rollback also works but
takes the code back too.

**Close-out:** record in section 12, set this document's status to `done`, update
`current-state.md` and `waiting-on.md`. Follow-ups: D6 and a native read of the translations.

**Gate G-D:** Davin confirms.

## 10. Review focus

- Market shut (weekend, daily break): bars only where data exists, none empty or invented (A1).
- History shorter than asked: first bucket kept, both panes start at the same time (A1, B6).
- The newest `H1`/`H4` candle is forming: it holds closed `M15` bars only and changes every 15
  minutes (A1, B7).
- A request above the cap, or without a limit: capped, never rejected (A2).
- Every visible tab asks again every 5 minutes, and an `H4` request reads up to 3,216 rows: watch
  the response time (B9, D).

## 11. Known issues outside this task (do not fix here)

1. **Production candles paused at `2026-11-26` (`3565.93`, known cause):** the Stack C collector is
   intentionally paused pending Thailand Windows VPS provisioning (already tracked in
   `.claude/state/waiting-on.md` and `docs/architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md`,
   not an unexplained outage). Phase D rollout timing against this pause is governed by decision `D7`.
2. Drawings reload on every re-render of the charts (`mtf-stacked-charts.tsx` passes inline
   callbacks into an effect of `DrawingLayer`). Proposed task: "Stop drawings reloading on every
   chart re-render".
3. `Check Production Migration Status` fails on `main`: migration
   `20261114000000_add_trendline_context_tables` is not applied to Production. Expected.
4. Preview: Google sign-in answers `redirect_uri_mismatch`; sign-up posts to `/api/auth/register`,
   which does not exist while the auth bridge is off.
5. The new translations have had no native read; the EDT/USP/FT/SR/ZZ buttons are not wired to the
   charts.

## 12. Execution log and deviations (the Executor fills this in)

Decisions received from Davin on 2026-11-30:

- `D1`: anchor 0 (`00:00, 04:00, 08:00, 12:00, 16:00, 20:00 UTC`).
- `D2`: launch with the existing history; no backfill in this task.
- `D3`: `H1` cap 500, `H4` cap 200 (`M5` and `M15` stay 1000).
- `D5`: Preview email and password accounts, one PRO and one FREE; Davin signs in.
- `F3`: keep `H4 - H1` at 120 / 480.
- `D7`: wait for live candles (the newest `M15` bar opened less than 30 minutes before, SQL 3) from
  the Thai Windows VPS before Phase D. Phases A, B and C proceed with `CHART_ZOOM_ENABLED` unset or
  `false` in Production.

SQL 1 results, run and verified by Davin on 2026-11-30:

| Database   | rows  | oldest_open_utc     | newest_open_utc     | off_grid | h1_bars | h4_bars |
| ---------- | ----- | ------------------- | ------------------- | -------- | ------- | ------- |
| Production | 1,738 | 2026-11-01 23:00:00 | 2026-11-26 19:15:00 | 0        | 435     | 117     |
| Preview    | 1,738 | (same database)     | (same database)     | 0        | 435     | 117     |

**The Vercel Preview `DATABASE_URL` points to the same database as Production** (Davin). Phase B
therefore stays strictly read-only: no test data, no write, no migration through the Preview.
`D2` launches with these 435 `H1` and 117 `H4` bars.

**Corrected in Phase B (E17): the Preview does not use the Production database.** The "Preview" row
above was not a separate run, and the sentence above about the same database is wrong.

| Date       | Task or gate | Evidence (command, result, link)                                                                   | Outcome               |
| ---------- | ------------ | -------------------------------------------------------------------------------------------------- | --------------------- |
| 2026-11-30 | A0 workspace | worktree `.claude/worktrees/zoom-h1h4`, base `43a2caa1` = `origin/main`; commit `dbd7d8c3`         | done (see E1, E2)     |
| 2026-11-30 | A0 setup     | `pnpm install --frozen-lockfile` 0; `prisma:generate` 0; types build 0; `husky` 0                  | done (see E1)         |
| 2026-11-30 | A0 baseline  | the A0 `npx jest ... --coverage=false`: exit 0, 19/19 suites, 440/440 tests                        | PASS                  |
| 2026-11-30 | A0 section 3 | read against `43a2caa1`; `git diff 4f27276f 43a2caa1` is empty                                     | all facts confirmed   |
| 2026-11-30 | A0 lookups   | GitHub and Vercel, read-only (E4)                                                                  | match section 1       |
| 2026-11-30 | G0           | SQL 1 and `D1, D2, D3, D5, D7` sent to Davin                                                       | **waiting for Davin** |
| 2026-11-30 | G0 entry     | `git fetch` exit 0; `origin/main` still `43a2caa1`; remote has no feature branch                   | PASS                  |
| 2026-11-30 | G0           | Davin's reply: `D1, D2, D3, D5, F3` recorded above; `D7` and both SQL 1 outputs missing            | **blocked on SQL 1**  |
| 2026-11-30 | G0           | SQL 1 (`off_grid` 0) and `D7` received; `git fetch` 0, `origin/main` still `43a2caa1`              | **G0 PASSED**         |
| 2026-11-30 | A1           | new test failed (module not found), then 15/15; `4db1a8e5`                                         | done                  |
| 2026-11-30 | A2           | new and changed route tests failed, then 97/97 in 4 suites; `765377ac`                             | done                  |
| 2026-11-30 | A3           | new assertions failed, then 125 suites / 2,691 tests (A3 folders plus the route); `13f90fe4`       | done                  |
| 2026-11-30 | A4 docs      | comments and `.env.example`; `c7dca812`; test parameter types `5ddd42a7`                           | done                  |
| 2026-11-30 | A4 types     | `npx tsc --noEmit` exit 0; temporary config over the 7 changed tests: no new error (E12)           | PASS                  |
| 2026-11-30 | A4 lint      | `npm run lint` exit 0: 0 errors, 5 warnings in files this branch does not touch                    | PASS                  |
| 2026-11-30 | A4 format    | `npx prettier --check --end-of-line auto`, 23 changed files, exit 0 (`.env.example`: no parser)    | PASS                  |
| 2026-11-30 | A4 tests     | `npm run test:ci` exit 0: 655 suites passed, 6 skipped; 21,866 tests passed, 319 skipped           | PASS                  |
| 2026-11-30 | A4 build     | `pnpm run prebuild` 0, `pnpm run build` 0; `.next` without `.next/cache` 170 MB (limit 200)        | PASS                  |
| 2026-11-30 | A4 browser   | `/dev/workspace`, PRO, made-up candles (table below)                                               | PASS                  |
| 2026-11-30 | A4 review    | one fresh-context subagent: ready to merge; 0 Critical, 0 Important, 4 Minor (E15)                 | PASS                  |
| 2026-11-30 | G-A          | push exit 0, pre-push type check and 655 suites / 21,866 tests; PR 557 opened, not merged          | **waiting for Davin** |
| 2026-11-30 | G-A          | Davin accepted Gate G-A and authorized Phase B (build and review, live Preview)                    | **G-A PASSED**        |
| 2026-11-30 | B entry      | PR 557 `7a2ff668` 28/28 checks green, `CLEAN`; Preview `dpl_8eujoWydq11BLohBNCNWb4avSaNg` Ready    | PASS                  |
| 2026-11-30 | B (PRO)      | table "Phase B results" below; the Preview database holds no candles (E17)                         | **partly run**        |
| 2026-11-30 | B data       | Davin approved a candle copy into `davintrade-dev-db`; scripts prepared and tested (E21)           | **waiting for Davin** |
| 2026-12-01 | B data       | Davin ran the candle copy: `RESULT: PASS`, `M15` 1,738 and `M5` 4,874 rows added (E22)             | PASS                  |
| 2026-12-01 | B (FREE)     | Davin signed in on `/free`; checks run with real candles, table "Phase B results" below            | done                  |
| 2026-12-01 | G-B          | `B1` to `B6` and `B8` to `B10` PASS; `B7` and the PRO news lines NOT TESTABLE                      | **waiting for Davin** |
| 2026-12-01 | G-B          | Davin accepted Gate G-B and authorized Phase C: merge PR 557 and verify Production, up to G-C      | **G-B PASSED**        |
| 2026-12-01 | C entry      | `origin/main` `43a2caa1`; head `7a2ff668`, 28/28 `SUCCESS`, `CLEAN`; flag off in Production (E26)  | PASS                  |
| 2026-12-01 | C merge      | PR 557 merged `00:24:17Z`: merge commit `cbee4ab6`, parents `43a2caa1` and `7a2ff668` (E27)        | done                  |
| 2026-12-01 | C main CI    | `cbee4ab6`: 26 success, 1 expected failure; all finished by `00:37:50Z` (E28)                      | PASS                  |
| 2026-12-01 | C deploy     | Production `dpl_3MWPiM9TmM8WfNaHE1FyPza93tfd` `READY` at `00:27:05Z`                               | PASS                  |
| 2026-12-01 | C signed out | `00:38Z`: `/` 200; `/free`, `/terminal` 307; `H1` candles 401; `/dev/workspace` 404                | PASS                  |
| 2026-12-01 | C flag       | read again `00:38:28Z`, after the deploy: Preview target only, no Production entry                 | PASS                  |
| 2026-12-01 | G-C          | results recorded; the signed-in Production check by Davin is outstanding (table "Phase C results") | **waiting for Davin** |
| 2026-12-01 | C signed in  | Davin, signed in on `https://www.davintrade.app`: no Zoom menu, `M15 - M5` as before (E30)         | PASS                  |
| 2026-12-01 | G-C          | every section 8 result recorded; Davin confirmed Gate G-C                                          | **G-C PASSED**        |
| 2026-12-01 | records      | Davin authorized one documentation-only PR into `main` for the Phase B and C records (E30)         | merge needs his yes   |

Phase A pull request: https://github.com/ripper7375/trading-alerts-saas-public/pull/557 (base `main`, Auto-fix on, auto-merge off; merged in Phase C, 2026-12-01).
Its GitHub checks were still running when this was written; read them on the PR before accepting
Gate G-A.

### Execution notes and deviations

- **E1 (deviation).** The user npm config on Computer 2 has `ignore-scripts=true`, so `pnpm install`
  skipped `postinstall` and `prepare` without a message: no Prisma client, no `packages/types`
  build. Run by hand: `pnpm run prisma:generate`, `pnpm --filter @trading-alerts/types run build`,
  `pnpm exec husky`. The setting was not changed.
- **E2 (deviation, foreseen in A0).** `git worktree add` failed with `Filename too long` (two files
  under `seed-code/`). The worktree is sparse without `seed-code/` (13,386 tracked files skipped,
  none elsewhere; the two long paths are marked `skip-worktree`). The five test files that name
  `seed-code` do so only in comments.
- **E3 (deviation).** The pre-commit Prettier realigned two tables in the committed handoff
  (padding only). `git stash list` is empty after the hook.
- **E4 (lookups).** PR 556 `MERGED` at `2026-11-30T09:30:29Z`. Checks on `43a2caa1`: 21 success,
  1 failure (`Verify production database matches migration history`, expected, section 11); the
  Vercel and four Railway commit statuses are `success`. Production `dpl_2CGKMFs7Fhva4ATToDBCfsHtvMtc`
  is `READY` with the `davintrade.app` and `www` aliases. No runtime errors for
  `/api/market-data/ohlcv` in the last 24 h. No open pull request. The Computer 2 main checkout is
  `8b6a1f2a`, 0 ahead and 8 behind, 52 status entries, left untouched.
- **E5.** SQL 1 now also counts the `H1` and `H4` bars (`h1_bars`, `h4_bars`, anchor 0).
- **E6.** Only the first copy of this handoff is committed. This log and the `.claude/state` edits are
  uncommitted until Davin confirms Gate G0.
- **E7 (authorization, Davin, 2026-11-30).** On condition that Production `off_grid` is 0: Tasks A1
  to A4, feature-branch commits, push of `feat/zoom-h1-h4-candles` and a PR into `main`, one
  fresh-context review subagent. A non-zero value means ask again. Not authorized: merge, push to
  `main`, Vercel variable change or redeploy, database write or migration, dashboard change, Phase B
  to D. In A4 run `next dev --webpack` inside the worktree; do not edit the main checkout's
  `.claude/launch.json` without his yes. Reports for this stage are in English (overrides the Thai
  chat line in section 4).
- **E8.** Task A1 waited until SQL 1 arrived (same day); the E7 condition is met and A1 to A4 are
  authorized.
- **E9 (SQL against model).** SQL 1 matches finding F2 exactly: 1,738 rows, 435 `H1`, 117 `H4`.
- **Not verified at G0:** signed-out and signed-in pages; Vercel variables (not read).
- **E10 (ruling).** The Executor's ledger is the git-ignored `.claude/state/active-tasks.md`; the
  skill's `.superpowers/` workspace was not used (outside the allowed paths).
- **E11 (tests beyond the plan).** `limit <= 0` and unchanged input in the aggregation; `M5`/`M15`
  caps and the full derived query in the route; a given count equal to the timeframe's own does not
  reload (this test fails when the hook keys on the raw `limit`); the facade hands the count on; a
  changed count refits the chart; no profile asks above the route's cap.
- **E12 (test types).** The root `tsc` excludes tests. A temporary config over the changed test files
  (removed afterwards) reports 38 errors, all present in the `43a2caa1` versions too (41 there),
  mostly from the unresolved `@jest/globals` types. One new error from a table test was fixed
  (`5ddd42a7`), which also removed 3 old ones.
- **E13.** `next build` and `next dev` rewrote `next-env.d.ts`; restored. `prebuild` ran twice (once
  explicitly because of `ignore-scripts=true`, once by pnpm): harmless.
- **E14.** Browser check: `npx next dev --webpack -p 3100` started in the worktree (not
  `preview_start`), then stopped with its processes. No `launch.json` was edited.
- **E15 (review, deferred Minor items; none fixed).** (1) `app/terminal/terminal-workspace.tsx`
  still says `CHART_ZOOM_ENABLED` is "set nowhere" (it is set for Preview; the file is outside Phase
  A). (2) The `/dev/workspace` stand-in serves closed bars only, so it cannot cover B7. (3)
  `OhlcvQuery.timeframe` is typed `string` rather than the route's timeframe union. (4) `H1`/`H4`
  change every 15 minutes but are asked every 5; watch the `H4` response time (B9, Phase D). The
  reviewer's set-aside items follow D1 to D3, F3, the accepted limits F2/F4, the existing schema, or
  paths that never receive `H1`/`H4`; they stand.
- **E16 (for Phase B).** `lib/db/prisma.ts` and `lib/db/market-prisma.ts` both connect with
  `DATABASE_URL`, so Preview sign-in uses Production accounts and **writes there**: `startSession`
  (`lib/auth/user-active.ts`) creates one `UserSession` row per sign-in. "Read-only" in Phase B
  can only mean no test data, no new accounts without Davin's approval, no drawings and no alerts.
- **E17 (Phase B; live evidence over the plan).** The Preview's `DATABASE_URL` is not the Production
  database. Signed in, the Preview answered 200 with `bars_received` 0 for `M15`, `M5`, `H1` and
  `H4`, while Davin's SQL 2 (below) returns rows; `/api/market/economic-events` returned no event.
  Vercel holds separate `DATABASE_URL` entries for Production, Preview and Development (names and
  dates read, no values). `.claude/architecture/database-traps.md` (verified 2026-11-28) records that
  the Preview points to `davintrade-dev-db`. The Executor queried no database; SQL 1 on
  `davintrade-dev-db` would confirm it directly. The section 7 precondition applies ("if none, stop:
  loading data is a database operation that needs his approval").
- **E18 (writes on sign-in; E16 under-counted).** `/terminal` and `/free` also call
  `POST /api/auth/track-login` after a sign-in and on a later full load more than 30 s after the
  last: a `LoginHistory` row, the account's last login IP and device fingerprint, a saved language if
  the account has none, and for a new device a `SecurityAlert` row and a new-device email. Davin
  accepted these before signing in (worded as Production; per E17 they went to the Preview's
  database). PRO session: one sign-in and one reload. The only non-GET requests in the browser pane
  were the sign-in and the two `track-login` calls.
- **E19 (Vercel runtime logs, read 13:42Z, 30-minute window; the plan keeps 1 hour).** Error lines on
  this deployment: `/api/chart/download` "R2 not configured" and one refused new-device email
  (Resend testing mode, 403), so that email was not delivered. No error or warning line for
  `/api/market-data/ohlcv`.
- **E20 (outside this task, not fixed).** (1) `sendNewDeviceAlert` stores `emailSent: true` before it
  sends, and a refused send leaves it so. (2) At 1440 x 900 with both side panels open the
  `M15 - M5` top bar overflows: the M5 Overlay button lies right of the visible bar and needs a
  horizontal scroll (the scrollbar is hidden). (3) On the Preview the realtime client tries a
  `localhost` socket address, which the content security policy blocks.
- **E21 (candle copy; approved by Davin 2026-11-30, run by Davin only).** Scope: `XAUUSD` `M15` and
  `M5` rows of `market_data_v6`, `<PROD_DB>` (read-only sessions) into `davintrade-dev-db`
  (`<STAGING_DB>`), all 106 columns named, `ON CONFLICT DO NOTHING`, one transaction, a temporary
  staging table, no schema change. Files (shared folder, never committed):
  `davintrade-zoom-bird-eye-view-only/candle-copy/` — `copy-candles.ps1` (SHA-256 `997e20f69cd790f5`),
  `0-check.sql` (`34365d6b7c4ede75`), `1-export.sql` (`35c72cbe0a40dd94`), `2-import.sql`
  (`6709bafe0adecacb`), `3-summary.sql` (`218d9a0917fc4e12`). The URLs are typed at hidden prompts and
  masked in the output. Tested on a throwaway PostgreSQL 18 cluster built from all repository
  migrations with made-up rows (removed afterwards): check only; swapped URLs, same database, wrong
  confirmation word, wrong password, missing column and a failing insert write nothing; import adds
  200 `M15` and 300 `M5` rows with equal checksums; a rerun adds 0; altered target rows are kept and
  reported; the source session refuses writes. Not run against any real database when this was written; see E22.
- **E22 (candle copy run; Davin, 2026-12-01; his pasted output).** Preflight: 106 columns on both,
  same types, target unique key present; source `XAUUSD` `M15` 1,738 and `M5` 4,874, target 0 and 0.
  Added `M15` 1,738 and `M5` 4,874. Source and target are equal: `M15` timestamps 1793574000 to
  1795720500, volume 3,599,147, checksum `c33fc915bdbfa0fccadd64fdef69c99f`; `M5` 1793679300 to
  1795720800, volume 3,380,104, checksum `8695117ac2d9ef365b1021acd717c4ed`; 435 `H1` and 117 `H4`
  bars. `RESULT: PASS`. The Executor queried no database.
- **E23 (writes in the FREE session).** The pane's only non-GET requests were the sign-in and two
  `track-login` calls (after the sign-in and after the Executor's one reload for `B8`), accepted by
  Davin. The new-device e-mail was refused (Resend testing mode, 403, `00:00:49Z`). No drawing,
  alert, preference or intake write was requested. The Executor also sent 42 `GET` reads of the
  candle route for `B5` and `B9`. Padlock TF is page state; the stored zoom profile was left at
  `M15 - M5`; the pane size was reset.
- **E24 (method).** Candle counts and visible ranges were read from the two charts' time scales by a
  read-only script; the charts were moved with the mouse wheel (the pane's synthetic drag did not
  move them; no real mouse drag was tried). Ranges were read at 1440 x 900 after a profile switch or
  reload. `B10`: the pane was resized to 375 x 812 without a reload (so no phone user agent and no
  extra login write), then the profile was switched.
- **E25 (observed, outside the checks, not fixed).** A pane keeps its bar spacing when the window is
  resized: after widening from 375 px to 1440 px the `H1` pane drew its 180 bars in about the right
  sixth until the profile was switched. Whether this predates the branch was not checked. At 375 px
  the three columns stay.
- **E26 (Phase C, flag, read-only, before the merge).** The Vercel project's variable list (values not
  decrypted) holds `CHART_ZOOM_ENABLED` once, for the `preview` target only; no `production` entry;
  hidden Production variables: 0; shared variables linked to the project: 0; `vercel.json` sets none;
  the only tracked env files are examples. The flag is therefore unset in Production.
- **E27 (deviation).** `gh pr merge 557 --merge --match-head-commit 7a2ff668` exit 1: GitHub rejects a
  short SHA there (`Could not coerce value "7a2ff668" to GitObjectID`) and nothing was merged. The same
  command with the same commit's full SHA `7a2ff668beda57a2068ff1965b3616869e9eacff` exit 0. The tree of
  merge commit `cbee4ab6889f9c91423e413ed040b4e91b1643ae` equals the tested head's tree. The command
  asked for no branch deletion, but GitHub deleted the remote branch at `00:24:20Z`: the repository has
  `delete_branch_on_merge` on (read 2026-12-01; an earlier version of this note said the branch was not
  deleted). The local branch remains at `7a2ff668`.
- **E28 (expected failure).** The one failed check is `Verify production database matches migration
history` (run `46544925307`): of 42 migrations, only `20261114000000_add_trendline_context_tables`
  is not applied to Production (section 11.3). It was not applied. That workflow reads the Production
  database on every push to `main`; the Executor queried no database and wrote none.
- **E29 (Phase C side effects and limits).** The merge created one Vercel Production deployment (from
  Git; no manual redeploy). The four Railway commit statuses on `cbee4ab6` read "No deployment needed -
  watched paths not modified". No Vercel variable was changed. The Executor did not sign in on
  Production; its requests there were six signed-out `GET`s.
- **E30 (Gate G-C and the records PR; Davin, 2026-12-01).** Davin reported his signed-in check of
  `https://www.davintrade.app`: no Zoom menu is shown and `M15 - M5` behaves as before. Gate G-C
  passed. He authorized: this record, the `.claude/state` updates, the shared copy, branch
  `docs/zoom-h1-h4-phase-b-c` from `origin/main`, commit, push and one documentation-only PR into
  `main`. Not authorized: merging that PR, a push to `main`, product or test code, a Vercel variable
  change or manual redeploy, a database write or migration, Phase D. `git fetch` exit 0 and
  `origin/main` still `cbee4ab6`, whose tree equals that of `7a2ff668`, so the uncommitted documents
  moved to the new branch unchanged. The status line and the section 0 status column were brought up
  to date with the same record.
- **E31 (Phase D is blocked by `D7`).** All of these are needed first: the Thai Windows VPS collector
  resumes; SQL 3 on Production, run while the market is open, shows the newest `M15` bar opened less
  than 30 minutes before; Davin gives an explicit yes for Phase D at that time.

### Phase B results (Vercel Preview of `7a2ff668`, 1440 x 900, UI language `th`)

`PRO`: 2026-11-30, before the Preview database held candles. `FREE`: 2026-12-01, with the copied
candles (E22).

| #   | Result       | Evidence                                                                                                                                                                                                                                                                                                                                                                         |
| --- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | PASS         | `PRO` and `FREE`: Zoom lists `M15 - M5`, `H1 - M15`, `H4 - H1`; the one on screen has the check mark                                                                                                                                                                                                                                                                             |
| B2  | PASS         | `PRO`: `M15&limit=300`, `M5&limit=900`, 200, `private, no-store`; drawings requested; drawing toolbar and M5 Overlay button present (E20), not clicked. `FREE`: 300 `M15` and 900 `M5` candles drawn. News row: not testable (no event)                                                                                                                                          |
| B3  | PASS         | `H1&limit=180`, `M15&limit=720`, 200, `private, no-store`; no `/api/drawings` or channel request; `(View-Only)` labels; no drawing tools or M5 Overlay (both tiers). 180 and 720 candles drawn                                                                                                                                                                                   |
| B4  | PASS         | `H4&limit=120`, `H1&limit=480`, same conditions. 117 `H4` and 435 `H1` candles drawn (the whole history)                                                                                                                                                                                                                                                                         |
| B5  | PASS         | the 6 `H1` and 6 `H4` rows of SQL 2 below equal the route's answers on open, high, low, close and volume (12 of 12). SQL 2 was not run on `davintrade-dev-db`; its range matches Production, and the Preview's `M15` rows are a checksum-equal copy of Production's (E22)                                                                                                        |
| B6  | PASS         | oldest candle upper / lower: `M15 - M5` `11-23 13:30` / `13:25`; `H1 - M15` `11-17 01:00` / `00:30`; `H4 - H1` `11-01 20:00` / `23:00` (both hold the whole history, so `F3` does not show). Locked, led from either pane: visible ranges equal or apart by less than one upper-pane candle (at most 5 min, 45 min, 3 h). Left of the oldest bar the panes go out of step (`F4`) |
| B7  | NOT TESTABLE | no new candle since `2026-11-26`. `PRO` run: a scheduled re-request left at `13:41:30.005Z`                                                                                                                                                                                                                                                                                      |
| B8  | PASS         | `FREE`: watermark with symbol and timeframe on both panes of all three profiles; no drawing banner on `H1 - M15` and `H4 - H1` (shown on `M15 - M5`, as expected); after a reload `H4 - H1` returned with its two candle requests and no drawing or channel request. `PRO`: the profile survived a reload. `PRO` news lines: NOT TESTABLE (no event)                             |
| B9  | PASS         | `H4&limit=120`: 586 ms on page load, 556 to 589 ms in 5 repeats; `H4&limit=200`: 568 to 626 ms (each reads all 1,738 `M15` rows); all timed candle reads 200, 539 to 835 ms, measured in the browser. Runtime logs `23:42Z` to `00:12Z`: no error or warning line for `/api/market-data/ohlcv`; the only error line is the refused e-mail (E23)                                  |
| B10 | PASS         | recorded: 720 bars do **not** fit. At 375 x 812 each plot is 98 px; the `M15` pane of `H1 - M15` is at the library's minimum spacing (0.5) and shows 196 of 720 (`11-24 16:30` to `11-26 19:15`); the `H1` pane shows all 180. No horizontal page scroll. Known limit, not fixed                                                                                                 |

- **Not verified in Phase B:** the forming candle and its refresh, news lines, drawn candles on a
  `PRO` account, a real phone or a page load at 375 px, a touch or mouse drag.

### Phase C results (Production, merge commit `cbee4ab6889f9c91423e413ed040b4e91b1643ae`, 2026-12-01)

| Check                                     | Result | Evidence                                                                                                                                                                                                                        |
| ----------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI on the merge commit                    | PASS   | 8 workflow runs: 7 success, 1 failure. 22 check runs and 5 commit statuses: 26 success, 1 failure (E28), the same counts as on `43a2caa1` (E4)                                                                                  |
| Vercel Production                         | PASS   | `dpl_3MWPiM9TmM8WfNaHE1FyPza93tfd`, `READY` at `00:27:05Z`, commit `cbee4ab6`, aliases `www.davintrade.app` and `davintrade.app`, no alias error. Previous: `dpl_2CGKMFs7Fhva4ATToDBCfsHtvMtc` (`43a2caa1`, rollback candidate) |
| `GET /`                                   | PASS   | 200                                                                                                                                                                                                                             |
| `GET /free`, `GET /terminal`              | PASS   | 307 and 307, to `/login?callbackUrl=%2Ffree` and `%2Fterminal`                                                                                                                                                                  |
| `GET /api/market-data/ohlcv?timeframe=H1` | PASS   | 401, `private, no-store` (`H4`, extra: the same)                                                                                                                                                                                |
| `GET /dev/workspace`                      | PASS   | 404                                                                                                                                                                                                                             |
| `CHART_ZOOM_ENABLED`                      | PASS   | one entry, `preview` only, last updated `2026-11-30T05:16:11Z`; no Production entry before the merge (E26) or after the deploy (58 entries, 0 hidden)                                                                           |
| Runtime logs                              | PASS   | no `error` or `fatal` line for the new deployment up to `00:38:28Z`                                                                                                                                                             |
| Operating documents                       | PASS   | after the Phase C updates: `check-operating-docs.mjs` 53 documents PASS (exit 0); `--tracked-only` 52 PASS (exit 0)                                                                                                             |
| Davin signed in (section 8)               | PASS   | Davin's report, 2026-12-01, on `https://www.davintrade.app`: no Zoom menu is shown and `M15 - M5` behaves as before                                                                                                             |

- **Not verified in Phase C:** the Executor saw no signed-in Production page or candle answer (the
  signed-in result is Davin's report, which names neither the page nor the account tier), and candle
  freshness was not measured (SQL 3 not run). The flag hides the menu only: the route does not read
  it, so signed-in requests for `H1` and `H4` are served by this deployment.

### SQL 2 results from Davin (2026-11-30)

His message did not name the database; the range matches Production's SQL 1. The `H4` `16:00` row
equals the aggregate of the `H1` rows `16:00` to `19:00` (OHLC, volume 13,188, 14 `M15` rows). That
checks the SQL against itself, not the route.

| Timeframe | open_utc         | open    | high    | low     | close   | volume | m15_rows |
| --------- | ---------------- | ------- | ------- | ------- | ------- | ------ | -------- |
| H1        | 2026-11-26 19:00 | 3568.26 | 3568.39 | 3565.9  | 3565.93 | 495    | 2        |
| H1        | 2026-11-26 18:00 | 3567.49 | 3569.97 | 3565.37 | 3568.27 | 1621   | 4        |
| H1        | 2026-11-26 17:00 | 3571.93 | 3572.57 | 3565.14 | 3567.47 | 4253   | 4        |
| H1        | 2026-11-26 16:00 | 3573.45 | 3578.09 | 3569.57 | 3572.04 | 6819   | 4        |
| H1        | 2026-11-26 15:00 | 3581.68 | 3581.72 | 3569.17 | 3573.45 | 8021   | 4        |
| H1        | 2026-11-26 14:00 | 3571.7  | 3586.3  | 3568.55 | 3581.7  | 9335   | 4        |
| H4        | 2026-11-26 16:00 | 3573.45 | 3578.09 | 3565.14 | 3565.93 | 13188  | 14       |
| H4        | 2026-11-26 12:00 | 3567.05 | 3586.3  | 3562.84 | 3573.45 | 34182  | 16       |
| H4        | 2026-11-26 08:00 | 3564.88 | 3577.08 | 3552.14 | 3567.05 | 29956  | 16       |
| H4        | 2026-11-26 04:00 | 3575.27 | 3605.08 | 3561.46 | 3564.92 | 33305  | 16       |
| H4        | 2026-11-26 00:00 | 3576.35 | 3607.12 | 3551.14 | 3575.26 | 39589  | 16       |
| H4        | 2026-11-25 20:00 | 3546.36 | 3589.98 | 3544.4  | 3576.42 | 25191  | 12       |

- **Not verified at the end of Phase A:** signed-in pages; real database rows (the browser check used made-up candles); the
  Vercel Preview; the forming `H1`/`H4` candle and its refresh; the FREE tier and a 375 px width in
  this session's browser check.

### A4 browser check (`/dev/workspace`, 1440 x 900, 2026-11-30)

| Profile    | Candle requests (bars received) | Oldest candle, upper / lower  | Padlock TF inside the loaded history              |
| ---------- | ------------------------------- | ----------------------------- | ------------------------------------------------- |
| `M15 - M5` | `M15&limit=300`, `M5&limit=900` | `11-27 09:30` / `11-27 09:30` | same visible range (driven from the upper pane)   |
| `H1 - M15` | `H1&limit=180`, `M15&limit=720` | `11-23 00:00` / `11-23 00:30` | upper pane drives: same; lower: within 1 `H1` bar |
| `H4 - H1`  | `H4&limit=120`, `H1&limit=480`  | `11-10 12:00` / `11-10 12:00` | upper pane drives: same; lower: within 1 `H4` bar |

- `M15 - M5`: drawing toolbar and M5 Overlay present, drawings requested for `M15` and `M5`.
- Zoomed-out profiles: `TF Profile` and `(View-Only)` labels, no M5 Overlay; after the switch no
  `/api/drawings` or channel request.
- Left of the oldest bar the panes go out of step, as the known limit `F4` says.
- Each candle URL appeared twice on the development server. The console showed 401 answers of the
  signed-out preview; no other message was seen.

### Findings at Gate G0 (live code and evidence over the plan)

- **F1 (`D1`).** The broker clock is UTC+2 in winter and UTC+3 in US summer time
  (`export_collector_validator_v2.py` "MARKET HOURS"; `currency_gold_index_engine.py`
  `eightcap_utc_offset_hours`), and stored times are UTC. With anchor 0, `H4` candles differ from MT5
  `H4` all year (MT5 opens at 22:00, 02:00 and so on in winter; 21:00, 01:00 and so on in summer).
  No single constant matches MT5 in both seasons, so "Undo: one constant" holds for half the year
  only. `H1` matches MT5 all year.
- **F2 (`D2`).** A winter market-hours model that reproduces the recorded 1,738 `M15` rows
  (`2026-11-01 23:00Z` to `2026-11-26 19:15Z`) exactly gives 435 `H1` bars and **117** `H4` bars, not
  "about 109": partial buckets count as bars. SQL 1 will confirm.
- **F3 (`A3`, `B6`).** Once the history is longer than the request, the 480 `H1` bars start about
  1.5 days before the 120 `H4` bars (model: `10-29 00:00Z` against `10-30 12:00Z`; the `H4` window
  holds 445 `H1` bars), because the daily halt leaves partial `H4` buckets. `H1 - M15` matches within
  30 minutes. Not visible while history is shorter than the request. Recommendation: keep `120/480`
  (the lower pane never runs out first) and expect the difference in `B6`; the alternative is
  `H4` 130 bars (reads 2,096 rows).
- **F4 (section 11.1).** `waiting-on.md` tracked the Thai Windows VPS gate and "Candlesticks
  RESOLVED 2026-11-29", but had no entry saying the candle feed has stood still since `2026-11-26`.
  The OHLCV architecture document records the data range and the VPS destroyed on `2026-11-27`.
  The pause is now in the Zoom entry of `waiting-on.md`.
- **F5.** The Gate G0 line lists `D1, D2, D3, D7`; Task A0 and Davin's prompt also include `D5`.
  `D5` is treated as part of G0.
- **F6 (older plan).** Its `H1` cap of 400 contradicts its own 480-bar request (`D3`). Its `Q4-A`
  (interactive `M15` in `H1 - M15`) is superseded: live code makes both panes view-only. It also
  lists `lib/active-indicator/sources.ts` among the `M5`/`M15` files (unchanged, out of scope).
- **F7 (`D5`).** `app/api/auth/register` does not exist (confirms 11.4). A password sign-in refuses an
  inactive account or one without `emailVerified`. If `TURNSTILE_SECRET_KEY` is set for Preview,
  Turnstile must also accept the preview host name (the variable was not read).

## Appendix: read-only SQL

Davin runs these and pastes the results. Never paste a connection string.

SQL 1, depth and time grid:

```sql
SELECT COUNT(*) AS rows,
       to_timestamp(MIN("timestamp")) AT TIME ZONE 'UTC' AS oldest_open_utc,
       to_timestamp(MAX("timestamp")) AT TIME ZONE 'UTC' AS newest_open_utc,
       COUNT(*) FILTER (WHERE "timestamp" % 900 <> 0) AS off_grid,
       COUNT(DISTINCT "timestamp" / 3600) AS h1_bars,
       COUNT(DISTINCT "timestamp" / 14400) AS h4_bars
FROM market_data_v6
WHERE symbol = 'XAUUSD' AND timeframe = 'M15';
```

SQL 2, candle cross-check for `H1` (replace both `3600` with `14400` for `H4`, assuming `D1` anchor 0). The newest row is
usually still forming:

```sql
SELECT ("timestamp" / 3600) * 3600 AS time,
       to_timestamp(("timestamp" / 3600) * 3600) AT TIME ZONE 'UTC' AS open_utc,
       (array_agg(open ORDER BY "timestamp"))[1] AS open,
       MAX(high) AS high,
       MIN(low) AS low,
       (array_agg(close ORDER BY "timestamp" DESC))[1] AS close,
       SUM(volume) AS volume,
       COUNT(*) AS m15_rows
FROM market_data_v6
WHERE symbol = 'XAUUSD' AND timeframe = 'M15'
GROUP BY 1, 2
ORDER BY 1 DESC
LIMIT 6;
```

SQL 3, freshness:

```sql
SELECT now() AT TIME ZONE 'UTC' AS asked_at_utc,
       to_timestamp(MAX("timestamp")) AT TIME ZONE 'UTC' AS newest_open_utc
FROM market_data_v6
WHERE symbol = 'XAUUSD' AND timeframe = 'M15';
```
