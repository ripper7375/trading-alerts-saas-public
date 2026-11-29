# Handoff: 2026-11-29-terminal-chart-phase2b1-m5-limit / Phase 2B.1

Date: 2026-11-29, Asia/Bangkok
From / to: Claude Code (Executor) to Davin (Owner) and Antigravity (Advisor, Exit Gate review)
Task / order: [Architecture and plan](../architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md) §5 Phase 2B.1;
Davin's authorization of 2026-11-29 (Option 1: M5 `limit=900`, M15 `300`); no commit, push, merge or deploy.
Phase/session: Session 3b
Source: `D:\SaaS Project\trading-alerts-saas-public`, branch `main`, base and head
`6827b0e5027a5e907970621167229e09ea8d9a87` (nothing committed)
Uncommitted review snapshot (SHA-256):

- `hooks/use-ohlcv-db-feed.ts`: `03d0d70a808adbe5898ffbdb2b35505137381a54cd14ff9f50c634b3b6eb7d1e`
- `__tests__/hooks/use-ohlcv-db-feed.test.ts`: `2f18844099a2e52026ee0898ec0c62d07331a8c39c6b6b7e3e25783fcc582d8e`

Status: code change built and verified. **Browser verification is not clean**; awaiting Davin + Antigravity.

## Summary

`M5` now asks for 900 bars and every other timeframe for 300, so both panes cover the same 75 hours. Unit tests,
types, lint and Prettier pass.

In the browser, the padlock is aligned beyond 25 hours for FREE and for overlay OFF while the view stays inside the
data. It is **not** aligned in all the cases the plan needs:

| #   | Finding                                                                                     | Who sees it                               | File (outside this session's scope)       |
| --- | ------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------- |
| F1  | Locked view that crosses "25 h ago" is hours apart (up to about 19 h)                       | M5 Overlay ON                             | `components/charts/mtf/useMtfOverlay.ts`  |
| F2  | Pane narrower than about 450 px of plot cannot show 900 M5 bars; M5 stops at 50 h at 375 px | Narrow screens                            | `components/charts/trading-chart.tsx`     |
| F3  | A refresh can move a scrolled-back M15 view by 10 or 30 minutes                             | M5 Overlay ON                             | `components/charts/trading-chart.tsx`     |
| F4  | Locked view that reaches left of the oldest bar goes out of step                            | Everyone, including zoom-out from default | `components/charts/mtf/linkTimeScales.ts` |

F1 and F2 come with 900 M5 bars, so under the order's exception rule nothing was changed for them.

## Needs from Davin

1. **Phase 2B.1 gate:** accept the hook change with F1 to F4 open, or authorize a further patch before Phase 2C.
   The Executor's recommendation is a further patch for F1 first.
2. **F1 fix, if wanted:** have the M5 overlay request `limit=900` from `/api/market-data/channel` (the route allows
   1000). Simulated in the harness by serving 900 channel points: the same locked views went to 0 to 2 px apart.
   Not implemented; the extra payload and render cost were not measured.

## Changed files

| Path                                                                         | Change                                                                                       |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [use-ohlcv-db-feed.ts](../../hooks/use-ohlcv-db-feed.ts)                     | Adds `OHLCV_LIMIT_BY_TIMEFRAME = { M5: 900 }` and `ohlcvFeedLimit()`; the URL uses it.       |
| [use-ohlcv-db-feed.test.ts](../../__tests__/hooks/use-ohlcv-db-feed.test.ts) | 37 to 50 tests: `M5`/`m5`/`' M5 '` ask 900; others and `M5&x=1` ask 300; change and refresh. |
| This file                                                                    | New.                                                                                         |

`OHLCV_FEED_LIMIT = 300` stays the default. The facade test, which mounts `M5`, now expects `limit=900`.

## Deviations

1. The browser requirement "overlay ON + refresh + pan hold pass cleanly" is **not met** (F3).
2. The old padlock checks, which only looked at two points inside the last 25 h, were replaced by a probe of every
   M15 open time on screen. This is why F1 and F4 show now.
3. The harness data ends at 13:55 UTC (was 14:00) so that 900 M5 and 300 M15 bars start and end at the same time.
4. A first harness run stalled because my edit of the stub server dropped a backslash and it served 300 M5 bars.
   Fixed in the harness; no app code involved.
5. Prettier reformatted one new statement in the test file after the first Jest run; types, lint, Jest and Prettier
   were run again afterwards.
