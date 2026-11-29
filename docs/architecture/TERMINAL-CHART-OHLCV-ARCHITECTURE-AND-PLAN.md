---
type: Concept/ArchitecturePlan
status: active
created_at: 2026-11-28
updated_at: 2026-11-29
owner: Davin
advisor: Antigravity
executor: Claude Code
baseline_branch: main
baseline_commit: 6827b0e5
source_brief: docs/handoffs/2026-11-28-terminal-chart-no-candles-advisor-brief.md
---

# Terminal Chart OHLCV — Architecture Design & Phased Implementation Plan (Option C)

> **Purpose:** Single canonical architecture blueprint and phase-gated implementation plan for restoring candlesticks on `/terminal` (PRO) and `/free` (FREE) using **Option C** (database-backed OHLCV from `market_data_v6` first, with a clean feed abstraction that enables hybrid live ticks later), while fixing the hidden chart error/loading overlay (**Step 0**) and auditing the unverified line-touch alert feed (`prices:*`).
>
> **How this plan is executed:** One verifiable milestone (Phase/Part) per Claude Code session. After each Phase/Part completes, the Executor publishes a handoff artifact. Davin submits that handoff to Antigravity for Exit Gate verification before the next Phase/Part prompt is issued. **This document does not authorize commits, pushes, merges, or deployments** — Davin grants those separately.

---

## 1. Owner Decisions Recorded (Settled 2026-11-28)

Per `.claude/rules/non-negotiables.md` Rule 8, the following decisions were explicitly approved by Davin on `2026-11-28` and are **settled** (re-open only on live-code or runtime contradiction per Rule 7):

| #      | Decision                                   | Settled Value                   | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------ | ------------------------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **D1** | Step 0 — Fix hidden loading/error overlays | **APPROVED**                    | Fix missing `z-index` in `components/charts/trading-chart.tsx` + tests + real browser verification in **Phase 1**. Keep existing i18n keys in Phase 1 (avoid 19-dictionary churn before Phase 2B).                                                                                                                                                                                                                                        |
| **D2** | Candlestick architecture strategy          | **Option C APPROVED**           | Deliver DB-backed OHLCV candlesticks from `market_data_v6` first (**Phases 2A–2C**) for launch stability and UTC alignment; add live tick-by-tick streaming later (**Phase 4**) through a clean client feed boundary.                                                                                                                                                                                                                     |
| **D3** | FREE-tier candlestick access               | **APPROVED (FREE + PRO)**       | Both authenticated FREE (`/free`) and PRO (`/terminal`) users receive `XAUUSD` `M5`/`M15` candlesticks from `GET /api/market-data/ohlcv` (matching `lib/tier-config.ts` and `app/free/free-workspace.tsx`). PRO-only features (`/api/market-data/channel` M5 overlay, news lines, alerts, AI Analyst) remain unchanged.                                                                                                                   |
| **D4** | Read-only checks (a) and (b)               | **APPROVED — Claude Code runs** | Claude Code is authorized to execute read-only check (a) (`mt5-service` / `ALERT_PUBLISH_ROOMS` / Redis `prices:*`) and read-only check (b) (`<PROD_DB>` `market_data_v6` freshness & completeness) in **Phase 1** using authorized read-only access available in its environment. If direct access to any host/DB/dashboard is unavailable, stop without bypassing access controls and output exact read-only commands for Davin to run. |
| **D5** | Phase-gated workflow & verification        | **MANDATORY**                   | Execute strictly one Phase/Part per session. Do NOT start Phase `N+1` until Phase `N`'s Exit Gate is reviewed and approved by Davin + Antigravity.                                                                                                                                                                                                                                                                                        |

---

## 2. Verified Problem Diagnosis & Standing Context

Baseline verified on local `main` at `6827b0e5` and documented in [2026-11-28-terminal-chart-no-candles-advisor-brief.md](../handoffs/2026-11-28-terminal-chart-no-candles-advisor-brief.md):

