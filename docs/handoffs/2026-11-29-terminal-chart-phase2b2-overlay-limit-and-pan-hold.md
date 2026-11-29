# Handoff: 2026-11-29-terminal-chart-phase2b2-overlay-limit-and-pan-hold / Phase 2B.2

Date: 2026-11-29, Asia/Bangkok
From / to: Claude Code (Executor) to Davin (Owner) and Antigravity (Advisor, Exit Gate review)
Task / order: [Architecture and plan](../architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md) §5 Phase 2B /
2B.1 follow-up; Davin's authorization of 2026-11-29 (fix F1 and F3 only; F2 and F4 stay known limits; no commit,
push, merge or deploy). Evidence for F1 to F4: [Phase 2B.1 handoff](2026-11-29-terminal-chart-phase2b1-m5-limit.md).
Phase/session: Phase 2B.2 (ad-hoc)
Source: `D:\SaaS Project\trading-alerts-saas-public`, branch `main`, base and head
`6827b0e5027a5e907970621167229e09ea8d9a87` (nothing committed)
Uncommitted review snapshot (SHA-256):

- `components/charts/mtf/useMtfOverlay.ts`: `a14e62b08fcbadc1db4b10b55b0ab4f831b29c6a9db27a9bdcd26dec3a288dd0`
- `components/charts/trading-chart.tsx`: `ac4f27e01ebed2dc19ab990df893e21788833d4cb09b0a876e828630b1c6ae88`
- `lib/charts/hold-chart-view.ts`: `8a2025ebda249915d27536ec873ec68d4260a328deb1b303a336bc80694e8dd8`
- `__tests__/components/charts/use-mtf-overlay.test.tsx`: `27bfe7a2f1632bd6bdf8ea330197cf85fd96d7d4ae9fd8cbe30acdf651f79ebb`
- `__tests__/components/charts/trading-chart.test.tsx`: `03a1a2c2ae2506c3c190cad15ddb8fdcb040bce33fd9d5faf8d04f360bff3474`

Status: built and verified; awaiting Davin + Antigravity.

## Needs from Davin

**Phase 2B Exit Gate decision.** One thing to weigh before it: 3 of the 24 stress cases still move, all of them a
**locked** view that contains the **oldest bar**. Only the M5 pane moves (16.75 px per refresh). That is F4
(`linkTimeScales`, out of scope). It also happens with the overlay off. The Executor's recommendation is to accept it
as part of F4.

A second limit shows only if the channel is **shorter** than the candle history (not so when all of the newest 900 M5
rows carry channel values): see "Short channel" below.

## Changed and verified

| Path                                                                                   | Change                                                                                                                 |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [useMtfOverlay.ts](../../components/charts/mtf/useMtfOverlay.ts)                       | F1: asks `&limit=${ohlcvFeedLimit(sourceTimeframe)}` (M5 900). F3: both its `setData` paths go through the new helper. |
| [hold-chart-view.ts](../../lib/charts/hold-chart-view.ts) (new)                        | `updateHoldingView(chart, update)`: keeps a scrolled-back view on the same UTC time across data changes.               |
| [trading-chart.tsx](../../components/charts/trading-chart.tsx)                         | Its own pan-hold is replaced by the helper (`newestBarRef` removed). First bars of a symbol/timeframe are not held.    |
| [use-mtf-overlay.test.tsx](../../__tests__/components/charts/use-mtf-overlay.test.tsx) | `limit=900` (M5) and `limit=300` (M15) assertions; 18 tests on real `lightweight-charts` for the refresh cases.        |
| [trading-chart.test.tsx](../../__tests__/components/charts/trading-chart.test.tsx)     | Time-scale mock extended; one test for a second answer that lands before the next frame.                               |
| This file                                                                              | New.                                                                                                                   |

### F3 root cause (read from `lightweight-charts` 5.2.0)

- Every public time-scale write (`setVisibleLogicalRange`, `setVisibleRange`, `scrollToPosition`, `rightOffset`) is
  queued and applied on the **next frame**, as slot numbers.