6. Test-file type check used a temporary `tsconfig` and `@jest/globals` shim in the session scratchpad, not in the
   repository.
7. Beyond the order: narrow viewports, a 900-point channel simulation, and 300-M5-bar controls.
8. Subagents: 0. `.claude/state/**` not written. The plan's tracker was not updated (outside allowed paths). No
   checkpoint saved.

## Verification

Cwd "repo" is the repository root; "harness" is `harness/` in the session scratchpad.

| Command                                                                                                                                                          | Cwd     | Exit            | Pass/fail/skip     | Evidence / limitation                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------- | ------------------ | ------------------------------------------------------------- |
| `npx jest __tests__/hooks/use-ohlcv-db-feed.test.ts --coverage=false` before the code change                                                                     | repo    | 1               | 47 pass, 6 fail    | Expected: M5 got `limit=300`                                  |
| Same, after the change                                                                                                                                           | repo    | 0               | 50 pass            |                                                               |
| `npx tsc --noEmit`                                                                                                                                               | repo    | 0               | pass               | After the last edit                                           |
| `npx tsc -p <scratchpad>/typecheck/tsconfig.json` (hook and its test)                                                                                            | repo    | 0               | 0 errors           | After the last edit                                           |
| `npm run lint`                                                                                                                                                   | repo    | 0               | pass               | 0 errors, 5 warnings, none in changed files                   |
| `npx jest __tests__/hooks/use-ohlcv-db-feed.test.ts __tests__/components/charts __tests__/components/workspace/trading-workspace-chat.test.tsx --coverage=false` | repo    | 0               | 290 pass, 0 fail   | 13 suites, after the last edit                                |
| `npx prettier --check --end-of-line auto hooks/use-ohlcv-db-feed.ts __tests__/hooks/use-ohlcv-db-feed.test.ts`                                                   | repo    | 0               | pass               | First run exit 1 on the test file, then formatted             |
| `node run.js` (Phase 2B scenarios with 900 M5 bars)                                                                                                              | harness | 0, then 1, 1, 1 | 74/0, then 72/2 ×3 | Both failures are F3                                          |
| `node padlock.js` (alignment probe)                                                                                                                              | harness | 1               | 64 pass, 24 fail   | 18 are F4; 6 are overlay ON (1 F4, 4 F3, 1 following from F3) |
| `node diag.js` (views inside the data)                                                                                                                           | harness | 0, 0            | 27 pass each       |                                                               |
| `node slide.js`, `order-run.js`, `straddle.js`, `straddle-channel900.js`, `edge.js`                                                                              | harness | 0               | measurements       | Figures below                                                 |
| `git diff --stat`, `git status -s`, SHA-256 of all 703 dirty and untracked files before and after                                                                | repo    | 0               | see below          | Compared before this handoff was written                      |

`npm run test:ci` and `npm run build` were not run (Phase 2C).

**Write scope.** Of the 703 files that were dirty or untracked at the start, only the two code files above changed.
This handoff is the third file. The nine supply-chain files, the Phase 1/2A/2B files, the plan, the checkpoint and
`seed-code/**` were not written.

## Browser evidence

Headless Chromium 143.0.7499.4, UTC, 1280x800 unless stated. Real chart components, feed hook, `linkTimeScales` and
`lightweight-charts`, with the production CSP. 900 contiguous M5 bars and 300 M15 bars, both starting 75 h back.
"Aligned" means every M15 open time on screen is within one M15 candle in the two panes.

### Met

- M5 requests `limit=900` and M15 `limit=300`, once per pane; 900 and 300 candles drawn.
- FREE default view: aligned unlocked and locked (about 1 px; both panes show 75 h).
- Padlock beyond 25 h, view inside the data: aligned for FREE, overlay OFF and overlay ON. Exact windows 60 to 45 h,
  40 to 26 h and 74 to 62 h; real mouse drags to a mid-point 52 to 53 h back; dragging M5 moves M15. The largest gap
  was 17 px (13 min) on a 19 px candle. The overlay ON views here did not cross 25 h.
- Refresh with 900 bars: 300/900 kept, `fitContent` once, zoom kept, a view at the newest bar follows it. Locked in
  history inside the data, both panes held over two refreshes (one run per configuration; see F3).
- `rightOffset` 36 (overlay ON) / 12, M5 12; channel and news lines on their UTC slots; hidden tab, failed refresh,
  first-load error and empty answer as in Phase 2B.