1. **F1 (Expected behavior — NOT a fault):** The difference seen between Computer 1 and Computer 2 was due to two different accounts having different `UserPreferences.m5OnM15` values (default `false` in `lib/preferences/defaults.ts`; persisted via `components/charts/mtf/useMtfPreference.ts` -> `/api/user/preferences`). Computer 2 had the PRO M5 overlay ON, drawing 3 straight channel lines from `/api/market-data/channel` (`market_data_v6`). Computer 1 had it OFF; with zero candles and zero overlay lines, `lightweight-charts` draws no axes.
2. **F2 (Verified root cause — no WS URL):** `hooks/use-ohlcv-socket.ts` (lines 75–76) reads `process.env['NEXT_PUBLIC_MT5_WS_URL'] ?? 'http://localhost:5001'`. Production bundles still contain the unreplaced fallback `http://localhost:5001` (Vercel build had no `NEXT_PUBLIC_MT5_WS_URL`).
3. **F3 (Verified root cause — CSP block):** `next.config.js` (line 143) `Content-Security-Policy` `connect-src` lists no MT5 price-socket host. Browsers block `ws://localhost:5001/socket.io/`.
4. **F4 (Verified UI bug — hidden error/loading overlays):** In `components/charts/trading-chart.tsx` (lines 508–528), both `isLoading` and `error` overlays render with `className="absolute inset-0 ..."` and **no `z-index`**, earlier in DOM order than `<div className="relative w-full">` (lines 530–544, holding the `lightweight-charts` `<canvas>` and `DrawingLayer`). Meanwhile `watermark` uses `z-10` (line 482) and `overlayBadge` uses `z-20` (line 504). Consequently, `"Error loading chart"` / `"Connection failed: websocket error"` (and likely the loading spinner) are painted behind the `<canvas>`.
5. **Unverified wider risk (Line-touch alerts):**
   - `operation-service/src/alert-engine/alert-worker.service.ts` (line 74) subscribes to Redis `prices:*`.
   - The only tracked publisher to `prices:*` is `mt5-service/app/redis_pub.py` (invoked from `mt5-service/app/websocket.py`), which only publishes active browser rooms union `ALERT_PUBLISH_ROOMS`.
   - `components/market-comments-panel.tsx` (line 175) currently displays `"Real-time line alerts are live"`.
   - Per [2026-11-27-stack-d-handoff-and-vultr-cutoff.md](../handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md), the Vultr Windows VPS (`davintrade-mt5-vps`) was cleanly drained (`unsynced = 0`), backed up, and destroyed on `2026-11-27` pending Thailand Windows VPS provisioning — and its 4 backed-up NSSM services (`MT5Collector`, `MT5PushWorker`, `MT5Renderer`, `DavinTradeCentroidWatchdog`) did not list `MT5FlaskService`. Live status of `mt5-service`, `ALERT_PUBLISH_ROOMS`, and Redis `prices:*` remains **unverified** until Phase 1 Check (a).
   - _(Contrast: basic threshold alerts in `operation-service/src/alert-engine/alert-checker.service.ts` already read `market_data_v6` first for `XAUUSD` and fall back to Flask.)_

---

## 3. Target Architecture (Option C: DB Foundation → Smooth Evolution to Live Ticks)

### 3.1 System Topology Evolution

```mermaid
flowchart LR
  subgraph VPS["Thailand Windows VPS (Stack C Pipeline)"]
    MT5["MT5 Terminal (XAUUSD M5/M15)"] --> COL["MT5Collector + MT5PushWorker"]
  end

  subgraph Railway["Railway (Production)"]
    GW["railway-gateway (Ingest + BullMQ)"]
    PG[("Postgres: market_data_v6 (Unix UTC)")]
    RD[("Redis: prices:* (Phase 3/4)")]
    OP["operation-service (AlertWorker + RealtimeGateway WSS)"]
    GW --> PG
    RD --> OP
  end

  subgraph Vercel["Next.js Monolith (davintrade.app)"]
    API_OHLCV["NEW: GET /api/market-data/ohlcv (FREE + PRO, explicit select)"]
    API_CHAN["EXISTING: GET /api/market-data/channel (PRO only)"]
    API_TOK["EXISTING: GET /api/realtime/token"]
    PG --> API_OHLCV
    PG --> API_CHAN
  end

  subgraph Browser["Browser (/terminal & /free)"]
    FEED["NEW: useOhlcvFeed (mode: db -> hybrid)"]
    DBHOOK["NEW: useOhlcvDbFeed (slot-aligned + visibility-aware)"]
    CHART["TradingChart (lightweight-charts + visible overlays)"]
    API_OHLCV --> DBHOOK
    DBHOOK --> FEED
    FEED --> CHART
    API_CHAN --> CHART
    OP -. "Phase 4 (Future Hybrid Live Ticks via existing WSS + CSP)" .-> FEED
  end

  COL --> GW
  MT5 -. "Phase 3/4 (Private publisher, no public browser port)" .-> RD
```

### 3.2 Component Architecture & Contracts

#### A. Backend Endpoint — `GET /api/market-data/ohlcv` (Phase 2A)

- **Location:** `app/api/market-data/ohlcv/route.ts` (monolith direct read via `@/lib/db/market-prisma`, avoiding unnecessary `operation-service` CC-F / Railway deploys during Option B rollout).
- **Authentication & Authorization (D3):**
  - Uses `getServerSession(authOptions)`.
  - Fail-closed: if `!session?.user?.id`, return `401 { success: false, error: 'Unauthorized' }`.
  - Allowed tiers: **both `FREE` and `PRO`** (consistent with `lib/tier-config.ts` V8 single-symbol model).
- **Input Validation (strict allow-list):**
  - `symbol`: uppercased, default `'XAUUSD'`. Must be in `SYMBOLS` (`['XAUUSD']`) from `@/lib/tier-config`; else `400`.
  - `timeframe`: uppercased, default `'M5'`. Must be in `TIMEFRAMES` (`['M5', 'M15']`) from `@/lib/tier-config`; else `400`.
  - `limit`: integer parsed and clamped to `[1, 1000]`, default `300` (matching `app/api/market-data/channel/route.ts`). Non-numeric or `<= 0` falls back safely to default `300` (or returns `400` if explicitly malformed — specify in unit tests).
