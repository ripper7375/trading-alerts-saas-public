# Handoff: 2026-11-28-terminal-chart-phase1-step0-and-checks / Phase 1

Date: 2026-11-28, Asia/Bangkok (checks run about 16:30 to 16:40 UTC, a Saturday, market closed)
From / to: Claude Code (Executor) to Davin (Owner) and Antigravity (Advisor, Exit Gate review)
Task / order: [Architecture and plan](../architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md) §5, Phase 1 only
(Davin's authorization of 2026-11-28; no commit, push or deploy)
Phase/session: Milestone 1 of 4
Source: `D:\SaaS Project\trading-alerts-saas-public`, branch `main`, base and head `6827b0e5` (nothing committed)
Uncommitted review snapshot (SHA-256):

- `components/charts/trading-chart.tsx`: `edb68e935450a33060ed74a36fe77ccea43fee5094d66f0b3b50ba729ef800a9`
- `__tests__/components/charts/trading-chart.test.tsx`: `e4f0fc6a56926c10a97f84f8553fef29bd59191d3da73971eeed1310a525ceb0`

Status: Step 0 built and verified; Check (a) partly answered; **Check (b) `AWAITING DAVIN RUN`**. The Phase 1 Exit
Gate is therefore **not complete**.

## Needs from Davin

1. Run Check (b) (SQL below), or decide how the Executor may run it.
2. Run the Redis read in Check (a), or accept it as unverified.
3. Before deploying Step 0, read "Effect on users when Step 0 is deployed".

## Summary

- **Step 0 done.** The loading and error overlays now paint above the chart canvases. A real browser showed the
  message hidden before the change and visible after it.
- **Line alerts (inference, not observed):** the alert worker is running, but no publisher of `prices:*` was found, so
  line-touch alerts very likely cannot fire, while the UI says "Real-time line alerts are live". No alert of any kind
  was active in production at the time of the check.
- **Market data (indirect evidence):** the gateway has received no market-data batch since 2026-11-26 19:48 UTC.
  Candlesticks served from the database would be old until the pipeline runs again.

## Changed and verified

| Path                                                                               | Change                                                                                                       |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [trading-chart.tsx](../../components/charts/trading-chart.tsx)                     | `z-[15]` on the `isLoading` and `error` overlays, plus a comment on the stacking order. i18n keys unchanged. |
| [trading-chart.test.tsx](../../__tests__/components/charts/trading-chart.test.tsx) | Two regression tests (loading, error).                                                                       |
| This file                                                                          | New.                                                                                                         |

### Stacking order and why 15

Neither the chart's `relative` wrappers nor `lightweight-charts` creates a stacking context between the overlays and
the canvases, so the canvases (`z-index` 1 and 2, lightweight-charts 5.2.0) painted over an overlay with none.

| Layer                                                             | `z-index` |
| ----------------------------------------------------------------- | --------- |
| Chart canvases                                                    | 1, 2      |
| Watermark (ignores the pointer), drawing `Toolbar`, `AlertsPanel` | 10        |
| **Loading and error overlays**                                    | **15**    |
| Top-left `overlayBadge`, Free tier tools banner                   | 20        |

15 keeps the badge (the instant prompt trigger) and the "Upgrade to PRO" link clickable; `z-30` would have covered
both. `DrawingLayer`'s pointer surface has no `z-index`, so it is now under the overlay.

### Verification

| Command                                                                                                                | Cwd                | Exit         | Pass/fail/skip          | Evidence / limitation                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------ | ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| `npx jest <chart test> --coverage=false` before the fix                                                                | repo root          | not captured | 28 pass, **2 fail**     | Both new tests: `Expected: > 10, Received: NaN`                                                                |
| `npx tsc --noEmit`                                                                                                     | repo root          | 0            | pass                    | Root `tsc` does not type-check tests                                                                           |
| `npm run lint`                                                                                                         | repo root          | 0            | pass                    | 0 errors, 5 warnings, none in the changed files                                                                |
| `npx jest __tests__/components/charts/trading-chart.test.tsx`                                                          | repo root          | **1**        | 30 pass, 0 fail, 0 skip | Exit 1 is only the global coverage thresholds applied to a one-file run                                        |
| Same with `--coverage=false`                                                                                           | repo root          | 0            | 30 pass                 |                                                                                                                |
| `npx jest __tests__/components/charts __tests__/components/workspace/trading-workspace-chat.test.tsx --coverage=false` | repo root          | 0            | 231 pass, 12 suites     | Extra: the other suites that render the chart                                                                  |
| `npx prettier --check --end-of-line auto <two files>`                                                                  | repo root          | 0            | pass                    |                                                                                                                |
| Browser hit test, before the fix                                                                                       | scratchpad harness | 1            | **6 of 6 fail**         | `elementFromPoint` returned `CANVAS` in every pane; spinner hidden too                                         |
| Browser hit test, final code                                                                                           | scratchpad harness | 0            | 6 of 6 pass             | See below                                                                                                      |
| `git diff --stat` and `git status -s`                                                                                  | repo root          | 0            | pass                    | My changes: the two files above and this handoff. The other modified files were already dirty at session start |

The full `npm run test:ci` and `npm run build` were not run (not part of Phase 1; planned for Phase 2C).

**Browser check.** Headless Chromium 143.0.7499.4, 1280x800, light theme. Scenarios: `error` and `loading`, each for
the stacked M15 + M5 layout as PRO, the stacked layout as FREE, and a single non-stacked chart.

- At the centre of each message `elementFromPoint` returned the message `<p>` inside the overlay (computed `z-index`
  15), never `<canvas>`; the spinner centre also hit the overlay.
- FREE panes: with the watermark made hit-testable for one probe, the overlay was still on top.
- The PRO top-left badges and the FREE "Upgrade to PRO" link were still the hit target at their own position.
- Screenshots were inspected: both messages and the spinner are visible and legible.
- **Limitation:** this is a harness that bundles the real chart components and the repo's Tailwind build, with the
  socket hook, session, router, `next/link` and two server actions stubbed. It is not the signed-in app, not
  production, and not dark theme.

### Effect on users when Step 0 is deployed

- Production has no price-server URL, so after a deploy **both panes will permanently show "Error loading chart" /
  "Connection failed: websocket error"** until Phase 2B. That is technical text visible to every user.
- While either overlay shows, it also receives the pointer: no panning, zooming or drawing on that pane. A PRO user
  with M5 Overlay on today sees the three channel lines and can interact with them; they would then be dimmed by the
  50% background and not interactive.
- If that is unwanted before Phase 2B, either deploy Step 0 together with 2B, or (a change not made here) give the
  overlay `pointer-events-none` and only its message block `pointer-events-auto`.

## Check (a): line-touch alert feed

Read through the Railway connector (service configuration, variable **names** only, and logs). No writes, no restarts.

| Question                                          | Status                          | Evidence                                                                                                                                                                                            |
| ------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is the alert worker running?                      | **Verified**                    | `operation-service-worker` (start command `npm run start:worker`), deployment `2baaccba` `SUCCESS`; its 60-second checker logged up to 16:38 UTC                                                    |
| Is it subscribed to `prices:*`?                   | **Inferred, not observed**      | `main-worker.ts` awaits `worker.start()` (which runs `psubscribe`) before enabling the scheduler that is logging; a failure exits the process. The startup lines are no longer in the retained logs |
| Active alerts in production?                      | **Verified**                    | "Found 0 active alerts" on every tick read                                                                                                                                                          |
| Is `mt5-service` on Railway?                      | **Verified: no**                | None found in the six projects of the workspace. `flask-api` is an empty shell: no source, no variables, last deployment `FAILED` (2025-12-16)                                                      |
| Does `mt5-service` run anywhere else?             | **`UNAVAILABLE` (needs Davin)** | The [2026-11-27 handoff](2026-11-27-stack-d-handoff-and-vultr-cutoff.md) records the Windows VPS as destroyed. Not independently verified; other hosts cannot be seen from here                     |
| Is `ALERT_PUBLISH_ROOMS` set anywhere observable? | **Verified: no**                | Not among the variable names of `operation-service`, `operation-service-worker`, `railway-gateway`, `money-service` or `flask-api`. It is commented out in `mt5-service/.env.example`               |
| Any traffic on `prices:*`?                        | **`UNAVAILABLE` (needs Davin)** | No Redis or Railway CLI here, Redis is private, and no Redis credential was fetched                                                                                                                 |

Other facts found:

- `operation-service-worker` has **no GitHub source**: it was last deployed by upload on 2026-10-19, so a push to
  `main` does not update it. It therefore cannot contain `035c2456` (2026-10-24: a failed watch reload no longer ends
  the worker). The plan's guardrail about pushes deploying the Railway services does not cover this worker.
- The only `prices:*` publisher found in tracked source is still
  [redis_pub.py](../../mt5-service/app/redis_pub.py). The gateway does not publish it.
- The checker for basic alerts reads `market_data_v6` first for XAUUSD, so with old rows it would compare against an
  old close. Relevant to Phase 3.

**For Davin: read-only Redis commands** (production Redis console, `<PROD_REDIS>`). Run the last one only while the
market is open, for at least five minutes, then stop it with Ctrl+C.

```text
PUBSUB NUMPAT
INFO commandstats
PSUBSCRIBE prices:*
```

`PUBSUB NUMPAT` of 1 or more is consistent with a subscribed worker (it does not name the pattern). No message on
`prices:*` during market hours confirms that nothing publishes. Do not use `PUBLISH` to test.

If `mt5-service` is ever started on a Windows host, its log should contain "Starting background loop at boot for alert
rooms"; without that line `ALERT_PUBLISH_ROOMS` is empty.

## Check (b): production `market_data_v6`

**Status: `AWAITING DAVIN RUN`. No row count, price or timestamp in the table has been read.**

The Executor tried to run a `SELECT`-only script from this shell, using a connection string available on this machine
with the session forced read-only. The Claude Code permission classifier denied the command (`Unauthorized Access`)
before it ran. It was not retried and no other route to the database was tried.

**Indirect evidence only** (gateway HTTP logs and request metrics, not the database): the last
`POST /api/v1/market-data/batch` was at **2026-11-26 19:48:36 UTC** (status 200), and none followed up to about
16:40 UTC on 2026-11-28. The newest bar is therefore **expected** to be no later than about 2026-11-26 19:45 UTC.

### SQL to run

Tested on a throwaway local PostgreSQL 18 with made-up rows (syntax and shape only). Save as `check_b.sql` outside the
repository, then run it against the public URL of `<PROD_DB>` (from the Railway dashboard; do not paste it into a
file):

```powershell
$env:PGOPTIONS = '-c default_transaction_read_only=on'
```

```powershell
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' '<PROD_DB public URL>' -v ON_ERROR_STOP=1 -P pager=off -f check_b.sql
```

```sql
-- 1. Rows and time range
SELECT timeframe, count(*) AS rows, count(DISTINCT "timestamp") AS distinct_ts,
       count(DISTINCT terminal_id) AS terminals,
       min("timestamp") AS min_ts, to_timestamp(min("timestamp")) AT TIME ZONE 'UTC' AS min_utc,
       max("timestamp") AS max_ts, to_timestamp(max("timestamp")) AT TIME ZONE 'UTC' AS max_utc,
       to_timestamp(max(collected_at)) AT TIME ZONE 'UTC' AS last_collected_utc
  FROM market_data_v6
 WHERE symbol = 'XAUUSD' AND timeframe IN ('M5', 'M15')
 GROUP BY timeframe ORDER BY timeframe;

-- 2. OHLC sanity over every row (every count after "rows" should be 0, except possibly the last)
WITH b AS (
  SELECT *, CASE timeframe WHEN 'M5' THEN 300 ELSE 900 END AS period
    FROM market_data_v6 WHERE symbol = 'XAUUSD' AND timeframe IN ('M5', 'M15'))
SELECT timeframe, count(*) AS rows,
       count(*) FILTER (WHERE open IS NULL OR high IS NULL OR low IS NULL OR close IS NULL OR volume IS NULL) AS nulls,
       count(*) FILTER (WHERE 'NaN'::float8 IN (open, high, low, close)
                           OR 'Infinity'::float8 IN (open, high, low, close)
                           OR '-Infinity'::float8 IN (open, high, low, close)) AS non_finite,
       count(*) FILTER (WHERE high < low) AS high_below_low,
       count(*) FILTER (WHERE open NOT BETWEEN low AND high) AS open_outside,
       count(*) FILTER (WHERE close NOT BETWEEN low AND high) AS close_outside,
       count(*) FILTER (WHERE low <= 0) AS non_positive,
       count(*) FILTER (WHERE "timestamp" % period <> 0) AS off_grid,
       count(*) FILTER (WHERE collected_at < "timestamp" + period) AS written_while_forming
  FROM b GROUP BY timeframe ORDER BY timeframe;

-- 3. Latest 10 bars per timeframe (age_at_write_s below the period means a forming bar)
SELECT * FROM (
  SELECT timeframe, "timestamp", to_timestamp("timestamp") AT TIME ZONE 'UTC' AS utc,
         open, high, low, close, volume, cycle_id, collected_at,
         collected_at - "timestamp" AS age_at_write_s,
         (high >= low AND open BETWEEN low AND high AND close BETWEEN low AND high) AS ohlc_ok,
         row_number() OVER (PARTITION BY timeframe ORDER BY "timestamp" DESC) AS n
    FROM market_data_v6 WHERE symbol = 'XAUUSD' AND timeframe IN ('M5', 'M15')) t
 WHERE n <= 10 ORDER BY timeframe, "timestamp" DESC;

-- 4. Gaps in the 7 days up to the newest bar
WITH newest AS (
  SELECT timeframe, max("timestamp") AS max_ts FROM market_data_v6
   WHERE symbol = 'XAUUSD' AND timeframe IN ('M5', 'M15') GROUP BY timeframe),
bars AS (
  SELECT m.timeframe, m."timestamp" AS ts,
         lag(m."timestamp") OVER (PARTITION BY m.timeframe ORDER BY m."timestamp") AS prev,
         CASE m.timeframe WHEN 'M5' THEN 300 ELSE 900 END AS period
    FROM market_data_v6 m JOIN newest n ON n.timeframe = m.timeframe
   WHERE m.symbol = 'XAUUSD' AND m."timestamp" >= n.max_ts - 7 * 86400),
gaps AS (
  SELECT timeframe, to_timestamp(prev + period) AT TIME ZONE 'UTC' AS missing_from,
         to_timestamp(ts) AT TIME ZONE 'UTC' AS resumes, (ts - prev - period) / 60 AS minutes
    FROM bars WHERE ts - prev > period)
SELECT *, CASE
         WHEN extract(isodow FROM missing_from) = 5 AND minutes > 1440 THEN 'weekend'
         WHEN minutes = 60 AND extract(hour FROM missing_from) IN (21, 22) THEN 'daily halt'
         ELSE 'other' END AS kind
  FROM gaps ORDER BY timeframe, missing_from;
```

How to read it:

- `max_utc` later than `last_collected_utc` would mean bar times are ahead of UTC (broker time).
- A gap of kind `other` around the US Thanksgiving early close (2026-11-26) may be expected; check the rest.
- Newest row with `age_at_write_s` below 300 (M5) or 900 (M15) means a forming bar is stored (ADR-011, Phase 2A).

## Deviations

1. Check (b) was not run (permission denied, above). The Exit Gate item "Check (a) and Check (b) results are
   completely recorded" is met only for (a).
2. The required one-file Jest command exits 1 because of coverage thresholds; all its tests pass.
3. Browser verification used a scratchpad harness, not the running app (sign-in is required, and the Executor does not
   enter credentials).
4. Railway was read through the connector; the Railway CLI is not on this machine's PATH.
5. Beyond the order: the 12 related suites, the gateway ingest logs, and a throwaway local PostgreSQL cluster to test
   the SQL (stopped and deleted).
6. Subagents: 0. `.claude/state/**` was not modified. The checkpoint `pre-compact-checkpoint.md` was not touched.

## Open items / Phase 2A readiness

- **Entry gate not met:** it needs Check (b) to show usable M5 and M15 bars.
- **Data freshness:** with ingest stopped since 2026-11-26, a database-backed chart shows old candles until the Thai
  Windows VPS runs the collector. Phase 2B should decide what the user is told about stale data (new text needs all 19
  dictionaries).
- **Forming bar:** still undecided; it depends on Check (b) result 3.
- **Phase 3:** evidence so far points to no live publisher. The choice between 3A, 3B and 3C is Davin's; the Redis read
  above would settle the traffic question first.
- The plan's master tracker was not updated (outside the allowed write paths).

## Next action and ownership

Davin + Antigravity for Phase 1 Exit Gate review. Davin runs the Check (b) SQL (and optionally the Redis read) and
passes the output back. Phase 2A has **not** been started. Nothing is committed, pushed or deployed. Shared state files
are for the owning agent to update later.