- No request or socket to `localhost:5001` or `/socket.io`, no WebSocket, no CSP violation, no page error.

### F1: overlay ON, locked view crossing the start of the channel

The channel route returns 300 M5 points (25 h). Inside that stretch the M15 time scale has three slots per candle,
outside it one, so the M15 axis is not linear in time and the M5 axis is.

| Locked view (hours back)    | Overlay ON, largest gap | Overlay OFF, same view | Overlay ON, 900 channel points (simulated) |
| --------------------------- | ----------------------- | ---------------------- | ------------------------------------------ |
| 40 to 10                    | 300 px / 449 min        | 3 px                   | 0 px                                       |
| 30 to 20                    | 298 px / 149 min        | 10 px                  | 0 px                                       |
| 60 to 0                     | 319 px / 951 min        | 2 px                   | 0 px                                       |
| 74 to 0                     | 323 px / 1,189 min      | 1 px                   | 0 px                                       |
| Wheel zoom-out from default | 220 px / 550 min        | see F4                 | 2 px                                       |

The default locked view (the newest 23 h) is aligned (0 px).

### F2: narrow panes

`lightweight-charts` will not draw bars closer than 0.5 px (`minBarSpacing`, not set by `TradingChart`), so 900 bars
need about 450 px of plot. FREE, default view:

| Viewport width | M5 plot | M5 shows (of 75 h) |
| -------------- | ------- | ------------------ |
| 375            | 300 px  | 50 h               |
| 480            | 406 px  | 67.6 h             |
| 500            | 426 px  | 70.9 h             |
| 520            | 446 px  | 74.3 h             |
| 540 and up     | 466 px+ | 74.9 h             |

At 375 px the locked panes were up to 150 px apart. With 300 M5 bars it was worse (25 h shown), so 2B.1 improves
narrow screens without reaching parity. Pane widths inside the signed-in app's layout were not measured.

Probable fix (not tried): lower `timeScale.minBarSpacing`; at a 300 px plot, 912 slots need about 0.32.

### F3: refresh moves a scrolled-back M15 view (overlay ON)

Independent of the M5 limit; this is Phase 2B behaviour that is not yet deployed.

- **Inside the channel window, 10 minutes forward.** In 10 repeats each: 4 of 10 moved with 900 M5 bars, 5 of 10
  with 300. M5 never moved. Cause, from a `setData` log: pan hold writes the range after the candle update,
  `lightweight-charts` applies that write on the next frame, and when the overlay's line update lands first (6 ms
  later in the traced run) the written slot numbers are stale. This is the case Phase 2B's open item 6 had not seen.
  The Phase 2B result of 78/78 three times did not catch it.
- **Beyond the channel window, 30 minutes back.** 16 of 16 runs with one response delayed by 500 ms (either order,
  900 or 300 M5 bars). Without a delay it happened in some runs and not others. The overlay's line update drops its
  oldest points to the right of the view, and pan hold only covers the candle update.

### F4: left of the oldest bar

`linkTimeScales` passes a time range to the follower, and a time range cannot carry empty space left of the first
bar. The follower stretches its data over the width.

- 1.3 slots past the oldest bar: about 12 px / 25 min apart. Far past it: about 900 px.
- Overlay OFF, locked, four wheel notches out from the default view: up to 219 px / 1,063 min. The default view
  already shows all 75 h, so any zoom-out passes the oldest bar.
- A view that includes the oldest bar also cannot be held over a refresh, because that bar leaves the window; the gap
  grew from 25 to 54 min over two refreshes.

### Visible changes to expect

- At 1280 px the default M5 pane draws 900 candles about 1.3 px apart (the M15 pane about 3.9 px).
- PRO with overlay ON, unlocked, default view: M15 shows about 23 h (as before) while M5 now shows 75 h. Locking
  brings M5 to the same 23 h.

### Limitations

Not the signed-in app and not production: session, router and every API answer are stubbed; React development build;
light theme; Chromium only. Bars are invented and contiguous (no weekend gap or daily halt). The harness lives in the
session scratchpad and may be removed by cleanup. Response size and render time of 900 bars were not measured.

## Next owner

Davin + Antigravity for Phase 2B.1 Exit Gate review -> Phase 2C. Phase 2C has **not** been started. Shared state
files and the plan's tracker are for the owning agent to update.