- `setData` renumbers slots **at once**.
- So (a): a range queued by the candle pan-hold was stale when the overlay's `setData` landed before that frame.
- And (b): the overlay's own update had no pan-hold. It matters when the channel **starts inside** the candle history,
  because dropping its oldest points then removes slots to the right of an older view. With a channel covering the
  whole history the library keeps the view by itself when only the channel changes.

### The fix

The helper reads the view before a change as (newest time on screen, offset from it, width in slots), and writes it
back in the new slot numbers. Until that write is painted it keeps the remembered view per chart and does **not**
read the chart again, so any number of updates before a frame (the other feed, a hidden tab) end on the same view.
It writes nothing when the chart kept the view by itself, and leaves a view that shows the newest point to follow.

### Verification

Cwd "repo" is the repository root; "harness" is `harness/` in the session scratchpad.

| Command                                                                                                                                                          | Cwd     | Exit      | Pass/fail/skip    | Evidence / limitation                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| `npx jest .../use-mtf-overlay.test.tsx` with a do-nothing helper (before the fix)                                                                                | repo    | piped     | 4 fail, 35 pass   | 3 URL assertions and the indicator change. Short-channel cases added next                       |
| Same, `-t "real chart"`, after adding the short-channel cases                                                                                                    | repo    | piped     | 5 fail, 13 pass   | Expected failures (cause (b)); 27 skipped                                                       |
| Mutation: remembered view disabled in the helper, then restored                                                                                                  | repo    | piped     | 4 fail, 81 pass   | The 4 are the before-the-next-frame tests (cause (a))                                           |
| `npx tsc --noEmit`                                                                                                                                               | repo    | 0         | pass              | After the last edit                                                                             |
| `npx tsc -p <scratchpad>/typecheck/tsconfig.json` (changed sources and tests)                                                                                    | repo    | 2         | 11 errors         | All on test lines that predate this session; none in sources or added lines                     |
| `npm run lint`                                                                                                                                                   | repo    | 0         | pass              | 0 errors, 5 warnings, none in changed files                                                     |
| `npx jest __tests__/hooks/use-ohlcv-db-feed.test.ts __tests__/components/charts __tests__/components/workspace/trading-workspace-chat.test.tsx --coverage=false` | repo    | 0         | 310 pass, 0 fail  | 13 suites, after the last edit                                                                  |
| `npx prettier --check --end-of-line auto` on the 5 changed TS/TSX files                                                                                          | repo    | 0         | pass              | First run exit 1 (one import in the overlay test), formatted before the above                   |
| `node run.js` ×3                                                                                                                                                 | harness | 0, 0, 0   | 75 pass, 0 fail   | Includes channel asked once with `limit=900`                                                    |
| `node straddle.js` (F1)                                                                                                                                          | harness | 0         | measurements      | Table below                                                                                     |
| `node f3.js` on the **unchanged** code, 3 repeats, unlocked                                                                                                      | harness | 1         | 6 of 36 runs held | 30 jumps (10 or 30 min)                                                                         |
| `node f3.js`, 10 repeats, 24 cases                                                                                                                               | harness | 1         | 21 cases, 3 fail  | 210 of 240 runs held; table below                                                               |
| `node f3-short.js` (300-point channel), 10 repeats                                                                                                               | harness | 1         | 12 pass, 6 fail   | 120 of 180 runs held; see "Short channel"                                                       |
| After the last edit (two comments): `tsc`, lint, Jest, Prettier as above; `node run.js`, `straddle.js`, `f3.js` ×2 repeats                                       | both    | 0 (f3: 1) | same results      | Minified helper identical before and after; `f3.js` 42 of 48, same 3 cases                      |
| `node f3-off.js` (overlay off control), 3 repeats                                                                                                                | harness | 1         | 5 pass, 3 fail    | Same M5-only shift (16.45 px); its labels wrongly say "overlay ON"                              |
| `node padlock.js` ×2                                                                                                                                             | harness | 1, 1      | 69 pass, 19 fail  | Was 64/24. All 19 are views reaching the oldest bar (F4). One run also hit my 200 s limit (124) |
| `node diag.js`                                                                                                                                                   | harness | 0         | 27 pass           |                                                                                                 |
| `node perf.js`                                                                                                                                                   | harness | 0         | measurements      | Table below                                                                                     |
| SHA-256 of all dirty and untracked files before and after; `git diff --stat`; `git status -s`                                                                    | repo    | 0         | boundary held     | See Unconfirmed / found                                                                         |

