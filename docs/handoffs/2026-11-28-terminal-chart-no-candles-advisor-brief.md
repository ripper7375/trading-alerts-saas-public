# Advisor brief: the terminal chart shows no candlesticks (2026-11-28)

**From:** Claude Code (Executor). **To:** Antigravity (Advisor). **For:** Davin (decision).

**Status:** diagnosis only. No application code, setting or infrastructure was changed. Observed on production
`davintrade.app/terminal` on Saturday 2026-11-28 (market closed). Code read at local `main`, commit `6827b0e5`.

**Request to the Advisor:** please explain this to Davin in Thai, help Davin decide on the questions in section 6, and
then draft the prompt for the Executor (section 8).

## 1. What Davin saw

The same page looked different on two computers. Computer 2 showed three straight lines on the upper (M15) chart.
Computer 1 showed an empty chart: no lines, no price axis, no time axis.

## 2. Summary in plain words

There are two separate matters.

1. **The difference between the two computers is not a fault.** The two computers were signed in to two different
   accounts. One account has the "M5 Overlay" button on, the other has it off.
2. **The real fault: candlesticks do not load at all, on either computer.** The production web page was never given the
   address of the price server, so each browser tries to find a price server on the user's own computer, and the
   browser's security rule blocks that attempt. The error message exists but is hidden behind the chart.

The three lines on computer 2 are not candlesticks. They come from a different data path (the database), which works.

## 3. Findings and evidence

### F1. The lines depend on a per-account preference (verified; expected behaviour)

- The button is stored as `UserPreferences.m5OnM15`, default `false`
  ([useMtfPreference.ts](../../components/charts/mtf/useMtfPreference.ts),
  [defaults.ts](../../lib/preferences/defaults.ts)).
- On computer 1, `GET /api/user/preferences` returned `m5OnM15: false` and the page never requested
  `/api/market-data/channel` (the overlay data).
- Computer 2's screenshot shows the button on. Its stored value was not read.
- With no candlesticks and the overlay off, the chart library has no data, so it draws no axes either.

### F2. Production has no price-server address (verified in the browser; Vercel settings not opened)

- [use-ohlcv-socket.ts](../../hooks/use-ohlcv-socket.ts) (lines 75-76) reads `NEXT_PUBLIC_MT5_WS_URL` and falls back to
  `http://localhost:5001`.
- The production JavaScript still holds that unreplaced read and the fallback, which means the variable was not set when
  the site was built.
- It is not caused by the bracket notation `process.env['...']`: another variable read the same way
  (`NEXT_PUBLIC_AUTH_BRIDGE_ENABLED`) was replaced in the production login page. This is an inference from the built
  files.

### F3. The browser blocks the connection (verified)

- The browser reported a Content Security Policy violation: `ws://localhost:5001/socket.io/`, directive `connect-src`,
  enforced.
- `connect-src` in [next.config.js](../../next.config.js) (line 143) lists no price-server host at all. So setting the
  Vercel variable **alone would not be enough**.

### F4. The error message is invisible (verified; UI bug)

- Both chart panes contain "Error loading chart" / "Connection failed: websocket error".
- The element on top at the position of that message is the chart `<canvas>`.
- In [trading-chart.tsx](../../components/charts/trading-chart.tsx) (lines 508-528) the error overlay has no `z-index`.
  The loading spinner is built the same way, so it is probably hidden too (not observed).

## 4. Possible wider impact: line-touch alerts (NOT verified, please do not state it as fact)

- The alert engine listens on the Redis channels `prices:*`
  ([alert-worker.service.ts](../../operation-service/src/alert-engine/alert-worker.service.ts), line 74).
- The only publisher of those channels found in the tracked source is the same MT5 Flask service
  ([redis_pub.py](../../mt5-service/app/redis_pub.py), called from
  [websocket.py](../../mt5-service/app/websocket.py)).
- That service publishes a symbol and timeframe only if a browser is subscribed to it or it is listed in the service's
  `ALERT_PUBLISH_ROOMS` setting. Browsers cannot subscribe today (F2, F3).
- Therefore: if the service is not running, or runs with `ALERT_PUBLISH_ROOMS` empty, line alerts cannot fire, although
  the terminal page says "Real-time line alerts are live".
- Neither the running service, that setting, nor the Redis traffic was checked. **This should be checked first**,
  because it affects a feature users are told is working.