- **Database Query & Standing Guard Compliance:**
  - Uses existing singleton `marketPrisma` (`lib/db/market-prisma.ts`) and composite index `@@index([symbol, timeframe, timestamp])` / `@@unique([symbol, timeframe, timestamp])` on `market_data_v6`.
  - **MANDATORY explicit `select`** (required by `__tests__/lib/db/market-data-v6-select-guard.test.ts` so unmigrated indicator columns can never break candlestick reads):
    ```ts
    const rows = await marketPrisma.marketDataV6.findMany({
      where: { symbol, timeframe },
      orderBy: { timestamp: 'desc' },
      take: limit,
      select: {
        timestamp: true,
        open: true,
        high: true,
        low: true,
        close: true,
        volume: true,
      },
    });
    ```
  - **ADR-011 / Forming-Bar Alignment (Verified 2026-11-29 in Check (b)):** `<PROD_DB>` `market_data_v6` holds `1,738` `XAUUSD M15` rows (`2026-11-01 23:00:00Z`–`2026-11-26 19:15:00Z`) and `4,874` `XAUUSD M5` rows (`2026-11-03 04:15:00Z`–`2026-11-26 19:20:00Z`) with `0` nulls, `0` non-finite values, `0` OHLC inversions, `0` off-grid timestamps, `0` unexpected gaps, UTC timestamps verified (`max_utc < last_collected_utc`), and **`written_while_forming = 0` across all 6,612 rows**. Because only closed bars are stored, Phase 2A queries `market_data_v6` directly (`orderBy: { timestamp: 'desc' }, take: limit`, `.reverse()`), keeping bar timestamps 1:1 with `/api/market-data/channel` while still applying defensive finite/OHLC sanity validation and strictly ascending timestamp deduplication.
- **Row Validation & Response Contract:**
  - Reverse rows to strictly ascending `time` order; deduplicate or drop invalid/non-finite OHLC rows defensively (never pass `NaN` or unsorted timestamps to `lightweight-charts`, which throws at runtime).
  - Response JSON (aligned with `OhlcvSocketData` shape so `TradingChart` needs minimal mapping):
    ```ts
    interface OhlcvApiResponse {
      success: boolean;
      symbol?: string;
      timeframe?: string;
      ohlcv?: Array<{
        time: number; // Unix UTC seconds (bar open time)
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      }>;
      metadata?: {
        timestamp: number | null; // newest bar timestamp, or null if 0 rows
        bars: number;
        bars_requested: number;
        bars_received: number;
        source: 'database';
      };
      error?: string;
    }
    ```
  - Response headers: `Cache-Control: private, no-store` (authenticated endpoint; prevents shared CDN caching).
  - **Bundle Guard:** Must NEVER import `lib/i18n/get-dictionary.ts` or any dictionary JSON (`__tests__/lib/i18n/route-handlers-and-dictionaries.test.ts`).

#### B. Client OHLCV Feed Abstraction (Phase 2B — Designed for Option C → Option A)

To ensure Option B is **never throwaway work** when Phase 4 adds live ticks, split data sourcing from chart rendering cleanly:

1. **Shared Refresh Timing Utility — `lib/charts/cycle-refresh.ts`:**
   - Extract `SLOT_MS = 5 * 60 * 1000`, `REFRESH_AFTER_SLOT_MS = 90 * 1000`, and `msUntilNextCycleCheck(nowMs)` (currently in `components/charts/mtf/useMtfOverlay.ts`) into a shared pure utility (re-exported from `useMtfOverlay.ts` so existing imports/tests stay 100% green).