`npm run test:ci` and `npm run build` were not run (Phase 2C).

### Browser evidence

Headless Chromium 143.0.7499.4, UTC, 1280x800. Real chart components, feed hooks, `linkTimeScales` and
`lightweight-charts`, with the production CSP. 900 M5 candles, 900 M5 channel points, 300 M15 candles. No page error,
CSP violation or WebSocket.

**F1: locked, overlay ON, largest gap between panes**

| Locked view (hours back)    | 2B.1 (300 points) | Now (900 points) | Overlay OFF now |
| --------------------------- | ----------------- | ---------------- | --------------- |
| default                     | 0 px              | 0 px             | 1.3 px          |
| 40 to 10                    | 300 px            | 0 px             | 3.3 px          |
| 30 to 20                    | 298 px            | 0 px             | 9.7 px          |
| 60 to 0                     | 319 px            | 0 px             | 1.7 px          |
| 74 to 0                     | 323 px            | 0 px             | 1.4 px          |
| Wheel zoom-out from default | 220 px            | 1.9 px           | 219 px (F4)     |

**F3: one refresh, overlay ON, 10 repeats per cell.** Movement is read inside each chart paint, for a mid-view candle
and the right-most candle on screen of both panes. "Candles first" delays the channel 500 ms; "overlay first" delays
the candles 500 ms.

| View                       | Unlocked (normal / candles first / overlay first) | Locked (same order)       |
| -------------------------- | ------------------------------------------------- | ------------------------- |
| about 30 h back            | 0 / 0 / 0 of 10 jumps                             | 0 / 0 / 0                 |
| about 52 h back            | 0 / 0 / 0                                         | 0 / 0 / 0                 |
| near the oldest end (73 h) | 0 / 0 / 0                                         | 0 / 0 / 0                 |
| containing the oldest bar  | 0 / 0 / 0                                         | **10 / 10 / 10** (M5, F4) |

In the 210 held runs no painted frame moved either. In the 30 failing runs the M15 pane never moved in any paint; the
M5 pane ends 16.75 px off at mid-view (0.15 px at the right edge). The refresh removes the bar at the M15 view's left
edge, and `linkTimeScales` copies a time range, which cannot carry the empty space left behind.

**Short channel (300 points, 25 h), overlay ON, 10 repeats per cell.** This is the setup in which cause (b) can occur;
the 900-point table above does not exercise it.

| View                                          | Unlocked               | Locked                                               |
| --------------------------------------------- | ---------------------- | ---------------------------------------------------- |
| about 30 h back (straddles the channel start) | **10 / 10 / 10** jumps | **10 / 10 / 10**                                     |
| about 52 h back (older than the channel)      | 0 / 0 / 0              | 0 / 0 / 0 at the end; one moved M5 frame (see below) |
| near the oldest end (older than the channel)  | 0 / 0 / 0              | 0 / 0 / 0 at the end; one moved M5 frame (see below) |

- **Straddling view:** the right edge holds, a mid-view M15 bar moves 42 px (locked: M5 also 24 px). The candle that
  leaves the channel goes from three slots to one **inside** the view, so no zoom and scroll can keep both sides.
  Making the M15 axis uniform (whitespace points) would be a different change. The unit test for this view watches a
  bar right of the channel start, so it does not show the left side moving.
- **Locked, older than the channel:** the M5 pane painted one moved frame (49 to 58 px) in 22 of the 60 runs, then
  corrected itself; the M15 pane never moved. Not seen with the overlay off (15 runs) or with 900 points. Likely
  cause, not confirmed: the padlock copies the M15 range read between `setData` and the queued write.

