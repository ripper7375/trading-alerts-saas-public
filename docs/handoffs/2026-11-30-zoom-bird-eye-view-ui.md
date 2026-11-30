---
type: Concept/Handoff
status: ui-ready-backend-pending
created_at: 2026-11-30
branch: feat/zoom-bird-eye-view-ui
---

# ZOOM bird's-eye view: UI handoff for the backend agent

The UI is built. The server does **not** serve `H1` or `H4` yet, so the menu is switched off on
`/terminal` and `/free` unless `CHART_ZOOM_ENABLED` is exactly `true`.

- Design: `davintrade-zoom-bird-eye-view-only/` (`1.png` to `4.png`) in Davin's checkout, with the
  plan `ZOOM-BIRD-EYE-VIEW-ARCHITECTURE-AND-PLAN.md`. Screenshots of what was built:
  `davintrade-zoom-bird-eye-view-only/ui-preview/`. That folder is not tracked by git.
- Base: `origin/main` `7520db6c`.

## What the UI does

Sidebar, under Notifications: **Zoom** opens a submenu beside the sidebar with three profiles; the
one on screen has a green check. It works on the collapsed rail too, for FREE and PRO. The browser
remembers the last choice (localStorage `davintrade:charts:zoom-profile`, shared by `/terminal` and
`/free`), and the next visit opens on it.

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

The indicator buttons only keep their pressed state, as before; they are not wired to the charts.

## Where it lives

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

Also: 19 dictionaries (`nav.zoom`, five `charts.zoom.*`; the two `charts.tf_sync.*` tooltips now use
`{upper}` and `{lower}`; the new translations have had no native read), and
`scripts/i18n-identical-ok.json`.

## Backend and data work left

### Z1: serve `H1` and `H4`

`GET /api/market-data/ohlcv?symbol=XAUUSD&timeframe=H1|H4&limit=N` must answer the shape it answers
today: `{ success, symbol, timeframe, ohlcv: [{ time, open, high, low, close, volume }], metadata:
{ timestamp, bars, bars_requested, bars_received, source: 'database' } }`, with `time` the bucket's
open in Unix UTC seconds, ascending and unique. Today it answers 400 `Unsupported timeframe`, and the
pane shows "Error loading chart".

- Aggregate on the server from stored `M15` rows (plan 3.1); the preview stand-in is not a model.
- `parseOhlcvQuery` takes its allow-list from `TIMEFRAMES` of `lib/tier-config`. Give this route its
  own list; do **not** widen `TIMEFRAMES`, which drawings and alerts rely on (plan 2).
- Open decisions for Davin: `Q1` (`H4` boundary; the plan recommends UTC `00:00`) and `Q5` (depth).

### Z2: bar counts per profile

The plan (3.2) wants `H1` 180 with `M15` 720, and `H4` 120 with `H1` 480. `ohlcvFeedLimit` is keyed
by timeframe only (`M5` 900, otherwise 300), and `M15` and `H1` each need different counts in
different profiles, so the profile has to pass the count down to the feed. Until then **Padlock TF
cannot cover the whole span** on the zoomed-out profiles (in the preview, 300 `H4` bars are about 50
days and 300 `H1` bars about 12.5 days).

### Then

Set `CHART_ZOOM_ENABLED=true` where the menu should show, or remove the switch.

## Where the UI differs from the plan (the design images decided)

- The control is the sidebar submenu, not a `ZOOM` control in `MtfTopBar` (`Q2-A`).
- `Q4`: both panes of `H1 - M15` are view-only.
- `Q3`: no M5 overlay outside `M15 - M5`.
- The images show plain pane labels; Davin asked on 2026-11-30 for `(View-Only)` on each of them.
- The profile is remembered per browser (`Q2`, the plan's recommended first step). Remembering it
  with the account (`UserPreferences`) would need a schema change and has not been asked for.
- The FREE "tools unavailable" banner is hidden on view-only profiles.

## Preview

From a checkout with `node_modules`: `npm run dev`, then `/dev/workspace` (no login, no database).
A nested worktree without its own `node_modules` needs `--webpack`: Turbopack does not resolve the
parent's.

Everything in Panel C there is made up: candles, the M5 channel, the news and the containment card
(added 2026-11-30, after Davin missed them in the first preview). The charts read the tier from a
stand-in session, which is what lets the M5 Overlay and the news lines draw. `/terminal` reads the
database for all of these; this branch changes none of those reads.

On a Vercel preview `/dev/workspace` answers 404 (production build). Sign in and open `/terminal` or
`/free` with `CHART_ZOOM_ENABLED=true` set for the Preview environment (a new deployment picks it
up). Until the server serves `H1` and `H4`, those panes show "Error loading chart" under their
labels.

## Verification (2026-11-30)

- `tsc --noEmit`, ESLint and Prettier clean on the changed files.
- `test:ci` in the worktree, after the last code edit: 651 suites passed, 6 skipped, 2 failed (`oauth-linking` and
  `segment-boundaries` read `./node_modules`, which the worktree lacks; both pass, 73 tests, in the
  main checkout). 21,805 tests passed. The chart, sidebar, workspace, hook, dev-preview,
  page-wiring and i18n suites on their own: 30 suites / 560 tests passed.
- Browser, `/dev/workspace`: the three profiles; PRO and FREE; `en-US`, `th`, `ar`; collapsed rail.
  After switching to a view-only profile, no `/api/drawings` or channel request. A reload opens on
  the profile chosen last. FREE shows its watermark on both panes of all three profiles.
- After the preview's sample data and stand-in session: Jest in the worktree 654 suites passed, 6
  skipped, 0 failed (21,831 tests); `tsc`, ESLint and Prettier clean on the changed files. Browser,
  `/dev/workspace`: the M5 Overlay draws on `M15 - M5` and comes back after `H4 - H1`; the news row
  and containment card show for PRO; FREE keeps the locked overlay and the watermark.
- Not run: `npm run build`; `/terminal` and `/free` signed in.