2. **DB Feed Hook — `hooks/use-ohlcv-db-feed.ts`:**
   - Calls `GET /api/market-data/ohlcv?symbol=<symbol>&timeframe=<timeframe>&limit=300`.
   - **Slot-aligned + visibility-aware scheduling:**
     - Fetches immediately on mount or `(symbol, timeframe)` change.
     - Schedules the next refresh at `msUntilNextCycleCheck(Date.now())` (approx. 90 s after each 5-minute slot boundary, matching `useMtfOverlay` and ADR-012's <= 2 min ready budget).
     - Applies `lib/utils/visible-polling.ts` discipline: pauses fetches while `document.visibilityState === 'hidden'`, triggers an immediate catch-up fetch upon returning to the tab if a slot was skipped, prevents overlapping in-flight requests, and aborts hung requests after `10_000 ms` (`AbortController`).
   - **Resilient State Transitions:**
     - Initial load with no data -> `isLoading: true`, `error: null`.
     - Successful response with `ohlcv.length > 0` -> `data` populated, `isLoading: false`, `error: null`, `isConnected: true` (meaning feed healthy/synced).
     - Successful response with `ohlcv.length === 0` -> `data` with empty array, `isLoading: false` (chart shows a clean empty/no-data state rather than spinning forever).
     - Refresh failure **after** data is already on screen -> **keep existing candles on screen** (do not wipe chart or cover it with a full-screen error overlay); retry on next slot. Only surface blocking `error` when `data` is still `null`.
3. **Unified Feed Facade — `hooks/use-ohlcv-feed.ts`:**
   - Exposes `useOhlcvFeed(symbol: string, timeframe: string): UseOhlcvFeedResult` (a backward-compatible superset of `UseOhlcvSocketResult`: `{ data, isConnected, isLoading, error, source, lastUpdatedAt }`).
   - In **Phase 2B (Option C, Stage 1)**: delegates to `useOhlcvDbFeed(symbol, timeframe)` (`source: 'db'`).
   - In **Phase 4 (Option C → Option A Hybrid)**: behind an explicit flag, loads base UTC history + fallback from `useOhlcvDbFeed` and applies live intra-bar tick updates on top without changing `TradingChart`, `DrawingLayer`, `EventVerticalLine`, or `linkTimeScales`.
   - `hooks/use-ohlcv-socket.ts` remains preserved (untouched in Phases 1–2) until Phase 4 settles Path A2 vs Path A1.
4. **`TradingChart` Integration (`components/charts/trading-chart.tsx`):**
   - Switch from `useOhlcvSocket(symbol, timeframe)` to `useOhlcvFeed(symbol, timeframe)`.
   - Reset `isFirstLoadRef.current = true` ONLY when `symbol` or `timeframe` changes (so 5-minute refreshes update candles in place without jumping/resetting user zoom or scroll position).
   - Preserve all `PR #542` invariants: `rightOffset` (12 bars; 36 slots with M5 overlay), `EventVerticalLine` UTC placement, `linkTimeScales` padlock sync, `DrawingLayer`, `useFiredAlertMarkers`.
   - **Existing Test Coupling:** Update the 4 Jest suites that currently mock `@/hooks/use-ohlcv-socket` (`__tests__/components/charts/trading-chart.test.tsx`, `mtf-stacked-charts.test.tsx`, `ask-ai-button.test.tsx`, `__tests__/components/workspace/trading-workspace-chat.test.tsx`) to mock `@/hooks/use-ohlcv-feed` (or keep mock parity cleanly).
   - **UI Copy & i18n Discipline:** Note existing keys in `trading-chart.tsx` (`charts.connecting`, `charts.error_loading`, `charts.live`, `charts.disconnected`, footer text). In Phase 2B, review whether any header/footer label is visible on `/terminal` and `/free` (`MtfStackedCharts` sets `showHeader={false}` and `showFooter={false}`!), so only introduce new user-visible strings if genuinely needed — and if introduced, add all 19 dictionary translations per `.claude/rules/i18n-compliance.md`.

#### C. Future Live Ticks & Line-Touch Alerts Architecture (Phases 3 & 4 — Reference Only, Not Authorized Yet)

- **Phase 3 (Line-Touch Alerts — Driven by Phase 1 Check (a)):**
  - `operation-service/src/alert-engine/alert-worker.service.ts` listens on `<PROD_REDIS>` `prices:*`.
  - Depending on Check (a) and Thailand Windows VPS timeline, Davin will choose one of:
    - **3A (Recommended once Thai Windows VPS is live):** Run `mt5-service` **privately** (no public browser port) on Thailand Windows VPS with `REDIS_URL=<PROD_REDIS>` and `ALERT_PUBLISH_ROOMS=XAUUSD_M5,XAUUSD_M15` + UTC timestamp normalization.
    - **3B (Interim DB/Gateway Bridge):** Publish closed 5-minute bar events (`final: true`) from `railway-gateway` `MarketDataProcessor` to `<PROD_REDIS>` `prices:{symbol}:{timeframe}` so line-touch alerts evaluate at least every 5 minutes even without `mt5-service`.
    - **3C (Honest UI Status):** If live line-touch alert feed is paused pre-launch, update `"Real-time line alerts are live"` (`components/market-comments-panel.tsx` + all 19 dictionaries) so users are never misled.
- **Phase 4 (Future Hybrid Live Ticks — Option C → Option A):**
  - **Path A2 (Recommended Future Evolution):** Private `mt5-service` (Thai Windows VPS, UTC-normalized) → `<PROD_REDIS>` `prices:*` → `operation-service` `RealtimeGateway` (already TLS `wss://operation-service-production.up.railway.app`, already in `next.config.js` CSP `connect-src`, already JWT-authenticated via `/api/realtime/token` in `hooks/use-realtime-socket.ts`) → `useOhlcvFeed` (`hybrid` mode) merges live tick onto the latest DB bar. Eliminates public Windows VPS exposure entirely and reuses one UTC price stream for both charts and alerts.
  - **Path A1 (Legacy Direct MT5 Flask WSS):** Public `wss://` via Cloudflare Tunnel + `NEXT_PUBLIC_MT5_WS_URL` + CSP `connect-src` update + UTC fix in `indicator_reader.py` (security sign-off required).

---

## 4. Standing Guardrails & Invariants (Apply to Every Phase)

1. **One Milestone = One Session:** Never combine multiple Phases/Parts into one session. If context/usage approaches `>= 75%` or a human gate blocks progress, save a `<= 6 KB` checkpoint via `/checkpoint-save` and resume in a new session via `/checkpoint-resume`.
2. **Explicit Prisma `select`:** Every `marketDataV6` call in `app/` or `lib/` must pass explicit `select` and pass `__tests__/lib/db/market-data-v6-select-guard.test.ts`.
3. **No Route-Handler Dictionary Imports:** Verify `__tests__/lib/i18n/route-handlers-and-dictionaries.test.ts` stays green (`.next` shipped bundle stays well under 200 MB).
4. **19-Locale Rule:** Any new user-facing copy on compulsory pages requires real translations in all 19 `lib/i18n/dictionaries/*.json` files (`__tests__/lib/i18n/compulsory-translation-coverage.test.ts`).
5. **No Real Infra Addresses or Secrets (Non-negotiable Rule 9):** Use `<PROD_DB>`, `<PROD_REDIS>`, `<STAGING_DB>`, `<STAGING_REDIS>`, `<MT5_VPS_IP>`, `<CHAT_VPS_IP>` in all tracked files and handoffs.
6. **Workspace Hygiene:** Preserve all pre-existing dirty/untracked files on `main` and `seed-code/**`. Never run `git stash` or broad `reset`/`restore`/`clean`. Never commit, push, merge, or deploy unless Davin explicitly instructs it (pushing to `main` deploys Vercel and all 3 Railway services per `docs/runbooks/railway-services-deploy.md`).
7. **Verification Honesty:** Report exact `command`, `cwd`, `exit code`, and `pass/fail/skip` counts. UI changes require real browser evidence, not jsdom alone. Root `tsc` does not type-check tests.

---

## 5. Phased Implementation Plan & Measurable Tracking Matrix

### Master Tracker

| Phase / Part   | Milestone Scope                                                                                                                    | Target Session   | Status                                                           | Gate Prerequisite                                                                                                                                                                                                        | Return Handoff Artifact                                                          |
| :------------- | :--------------------------------------------------------------------------------------------------------------------------------- | :--------------- | :--------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------- |
| **Phase 1**    | Step 0 (`trading-chart.tsx` overlay `z-index` + tests + browser check) + Read-Only Checks (a) & (b)                                | Session 1        | **PASS (Exit Gate complete 2026-11-29)**                         | Step 0 + Railway Check (a) verified in handoff; `<PROD_DB>` Check (b) verified by Davin (`written_while_forming = 0`, clean UTC bars up to 2026-11-26). Optional Redis `PUBSUB` check deferred to Phase 3 / market open. | `docs/handoffs/2026-11-28-terminal-chart-phase1-step0-and-checks.md`             |
| **Phase 2A**   | Backend `GET /api/market-data/ohlcv` (FREE+PRO, explicit `select`, validation, unit + select-guard tests)                          | Session 2        | **PASS (Exit Gate complete 2026-11-29)**                         | `71/71` Jest (ohlcv + select-guard + route-handler-dict), `tsc` exit 0, `lint` 0 errors, mutation-checked `select` guard, `limit` fallback rule settled (`300` on invalid/`<=0`).                                        | `docs/handoffs/2026-11-29-terminal-chart-phase2a-ohlcv-api.md`                   |
| **Phase 2B**   | Client feed layer (`cycle-refresh.ts`, `useOhlcvDbFeed`, `useOhlcvFeed`) + `TradingChart` wiring + 4 test suites + browser E2E     | Session 3        | **DONE (Completed via 2B.2)**                                    | `277/277` Jest + `78/78` × 3 browser checks PASS; extended by 2B.1/2B.2 for 900-bar M5 & overlay pan-hold.                                                                                                               | `docs/handoffs/2026-11-29-terminal-chart-phase2b-client-feed.md`                 |
| **Phase 2B.1** | Micro-patch: M5 requests `limit=900` (75 h span matching M15 `limit=300` for Padlock TF) + hook test + browser Padlock TF re-check | Session 3b       | **DONE (Led to 2B.2)**                                           | `290/290` Jest PASS; browser caught `F1` (overlay still 300 pts) and `F3` (M15 refresh race).                                                                                                                            | `docs/handoffs/2026-11-29-terminal-chart-phase2b1-m5-limit.md`                   |
| **Phase 2B.2** | Fix `F1` (`useMtfOverlay` `limit=900` on M5) + `F3` (`lib/charts/hold-chart-view.ts` unpainted-frame pan-hold)                     | Session 3c       | **PASS (limits accepted by Davin 2026-11-29)**                   | `310/310` Jest PASS; `F1` `0 px`; `F3` `0/10` jumps inside data; 2 minor limits documented for Davin sign-off.                                                                                                           | `docs/handoffs/2026-11-29-terminal-chart-phase2b2-overlay-limit-and-pan-hold.md` |
| **Phase 2C**   | Independent review (fresh context), full verification (`tsc`, `lint`, `test:ci`, build/bundle check), & post-deploy prod smoke     | Session 4        | **PASS (2026-11-29; merged as PR #548, prod smoke test passed)** | Phase 2B.2 limits accepted by Davin (2026-11-29); 9 Supply Chain files kept out of chart commits                                                                                                                         | `docs/handoffs/2026-11-29-terminal-chart-phase2c-review-and-verify.md`           |
| **Phase 3**    | Line-Touch Alert Feed (`prices:*`) Remediation / Honest UI Status                                                                  | Separate Session | **LOCKED (Gated)**                                               | Phase 1 Check (a) report + Davin choice (3A / 3B / 3C)                                                                                                                                                                   | `docs/handoffs/YYYY-MM-DD-terminal-chart-phase3-alerts-feed.md`                  |
| **Phase 4**    | Future Hybrid Live Ticks (Option C → Path A2 or A1)                                                                                | Post-Thai-VPS    | **DEFERRED**                                                     | Thailand Windows VPS live + Security/Auth/CORS ADR sign-off                                                                                                                                                              | Separate ADR & Order                                                             |

---

### Phase 1 — Step 0 Overlay Visibility Fix & Read-Only Checks (a) + (b)

- **Authorization:** **APPROVED by Davin (`2026-11-28`)** for implementation of Step 0 and read-only execution of Checks (a) and (b). **Commit/push/deploy: NOT authorized.**
- **Allowed Write Paths:**
  - `components/charts/trading-chart.tsx`
  - `__tests__/components/charts/trading-chart.test.tsx`
  - `docs/handoffs/2026-11-28-terminal-chart-phase1-step0-and-checks.md`
- **Excluded Paths:** Do NOT edit `hooks/use-ohlcv-socket.ts`, `next.config.js`, `app/api/**`, `mt5-service/**`, `operation-service/**`, `railway-gateway/**`, `lib/i18n/dictionaries/**`, `.claude/state/**`, or any pre-existing dirty/untracked files.
- **Detailed Work Items:**
  1. **Part 1.1 — Step 0 Overlay Layering (`components/charts/trading-chart.tsx`):**
     - Inspect stacking contexts in `components/charts/trading-chart.tsx` (lines 471–545), `components/charts/drawing/DrawingLayer.tsx`, and `components/charts/mtf-stacked-charts.tsx` (`watermark` = `z-10`, `overlayBadge` = `z-20`, `free-tier-tools-banner` = `z-20`, `Toolbar`/`AlertsPanel` = `z-10`).
     - Add an explicit `z-index` (e.g., `z-30`, or `z-[15]`/`z-20` if keeping `overlayBadge` clickable above — choose cleanly and document the stacking order rationale) to both the `isLoading` overlay (line 509) and the `error` overlay (line 520) so they reliably paint above `<div className="relative w-full">` and its `lightweight-charts` `<canvas>`.
     - Keep existing i18n keys (`charts.connecting`, `charts.error_loading`) unchanged in Phase 1.
     - Add focused tests in `__tests__/components/charts/trading-chart.test.tsx` verifying the overlay z-index/stacking class for both `isLoading` and `error` states (and verify failure before fix / pass after fix).
     - Run a **real browser check** (headless/webview rendering of `TradingChart` in `error` and `isLoading` states) confirming `document.elementFromPoint(cx, cy)` at the overlay message center hits the overlay element and **not** `<canvas>`.
  2. **Part 1.2 — Read-Only Check (a): Line-Touch Alert Feed (`mt5-service`, `ALERT_PUBLISH_ROOMS`, Redis `prices:*`):**
     - Strictly read-only — zero writes, zero service restarts, zero access-control bypasses.
     - Inspect whatever authorized read-only channels exist in the execution environment (e.g., Railway CLI linked to `trading-alerts` for `operation-service` worker status, non-secret var presence/names, and recent logs; Redis read-only check on `prices:*` if authorized access is configured). Never print secret values or real connection strings/IPs.
     - Answer clearly:
       - Is `operation-service` alert worker running and subscribed to `prices:*`?
       - Is `mt5-service` confirmed running anywhere, or confirmed offline/not deployed?
       - Is `ALERT_PUBLISH_ROOMS` configured anywhere observable?
       - Is any traffic observed on `prices:*` (noting market hours vs weekend)?
     - For any target inaccessible from the terminal (e.g., Vercel team env, Windows VPS, or `<PROD_REDIS>` without local env), explicitly mark `UNAVAILABLE (needs Davin)` and provide exact copyable read-only commands in the handoff.
  3. **Part 1.3 — Read-Only Check (b): Production `market_data_v6` Freshness & Completeness:**
     - Strictly read-only (`SELECT` only against `<PROD_DB>`). Never mutate rows or schema.
     - Measure for `symbol = 'XAUUSD'` and `timeframe IN ('M5', 'M15')`:
       - Row counts per timeframe.
       - `MIN(timestamp)` and `MAX(timestamp)` (Unix seconds + ISO UTC).
       - Latest 10 bars (`timestamp`, `open`, `high`, `low`, `close`, `volume`, `cycle_id`, `collected_at`) — check OHLC invariants (`high >= low`, `open`/`close` within `[low, high]`, zero nulls) and note whether the newest bar looks complete or a stub (informs ADR-011 handling in Phase 2A).
       - Gap count over the most recent trading week (`timestamp` diff > 300 s on M5 or > 900 s on M15, separating expected daily 1h gold halt / weekend gaps from unexpected data holes).
       - Compare latest timestamps against `/api/market-data/channel` expectations (Unix UTC seconds).
     - If `<PROD_DB>` cannot be reached in read-only mode from Claude Code's shell, provide the exact SQL `SELECT` queries in the handoff and mark Check (b) `AWAITING DAVIN RUN` (do NOT guess DB contents).
- **Phase 1 Measurable Exit Gates (Completed 2026-11-29):**
  - [x] `npx tsc --noEmit` exits `0`.
  - [x] `npm run lint` reports `0` errors.
  - [x] `npx jest __tests__/components/charts/trading-chart.test.tsx --coverage=false` passes `100%` (`30/30`, including 2 new z-index tests; plus 231 tests across 12 related suites).
  - [x] Real browser verification confirms `elementFromPoint` hits the `error` and `isLoading` overlays (not `<canvas>`), `6/6` scenarios. _(Hold deployment of Step 0 until bundled with Phase 2B/2C.)_
  - [x] Check (a) Railway findings recorded (`operation-service-worker` running with 0 active alerts, no `mt5-service`, no `ALERT_PUBLISH_ROOMS`; worker deployed by upload 2026-10-19) + Check (b) `<PROD_DB>` SQL verified by Davin 2026-11-29 (`1,738` M15 + `4,874` M5 clean UTC rows, `written_while_forming = 0`, `0` unexpected gaps). Optional Redis `PUBSUB NUMPAT`/`PSUBSCRIBE` check deferred to Phase 3 / market open.
  - [x] Handoff published at `docs/handoffs/2026-11-28-terminal-chart-phase1-step0-and-checks.md`; git diff strictly limited to Allowed Write Paths; zero commits/pushes/deploys.

---

### Phase 2A — Backend OHLCV API (`GET /api/market-data/ohlcv`)

- **Authorization & Entry Gate:** **PASS & AUTHORIZED (2026-11-29)** — Phase 1 Exit Gate complete; Check (b) confirmed `<PROD_DB>` `market_data_v6` holds clean, closed, UTC-aligned `XAUUSD` `M5` & `M15` bars (`written_while_forming = 0`). **Commit/push/deploy: NOT authorized.**
- **Allowed Write Paths (to be finalized in Phase 2A prompt):**
  - `app/api/market-data/ohlcv/route.ts` (new)
  - `lib/charts/ohlcv-validation.ts` (optional pure helper for row/query validation & sanitization)
  - `__tests__/api/market-data/ohlcv.test.ts` (new)
  - `__tests__/lib/db/market-data-v6-select-guard.test.ts` (register new reader in expected files list + verify explicit `select` behavior)
  - `docs/handoffs/YYYY-MM-DD-terminal-chart-phase2a-ohlcv-api.md`
- **Measurable Exit Gates (Completed 2026-11-29):**
  - [x] `401` on unauthenticated request (missing `session?.user?.id`).
  - [x] `200` for **both** `FREE` and `PRO` sessions on `XAUUSD` `M5` and `M15`.
  - [x] `400` on unsupported `symbol` or `timeframe`; `limit` positive integer digits clamped to `1..1000`, anything else falls back safely to `300` (never `400`; settled).
  - [x] Explicit `select` (`timestamp`, `open`, `high`, `low`, `close`, `volume`) verified by `__tests__/lib/db/market-data-v6-select-guard.test.ts` (including rejection of whole-row reads / missing indicator columns + mutation checks).
  - [x] Ascending UTC timestamp ordering, OHLC sanity filtering, `Cache-Control: private, no-store`, and zero dictionary imports (`__tests__/lib/i18n/route-handlers-and-dictionaries.test.ts` PASS).
  - [x] `npx tsc --noEmit`, `npm run lint`, and targeted Jest suites (`3` suites, `71/71`) all exit `0`.

---

### Phase 2B — Client Feed Abstraction (`useOhlcvFeed`) & `TradingChart` Integration

- **Authorization & Entry Gate:** **PASS & AUTHORIZED (2026-11-29)** — Phase 2A Exit Gate complete. **Commit/push/deploy: NOT authorized.**
  - Note from Phase 2A contract: `metadata.timestamp` in `GET /api/market-data/ohlcv` is `number | null` (`null` when 0 rows), so `useOhlcvFeed` / `useOhlcvDbFeed` must widen `metadata.timestamp` to `number | null`.
  - Refresh error handling: only show blocking `error` overlay when `data === null`; if bars are already on screen, preserve them on transient refresh failure. Also handle `200` with `ohlcv: []` gracefully (not stuck loading).
- **Allowed Write Paths (to be finalized in Phase 2B prompt):**
  - `lib/charts/cycle-refresh.ts` (extracted shared slot-timing helper)
  - `components/charts/mtf/useMtfOverlay.ts` (re-export / consume shared `cycle-refresh.ts`)
  - `hooks/use-ohlcv-db-feed.ts` (new DB polling + visibility-aware + AbortController + stale-while-revalidate hook)
  - `hooks/use-ohlcv-feed.ts` (new Option C facade hook; defaults to `db` mode, cleanly extensible to `hybrid`)
  - `components/charts/trading-chart.tsx` (consume `useOhlcvFeed`; preserve `isFirstLoadRef` reset only on `(symbol, timeframe)` change; preserve `rightOffset`, `EventVerticalLine`, `DrawingLayer`, `linkTimeScales`)
  - Updated/new Jest tests: `__tests__/hooks/use-ohlcv-db-feed.test.ts`, `__tests__/components/charts/trading-chart.test.tsx`, `mtf-stacked-charts.test.tsx`, `ask-ai-button.test.tsx`, `use-mtf-overlay.test.tsx`, `__tests__/components/workspace/trading-workspace-chat.test.tsx`
  - `docs/handoffs/YYYY-MM-DD-terminal-chart-phase2b-client-feed.md`
- **Measurable Exit Gates (Phase 2B Completed 2026-11-29; 2B.1 M5 `limit=900` Pending):**
  - [x] `TradingChart` renders candlesticks from `GET /api/market-data/ohlcv` with zero Socket.IO connection attempts and zero CSP console violations in DB mode.
  - [x] Hidden tab pauses refresh; returning after a missed slot refreshes immediately; transient refresh errors preserve displayed candles.
  - [x] Periodic refresh updates candles without resetting user pan/zoom (`fitContent` runs only on initial load / symbol-or-timeframe change; pan-hold added for history scroll).
  - [x] Real browser verification (both M15 + M5 stacked panes, with M5 Overlay ON and OFF, PRO news lines + `rightOffset` margin, and TF lock) confirms candles align with M5 overlay and news lines in UTC (`78/78` × 3).
  - [x] `npx tsc --noEmit`, `npm run lint`, all affected chart/workspace/i18n/guard Jest suites pass `100%` (`277/277` + `90/90`).
  - [x] **Phase 2B.1 & 2B.2 (Completed 2026-11-29):** `M5` requests `limit=900` (`useOhlcvDbFeed` + `useMtfOverlay`), shared unpainted-frame pan-hold (`lib/charts/hold-chart-view.ts`) fixes `F1` (`300 px -> 0 px`) and `F3` (`0/10` jumps across all 3 timings inside data; `310/310` Jest PASS). Remaining documented limits (`F2` 375 px mobile `minBarSpacing`, `F4` `linkTimeScales` at oldest bar, and short-channel straddling edge case) await Davin sign-off to enter Phase 2C.
  - **Standing commit separation note (Davin, 2026-11-29):** The 9 Supply Chain files modified/added on 2026-11-29 (`.github/workflows/nestjs-services-ci.yml`, `money-service/{package.json,.npmrc}`, `operation-service/{package.json,.npmrc,nixpacks.toml}`, `railway-gateway/{package.json,.npmrc,nixpacks.toml}`) belong to Davin's separate Supply Chain work and MUST NOT be included in any Terminal Chart commit.

---

### Phase 2C — Independent Review, Full Verification & Authorized Production Smoke

- **Entry Gate:** Phase 2B Exit Gate approved by Davin + Antigravity.
- **Scope:**
  1. Fresh-context read-only code review checking all Phase 1 + 2A + 2B diffs against this Architecture Plan, `non-negotiables.md`, `i18n-compliance.md`, `database-traps.md`, and `EventVerticalLine` / `linkTimeScales` regressions.
  2. Full verification sweep (`npx tsc --noEmit`, `npm run lint`, `npm run test:ci`, `node scripts/agents/check-operating-docs.mjs` if state docs updated, plus CI build & bundle size check under 200 MB).
  3. **Only after Davin separately authorizes commit/PR/push/deploy:** live production smoke test on `davintrade.app/terminal` (PRO, M5 Overlay ON & OFF) and `davintrade.app/free` (FREE), confirming candlesticks render, zero CSP `ws://localhost:5001` violations, and timestamps match M5 overlay & news lines.

- **Status (2026-11-29):** merged to `main` as [PR #548](https://github.com/ripper7375/trading-alerts-saas-public/pull/548) (`1b156784`); Vercel and Railway commit statuses success; a signed-out production request to `/api/market-data/ohlcv` answers `401` with `Cache-Control: private, no-store`. **Phase 2C = PASS.** Item 3 (signed-in smoke test) **passed**: Davin verified `/free` and `/terminal` in browser screenshots. M15 and M5 candlesticks cover the same 75 h span on both pages; the M5 overlay lines align with the M15 candles to the newest bar; the Network tab shows HTTP 200 for `ohlcv` M15 `limit=300` and M5 `limit=900`; the console has no `localhost:5001` or CSP errors (only unrelated chat socket errors). Not part of that report: padlock, hidden tab, news lines, and view hold over a refresh with new data (needs an open market). Checklist: [Phase 2C handoff](../handoffs/2026-11-29-terminal-chart-phase2c-review-and-verify.md).

---

### Phase 3 — Line-Touch Alert Feed (`prices:*`) Remediation (Post-Phase 1 Check (a))

- **Entry Gate:** Phase 1 Check (a) evidence + Davin decision among 3A (private `mt5-service` on Thai Windows VPS), 3B (`railway-gateway` 5-min closed-bar `prices:*` publisher), or 3C (update `"Real-time line alerts are live"` copy across 19 dictionaries).
- Scoped and drafted as a dedicated milestone after Check (a) returns.

---

### Phase 4 — Future Hybrid Live Ticks (Option C → Option A2 / A1)

- **Entry Gate:** Thailand Windows VPS running cleanly + Phases 2C and 3 verified + dedicated ADR & explicit Davin sign-off on auth/CORS/TLS/timezone conversion.
- Preferred direction: **Path A2** (`mt5-service` private publisher → `<PROD_REDIS>` `prices:*` → `operation-service` `RealtimeGateway` WSS → `useOhlcvFeed` `hybrid` mode), keeping `useOhlcvDbFeed` as the permanent UTC history & outage fallback layer.