**Payload of one channel answer** (route's response shape, sizes computed with Node `zlib`, invented values)

| Points | Values         | Raw      | gzip     | Brotli   |
| ------ | -------------- | -------- | -------- | -------- |
| 300    | 2 decimals     | 19,786 B | 3,883 B  | 2,352 B  |
| 900    | 2 decimals     | 59,170 B | 11,202 B | 6,379 B  |
| 300    | full precision | 28,261 B | 7,455 B  | 5,234 B  |
| 900    | full precision | 84,612 B | 22,092 B | 14,128 B |

**Browser cost of one channel refresh** (median of 30, p95 in brackets, this PC)

| CPU       | Points | JSON parse | 3 line `setData` | `setData` to painted frame |
| --------- | ------ | ---------- | ---------------- | -------------------------- |
| normal    | 300    | 0.1 ms     | 2.6 ms (3.8)     | 21.2 ms (22.8)             |
| normal    | 900    | 0.4 ms     | 4.7 ms (6.7)     | 21.8 ms (23.5)             |
| 4x slower | 300    | 0.6 ms     | 13.2 ms (19.1)   | 40.5 ms (48.6)             |
| 4x slower | 900    | 1.7 ms     | 24.8 ms (39.2)   | 52.0 ms (81.0)             |

Not measured: network time, the database read of 900 rows, and the production compression.

## Review findings

- **Limit of the fix:** only the right edge is held when slots appear or go inside a view (short channel, above).
  When does production have a short channel? If the newest 900 M5 rows have empty channel columns for older rows, or
  there are fewer rows. Neither was checked against `<PROD_DB>`.
- **Behaviour change:** a view now counts as scrolled back when the newest point of the time scale (overlay points
  included) is off its right edge. Before, it was the newest candle.
- **From reading the code, not tested:** switching the overlay on or off changes `rightOffset` (12 or 36), which
  returns a scrolled-back view to the newest bar, as before this change. A refresh whose channel answer has no points
  would do the same.
- **Not tested:** a refresh that lands while the user is still dragging.

## Unconfirmed / found

- Not the signed-in app and not production: session, router and API answers are stubbed; React development build;
  light theme; Chromium only; contiguous invented bars (no weekend gap or daily halt).
- **Known limits, unchanged and out of scope.** F2: at 375 px the M5 pane shows 50 h of 75 h. F4: a locked view
  reaching left of the oldest bar puts the panes out of step.
- **Deviations:**
  1. The order's "0 of 10" is met with 900 channel points for views inside and near the oldest end. It is not met for
     the extra case "containing the oldest bar, locked" (F4), nor, with a 300-point channel, for a view straddling the
     channel start.
  2. The view is anchored by UTC time but written as a logical range, because `setVisibleRange` is queued the same
     way and cannot express empty space beside the data.
  3. The harness was copied from the 2B.1 scratchpad. Its channel stub now honours `limit` as the route does.
  4. My first F3 sampler read time-scale state between faked frames and reported moved "intermediate frames" that
     were never painted. It was replaced by one that reads inside the chart's paint, and the 240 runs were repeated.
  5. The test-file type check used a temporary `tsconfig` in the scratchpad.
  6. Subagents: 0. `.claude/state/**` and the plan's tracker were not written. No checkpoint saved. The existing
     `pre-compact-checkpoint.md` (still `status: open`) was left as it was.
- **Write boundary:** of the files dirty or untracked when work started, only the allowed ones changed; the nine
  supply-chain files are byte-identical. Files that appeared during the session and are **not** from this task, left
  untouched: `davintrade-recent-works/WIP-tasks/zoom-bird-eye-view/` (3 files),
  `davintrade-zoom-bird-eye-view-only/` and `docs/handoffs/2026-11-28-supply-chain-wave2-nestjs.md`.
- Nothing deployed, no migration, no flag changed.

## Next action and ownership

Davin + Antigravity: Phase 2B Exit Gate review, then Phase 2C. Phase 2C has **not** been started. For a later chart
commit, include the new `lib/charts/hold-chart-view.ts` and leave out the nine supply-chain files. Shared state files
and the plan's tracker are for the owning agent to update. The harness lives in the session scratchpad and may be
removed by cleanup.