## 5. Options

### Step 0, independent of the option chosen: make the error visible (F4)

Give the error and loading overlays a `z-index` in `trading-chart.tsx` and add a test. Small, low risk, no
infrastructure. It does not bring the candlesticks back; it makes the failure visible. It may be worth deciding what a
user should read instead of the technical text "websocket error".

### Option A: keep the current design (browser connects to the MT5 Flask service)

Needed, all of them:

1. The Flask service running on a Windows host with a logged-in MT5 terminal (it uses the `MetaTrader5` library).
2. A TLS address (`wss://`). An HTTPS page cannot use plain `ws://` to a public server.
3. A security sign-off is required before the service is exposed to browsers.
4. `NEXT_PUBLIC_MT5_WS_URL` set on Vercel, the host added to CSP `connect-src`, and a redeploy.
5. With the market open, a time check: the service forwards MT5 bar times unconverted
   ([indicator_reader.py](../../mt5-service/app/services/indicator_reader.py)), possibly broker time instead of UTC.

- **For:** live ticks (the service checks every 0.25 s).
- **Against:** the most work; a Windows host reachable from the public internet; auth and CORS changes need Davin's
  explicit sign-off.

### Option B: serve candlesticks from the database, as the M5 lines already are

- The table `market_data_v6` already has `open`, `high`, `low`, `close`, `volume` per symbol, timeframe and timestamp
  ([schema.prisma](../../prisma/market-data/schema.prisma), model `MarketDataV6`). The terminal shows only XAUUSD M15
  and M5, which are the timeframes the channel route serves from this table.
- Add a signed-in API route that returns the bars; the chart asks again shortly after each 5-minute slot.
- **For:** no public Windows host, no CSP, CORS or Vercel-variable change; the same data source as the overlay lines.
  The schema documents timestamps as Unix UTC.
- **Against:** updates about every 5 minutes plus processing time, not tick by tick. FREE-tier access must be decided
  (the channel route is PRO only, the chart is shown to both tiers). It does **not** repair line alerts (section 4).
- **Unverified precondition:** that production holds recent and complete M5 and M15 bars. No database was read.

### Option C: B first, live ticks later

Ship candlesticks from the database now, and decide the live feed (and the price source for alerts) separately.

### Executor recommendation

1. Do step 0.
2. Before choosing, run two read-only checks: (a) is the Flask service running, what is in `ALERT_PUBLISH_ROOMS`, and
   does anything arrive on `prices:*`; (b) how recent and complete are the XAUUSD M5 and M15 bars in production.
3. If (b) is good, take option C. It is the smaller and safer way to get candlesticks on screen. Treat the answer to
   (a) as its own item, urgent if line alerts turn out not to fire.

## 6. Decisions for Davin

1. Fix the hidden error message now (step 0)?
2. Must the chart move tick by tick, or is an update every 5 minutes acceptable for launch?
3. Is the MT5 Flask service meant to be part of the launch, and where should it run?
4. If option B or C: do FREE users get candlesticks from the new route?
5. Approve the two read-only checks, and say who runs the ones that need server or database access.

## 7. Not verified

- Vercel environment settings (not opened: the Vercel connector lacks access to the project's team).
- Whether the MT5 Flask service runs anywhere, and its settings.
- Contents and freshness of `market_data_v6` in production.
- Behaviour while the market is open, including the time offset.
- Computer 2's stored preference.

## 8. What the Executor prompt should state

- Which of step 0 and options A, B or C are in scope for this session (one verifiable unit per session).
- Which read-only checks are approved, and how the Executor may reach the server or database.
- Branch, commit, push and deploy permissions. Nothing is committed unless Davin asks.

## Related notes

- The finding is recorded in [waiting-on.md](../../.claude/state/waiting-on.md), "Terminal chart live feed time base &
  CSP" (edited 2026-11-28, uncommitted, as is this brief).
- Earlier record of the suspicion: [chart news lines hand-off](2026-11-28-chart-news-lines.md).
- Seen during the check, unrelated, not fixed: the X profile picture is blocked by CSP `img-src` (`pbs.twimg.com`); a
  prefetch of `/api/chart/download` returns 503 and is blocked by `connect-src` on page load (whether clicking "PNG
  Download" works was not tested).
