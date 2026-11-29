# Handoff: 2026-11-29-terminal-chart-phase2b-client-feed / Phase 2B

Date: 2026-11-29, Asia/Bangkok
From / to: Claude Code (Executor) to Davin (Owner) and Antigravity (Advisor, Exit Gate review)
Task / order: [Architecture and plan](../architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md) §3.2 B and §5,
Phase 2B only (Davin's authorization of 2026-11-29; settled D2, D3, D5; no commit, push, merge or deploy)
Phase/session: Milestone 3 of 4
Source: `D:\SaaS Project\trading-alerts-saas-public`, branch `main`, base and head
`6827b0e5027a5e907970621167229e09ea8d9a87` (nothing committed)
Uncommitted review snapshot (SHA-256):

- `lib/charts/cycle-refresh.ts`: `1f6b13e9203f90135f80d93d69aa8a3907b121719ffdc05ed5b9a741bb5ef101`
- `components/charts/mtf/useMtfOverlay.ts`: `7072e50b58526fccfd3ab8a251deece5113418879ae90d0cc59d1cd6b14f1c8e`
- `hooks/use-ohlcv-db-feed.ts`: `8ba319827161907a6682224cfa27d7a9dd04bd4473c83846ffa254382b63436e`
- `hooks/use-ohlcv-feed.ts`: `2eb990600510eedfd50b5705743f7963922532683e9c9f361c0ec5425a5e5f91`
- `components/charts/trading-chart.tsx`: `c45b5a5db87586d00875b07f23dbb54eccc6f0c10b3536a8ac075486ca68bdbc`
- `__tests__/hooks/use-ohlcv-db-feed.test.ts`: `dc1a80c0a1775d84353a25b2a3756b7b53bcd92836baa268cafc1df082a6119c`
- `__tests__/components/charts/trading-chart.test.tsx`: `9919a0d98670dd9a03cb36b27ec0ba75ca4e8bca858a9a80d6f2721456706fcc`
- `__tests__/components/charts/mtf-stacked-charts.test.tsx`: `dea8a1c129d6a3a70dc98022c33fab80312cd876a3022eadb1eef18126d28ebc`
- `__tests__/components/charts/ask-ai-button.test.tsx`: `4037c70de1eff50455b3f6c6350e4b1d00a40e9260c754ed9da9e5402f4bd5e7`
- `__tests__/components/workspace/trading-workspace-chat.test.tsx`: `10de2c460e158c30684c0376a4677a849f02aa3e59f2b842ecbc816e0dede9d1`

Status: built and verified with Jest and a headless-browser harness; awaiting Phase 2B Exit Gate review. Not
committed, not deployed.

## Needs from Davin

1. Exit Gate review with Antigravity.
2. **Padlock TF decision** (open item 1): beyond the last 25 hours the two locked panes cannot show the same time,
   because 300 M5 bars cover a third of what 300 M15 bars cover. FREE users are affected at the default view.
3. **Check nine files that changed during this session but not by it** (see "Unexpected changes").

## Summary

`/terminal` and `/free` now read their candlesticks from `GET /api/market-data/ohlcv` through
`useOhlcvFeed`. The chart opens no price socket. It loads at once, reads again 90 s after each 5-minute boundary,
pauses in a hidden tab, and keeps the candles on screen when a refresh fails. A refresh does not move a view the
user has zoomed or scrolled.

## Changed files

| Path                                                                                                    | Change                                                                                     |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [cycle-refresh.ts](../../lib/charts/cycle-refresh.ts)                                                   | New. `SLOT_MS`, `REFRESH_AFTER_SLOT_MS`, `msUntilNextCycleCheck`, moved unchanged.         |
| [useMtfOverlay.ts](../../components/charts/mtf/useMtfOverlay.ts)                                        | Imports and re-exports the three; no behaviour change.                                     |
| [use-ohlcv-db-feed.ts](../../hooks/use-ohlcv-db-feed.ts)                                                | New. The database feed and the Phase 2B types.                                             |
| [use-ohlcv-feed.ts](../../hooks/use-ohlcv-feed.ts)                                                      | New. Facade; delegates to the database feed (`source: 'db'`).                              |
| [trading-chart.tsx](../../components/charts/trading-chart.tsx)                                          | Uses the facade; refresh and view handling below. Step 0 `z-[15]` overlays unchanged.      |
| [use-ohlcv-db-feed.test.ts](../../__tests__/hooks/use-ohlcv-db-feed.test.ts)                            | New, 37 tests.                                                                             |
| [trading-chart.test.tsx](../../__tests__/components/charts/trading-chart.test.tsx)                      | Mocks the facade; 9 new tests for refresh, pan, symbol/timeframe change and empty answers. |
| [mtf-stacked-charts.test.tsx](../../__tests__/components/charts/mtf-stacked-charts.test.tsx)            | Mocks the facade.                                                                          |
| [ask-ai-button.test.tsx](../../__tests__/components/charts/ask-ai-button.test.tsx)                      | Mocks the facade.                                                                          |
| [trading-workspace-chat.test.tsx](../../__tests__/components/workspace/trading-workspace-chat.test.tsx) | Mocks the facade.                                                                          |
| This file                                                                                               | New.                                                                                       |

In the four existing suites no assertion line was removed (compared against copies taken before the first edit).

### Feed behaviour

- `GET /api/market-data/ohlcv?symbol=…&timeframe=…&limit=300`, aborted after 10 s, never two at once.
- A tab hidden at mount sends nothing until it is shown. A check that falls due while hidden runs on return; a
  return with no missed check sends nothing.
- Success includes `ohlcv: []` (`timestamp: null`): loading ends, no error.
- Failure (status, `success`, body shape, timeout, network) with bars on screen: bars kept, `isConnected: false`,
  `error: null`. With nothing on screen: `error` set, so the overlay shows.
- A new `(symbol, timeframe)` returns the initial state from its first render and aborts the old request, so one
  key's bars are never handed out under another's name.

### Chart behaviour

- `isFirstLoadRef` is reset on `(symbol, timeframe)`, so `fitContent()` runs once per chart view, on the first
  answer that has bars.
- A view scrolled back into history is held on the same candles across a refresh. A view that shows the newest
  candle follows the new one.
- No data, or an answer without bars, empties the candle series (before, the previous bars stayed).

## Deviations

1. **Pan hold added to `TradingChart`.** The order asked for `setData` without `fitContent()`. The real browser
   showed that this alone does not preserve pan: the 300-bar window drops its oldest bar as it adds one, and a view
   in history slid forward a bar at every new bar. The chart now writes the range back when the library moved it.
2. The first version of that fix was wrong and the browser caught it: it wrote the range even when
   `lightweight-charts` had already kept it. The library applies a written range on the next frame, by when the M5
   overlay's update had renumbered the slots, so the M15 view moved 10 minutes in 2 of 7 repeats. It now writes only
   on an actual move (regression test added); 8 of 8 repeats and 3 full browser runs held.
3. Emptying the series on no data is a second change beyond the order, so that a timeframe change or an empty answer
   cannot leave the previous bars under the new name.
4. The next check is counted from when a request starts, so a boundary check that falls due during a slow request
   runs right after it instead of 5 minutes later.
5. The error detail under "Error loading chart" is English text from the route or the hook (for example `Failed to
fetch OHLCV data`), as the socket error text was. No i18n key was added.
6. The hook suite was seen failing only as a whole (`Cannot find module`) before implementation. The chart tests and
   the two pan fixes were each seen failing first.
7. In existing tests, besides the retargeted mocks: each mocked result gained `source` and `lastUpdatedAt`; a few
   comments and one `describe` name that said "socket" were updated.
8. No dev server preview: `/terminal` and `/free` need a sign-in and the Executor does not enter credentials. A
   scratchpad harness was used instead.
9. Type-checking the test files needed a temporary `tsconfig.phase2b.tmp.json` and a temporary type shim for
   `@jest/globals` (it does not resolve under this pnpm layout). Both were removed.
10. Subagents: 0. `.claude/state/**`, `hooks/use-ohlcv-socket.ts` (SHA-256 `919a695e…` before and after) and the
    Phase 2A files (SHA-256 equal to the Phase 2A handoff) were not modified. No checkpoint saved.

## Verification

Cwd "repo" is the repository root. "Harness" is the session scratchpad.

| Command                                                                                                                                                          | Cwd     | Exit         | Pass/fail/skip                                                                   | Evidence / limitation                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npx jest __tests__/hooks/use-ohlcv-db-feed.test.ts --coverage=false` before implementation                                                                      | repo    | 1            | suite failed to load                                                             | `Cannot find module`                                                                                            |
| Four mock-retargeted suites before wiring `TradingChart`                                                                                                         | repo    | not captured | 133 pass, **19 fail** (expected)                                                 | Component still used the socket hook                                                                            |
| Chart suite before each pan fix                                                                                                                                  | repo    | see note     | 1 fail each time (expected); exit 1 on the second run, not captured on the first | Range not restored; later, range written when not needed                                                        |
| `npx tsc --noEmit`                                                                                                                                               | repo    | 0            | pass                                                                             | A first run was cut off by my own 290 s limit (exit 124) and rerun. Does not check tests                        |
| `npx tsc -p tsconfig.phase2b.tmp.json` (temporary, five test files)                                                                                              | repo    | **2**        | 12 errors, none new                                                              | 10 are lines present before this phase; 2 are in an untouched helper (`fake-fetch.ts`). The new hook test has 0 |
| `npm run lint`                                                                                                                                                   | repo    | 0            | pass                                                                             | 0 errors, 5 warnings, none in changed files                                                                     |
| `npx jest __tests__/hooks/use-ohlcv-db-feed.test.ts __tests__/components/charts __tests__/components/workspace/trading-workspace-chat.test.tsx --coverage=false` | repo    | 0            | 277 pass, 0 fail, 0 skip                                                         | 13 suites, after the last edit                                                                                  |
| `npx jest` translation coverage, route-handlers/dictionaries, select guard, OHLCV route `--coverage=false`                                                       | repo    | 0            | 90 pass                                                                          | 4 suites                                                                                                        |
| `npx prettier --check --end-of-line auto <10 TS/TSX files>`                                                                                                      | repo    | 0            | pass                                                                             | Run after the last code edit                                                                                    |
| `node run.js` (browser scenarios), three times on the final bundle                                                                                               | harness | 0, 0, 0      | 78 pass, 0 fail each                                                             | See below                                                                                                       |
| `grep` for `socket.io` / `use-ohlcv-socket` in the feed, facade and chart                                                                                        | repo    | 1            | no match                                                                         | The bundle's only `socket.io-client` importer is `use-realtime-socket.ts`                                       |
| `git diff --stat`, `git status -s`, SHA-256 of every dirty file before and after                                                                                 | repo    | 0            | see below                                                                        |                                                                                                                 |

`npm run test:ci` and `npm run build` were not run (Phase 2C).

**Write scope.** This session wrote only the ten files in the snapshot above and this handoff. All other files that
were dirty at the start have the same SHA-256 now.

### Unexpected changes (not from this session)

These changed or appeared between 10:13:23 and 10:13:34 on 2026-11-29, while this session was only reading and testing:
`.github/workflows/nestjs-services-ci.yml`, and in `money-service/`, `operation-service/` and `railway-gateway/` the
`package.json` and `.npmrc` files, plus `nixpacks.toml` in the last two. The visible changes alter service build
commands (`npm ci`, `prisma:generate` inside `build`). They were not touched, reverted or reviewed. Keep them out of
any Phase 2 commit unless their owner says otherwise.

## Browser evidence and limitations

Headless Chromium 143.0.7499.4, 1280x800, UTC. Real `MtfStackedCharts`, `TradingChart`, `useOhlcvFeed`,
`useMtfOverlay`, `useEventMarkers`, `linkTimeScales` and `lightweight-charts` 5.2.0, with the repo's Tailwind build,
served with the production `Content-Security-Policy` taken from `next.config.js`.

| Scenario                                | Observed                                                                                                                                        |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| PRO, overlay ON and OFF                 | 300 candles per pane, newest M15 13:45 and M5 14:00 UTC as served; one request per pane                                                         |
| M5 channel (ON)                         | 3 lines on M15; every M15 open time in the channel window (99/99) is a channel point                                                            |
| News line at 14:45 UTC                  | At the computed 14:45 slot and on screen in both panes; `rightOffset` 36 (ON) / 12 (OFF), M5 12                                                 |
| Padlock TF                              | Dragging M15 moves M5; same UTC time within one M15 candle **inside the span both panes have data**                                             |
| 5-minute refresh, 4 scenarios x 2 panes | `fitContent` stayed at 1, zoom unchanged; in history the same times stayed on screen over two refreshes; at the newest bar the view followed it |
| Hidden 11 minutes                       | 0 requests; one per pane on return                                                                                                              |
| Refresh answers 500                     | Candles stay, no overlay                                                                                                                        |
| First request answers 500               | Overlay on top of the canvas in both panes (`z-index` 15, hit test); recovered at the next slot                                                 |
| `ohlcv: []`                             | No spinner, no error                                                                                                                            |
| FREE                                    | 300 candles per pane, no channel or events request, tools banner shown                                                                          |
| Whole run                               | No request or socket to `localhost:5001` or `/socket.io`, no WebSocket at all, no CSP violation, no page error                                  |
| Control                                 | A deliberate `ws://localhost:5001` on the same page is reported by the CSP detector                                                             |

Console errors were only the stubbed 404 and the forced 500s. Screenshots of PRO (overlay on), the initial error and
FREE were inspected.

Limitations:

- Not the signed-in app and not production: session, router, `next/link`, two server actions and every API answer
  are stubbed; React development build; light theme; one viewport; Chromium only.
- The bars are invented and contiguous: no weekend gap or daily halt. The channel lines are synthetic.
- The realtime token was answered 404, so the alert-marker socket never connected. In the signed-in app
  `useFiredAlertMarkers` still opens its own Socket.IO connection to `operation-service`. "Zero Socket.IO" is about
  the candle feed, not the page.
- The route was not run by Next.js or against a database.

## Open items / Phase 2C readiness

1. **Padlock TF reach (needs a decision).** M5 holds about 25 h, M15 about 75 h. With the overlay OFF at the default
   view the locked panes were about 57 to 139 px apart; scrolled further back they were about 840 to 1,950 px apart.
   Inside the common span the gap was about 5.5 px at a 16.75 px M15 candle (centre offset). One option is a larger
   M5 `limit` (900 covers the same span; the route allows 1000). `limit=300` was kept as ordered.
2. **Blank band under each pane.** `mtf-split-layout.ts` subtracts 86 px of chrome per pane although stacked panes
   have none, so about that much is empty below each time axis in the harness. That file was not edited.
3. **No sign of data age.** Bars are only as new as the last ingest (Phase 1 saw none since 2026-11-26), and a
   failing refresh (including an expired session) keeps old bars with no visible notice in stacked mode.
4. A first load that fails retries only at the next slot, up to 5 minutes later; there is no retry button.
5. Wording now inaccurate: the spinner says "Connecting to live data..."; the footer says updates arrive "via
   WebSocket" (hidden everywhere today, since only `MtfStackedCharts` renders `TradingChart`). Changing either needs
   all 19 dictionaries.
6. Pan hold: where a write is needed it lands on the next frame. A case needing both a write and an overlay update
   in that frame was not observed.
7. `useMtfOverlay` still polls in hidden tabs (unchanged).
8. Deploy Step 0, Phase 2A and Phase 2B together; nothing is deployed.
9. Phase 2C still needs `npm run test:ci`, `npm run build`, the bundle-size check and a fresh-context review.
10. The plan's master tracker was not updated (outside the allowed write paths). Shared state files are for the
    owning agent to update later.

## Next owner

Davin + Antigravity for Phase 2B Exit Gate review. Phase 2C has **not** been started.
