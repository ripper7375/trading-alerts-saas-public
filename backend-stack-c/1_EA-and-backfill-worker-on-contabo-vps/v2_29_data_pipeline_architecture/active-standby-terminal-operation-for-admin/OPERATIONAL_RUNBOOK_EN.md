# Administrator Operational Runbook: MT5 Terminal Active / Hot-Standby Promotion & Failover

## MT5 Terminal Promotion Operational Runbook (English Edition)

**Reference Documents:**

- Architectural Design: [`ACTIVE-STANDBY-TERMINAL-ARCHITECTURE.md`](../ACTIVE-STANDBY-TERMINAL-ARCHITECTURE.md)
- Work Completion Manifest: [`active-standby-terminal-manifest-work-completion.md`](../active-standby-terminal-manifest-work-completion.md)
- Core Runbook: [`docs/runbooks/mt5-terminal-promote.md`](../../../../docs/runbooks/mt5-terminal-promote.md)
- Automated Promotion Tool: [`promote_terminal.bat`](./promote_terminal.bat), a thin menu over these tools in the same folder:
  [`switch_collector_terminal.py`](./switch_collector_terminal.py) (the only code that changes the service, and only its `--export-dir`),
  [`verify_terminal_exports.py`](./verify_terminal_exports.py) (read-only readiness check of a terminal) and
  [`generate_frozen_preset.py`](./generate_frozen_preset.py) (frozen-baseline presets)
- Updated 2026-11-10 against the live code and the Stage B3 run (sections 1 to 7 corrected, sections 9 and 10 added), and on 2026-11-14 after the first runs on the VPS (A's real layout, the live service string, the build of B), and on 2026-11-21 after the dry rehearsal (9.8 and 10.4). Hand-off:
  `docs/handoffs/2026-11-10-stack-d-b3-terminal-b-standby-prep.md`. **Run on the VPS so far:** the verifier, `switch_collector_terminal.py status`, the calendar exporter fix, and the build and verification of B (section 9, with the corrected recipe). **Not run on the VPS yet:** `plan` and `apply` of the switch tool and the menu (the tool was changed after its first run), the watchdog, the frozen presets, the scratch collector run, any promote or rehearsal.

---

## 1. Executive Summary & Architecture Overview

In the v6 market data pipeline, MetaTrader 5 (MT5) calculates EDT indicators whose anchors and parameters must be retuned as financial markets form new price centroids.

Historically, retuning directly on a single production terminal caused ~3,000 historical bars (approx. 2.2 weeks on M5) to be silently recomputed and overwritten in the database without prior verification or audit trails.

To eliminate unverified mutations and downtime, the system implements an **Active / Hot-Standby Architecture** across a **three-terminal topology**:

| Terminal       | Roles & Payloads                                                                                                                                        | Alternates?                  | Standard Export Path                                                                                           |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------- | :------------------------------------------------------------------------------------------------------------- |
| **Terminal A** | 30 EDT indicator attachments (15 M5 + 15 M15, spread over 8 XAUUSD chart tabs: 4 × M5 and 4 × M15) + Economic Calendar exporter + Symbol Specs exporter | **Yes (Active ↔ Standby)**  | `C:\MT5\MQL5\Files`, a junction to A's real data folder under AppData (section 9.1). Not renamed to `C:\MT5-A` |
| **Terminal B** | Identical to A, attachment for attachment and input for input                                                                                           | **Yes (Active ↔ Standby)**  | `C:\MT5-B\MQL5\Files`, a portable terminal (section 9.3)                                                       |
| **Terminal S** | 8 × Lightweight OHLCV Exporters (EURUSD, USDJPY, GBPUSD, AUDUSD, NZDUSD, USDCAD, USDCHF, XAUUSD)                                                        | **Never (Permanent Static)** | `C:\MT5-S\MQL5\Files`. **Not built as of 2026-11-10**: see section 7, Issue 2                                  |

### Core Mechanical Principles:

1. **Single Point of Ingestion:** The ingestion daemon (`MT5Collector`) consumes files from a single directory, set by `--export-dir`. **On the live service that argument is absent** (checked on the VPS on 2026-11-14: its `AppParameters` is only `C:\Scripts\collector\export_collector_validator_v2.py`), so the collector uses the default written in its script, which is terminal A.
2. **Promotion Mechanism:** Promoting the standby terminal consists solely of pointing the collector at the standby terminal's `MQL5\Files` folder and restarting `MT5Collector`. On the live service that means **adding** `--export-dir C:\MT5-B\MQL5\Files`; going back means **removing** it again.
3. **Decoupled Currency Index Engine:** The `DavinTradeCurrencyIndexEngine` service reads `CGI_EXPORT_DIR`, which points permanently at **Terminal S**. It is completely isolated and must never be altered during a promotion.
4. **Renderer Independence:** `MT5Renderer` reads directly from SQLite (`xauusd.db`), not the export directory, and operates without interruption during promotions.
5. **Terminal names.** The gateway names a terminal after the folder that holds `MQL5`: `C:\MT5\MQL5\Files` is `MT5`, `C:\MT5-B\MQL5\Files` is `MT5-B` (`terminal_label()` in the collector and the push worker). That name is the `terminal_id` of every cycle manifest, and a change of it is one of the three things the gateway reads as a promote (section 10.1).
6. **What the collector requires.** For each of M5 and M15 it needs all 15 per-bar exports (section 9.4 lists them). If one file is missing it rejects the whole cycle ("missing export files"). The statistic files, the calendar and the symbol specs are best-effort: when absent they stop **silently**.

---

## 2. Four Mandatory Preconditions

Never initiate a promotion without verifying all four preconditions:

1. **Hot Standby Verification:**
   - The standby terminal must be **actively running**, charts connected to broker live feeds, and indicators generating ticks. A closed or frozen terminal will trigger a stale directory rejection.
2. **Export Freshness (all 56 files, not one):**
   - Run menu **[6]** of `promote_terminal.bat`, or `python verify_terminal_exports.py --dir C:\MT5-B\MQL5\Files`. It checks the 30 indicator files (15 sources × M5 and M15), the 24 `_Statistic.txt` files, `EconomicCalendar.txt` and `SymbolSpecs_XAUUSD.txt`. Each indicator file must be younger than 120 s, its newest bar must be current, and the OHLCV file must hold the pipeline's 3,000 bars.
   - It ends with `RESULT: PASS` or `RESULT: FAIL`. Never promote on a `FAIL`: one missing or stale file is enough for the collector to reject every cycle, or to stop the calendar or the symbol specs without any error.
   - The earlier check ("any one `.txt` younger than 15 minutes") could not see one dead file among 55 live ones, and has been replaced.
3. **Visual Confirmation:**
   - The administrator must visually inspect and validate indicator plots and anchor points directly on the standby terminal's MT5 charts. The database does not validate indicator aesthetics or mathematical validity.
4. **Active Terminal Integrity (Rollback Insurance):**
   - Ensure the currently active terminal is healthy. Immediately after promotion, this terminal becomes your sole rollback fallback. Never promote if the active terminal is already in a failed state.

---

## 3. Operational Workflow (Step-by-Step)

### Step 1: Access the Windows VPS

1. Launch **Remote Desktop Connection (`mstsc.exe`)** from your management workstation.
2. Connect to the VPS using your administrator credentials.

---

### Step 2: Retune Indicators on the Standby Terminal

1. Open the MetaTrader 5 instance of the **Standby Terminal** (e.g., if Terminal A is currently Active, open **Terminal B**).
2. Adjust the necessary indicator parameters and reposition anchors according to market conditions.
3. Verify that the indicator curves render cleanly and logically across both M5 and M15 charts.

---

### Step 3: Execute the Promotion via `promote_terminal.bat` (Recommended)

To eliminate manual syntax mistakes, use the automated promotion script. It runs **on the VPS**, because it calls `nssm` and reads the service's registry key; it cannot work from your own PC.

1. Copy the **files inside** the `active-standby-terminal-operation-for-admin` folder (not the folder itself) from your own PC to the VPS once, through the RDP session, so that they sit **directly in `C:\Scripts\admin\`**, for example `C:\Scripts\admin\promote_terminal.bat`: the commands in this runbook use those paths. Create `C:\Scripts\admin\` first if it does not exist. At least `promote_terminal.bat`, `switch_collector_terminal.py`, `verify_terminal_exports.py` and `generate_frozen_preset.py` are needed; the test files do not run on the VPS and the runbooks are only for reading. The batch file finds its Python tools next to itself. Edit the configuration block at the top of the `.bat` only if your paths differ (`DIR_TERMINAL_A` defaults to `C:\MT5\MQL5\Files`, `DIR_TERMINAL_B` to `C:\MT5-B\MQL5\Files`, `PYTHON_EXE` to `C:\Python311\python.exe`).
2. Right-click **`promote_terminal.bat`** and select **"Run as administrator"**.
3. The interactive console reads the live service and displays the current state:

   ```text
   ============================================================================
           MT5 COLLECTOR ACTIVE / HOT-STANDBY PROMOTION TOOL (v2.29)
   ============================================================================

   [Current state]
     Service         : MT5Collector
     Reads exports   : C:\MT5\MQL5\Files
     Active terminal : A    gateway terminal_id: MT5

   ============================================================================
   Select Action:
     [1] Switch ingestion to Terminal A   C:\MT5\MQL5\Files
     [2] Switch ingestion to Terminal B   C:\MT5-B\MQL5\Files
     [3] Show the recent collector log
     [6] Check one terminal's export files            read-only
     [7] Compare Terminal B with Terminal A           read-only: bars and configuration
     --- Frozen baseline: do this BEFORE promoting ---
     [4] Generate frozen .set presets
     [5] Verify that a terminal reports FROZEN
     [0] Exit
   ============================================================================
   * Terminal A is active. To promote the standby, choose [2].
   ```

4. Enter **`2`** (or the target terminal) and press **Enter**. The tool first prints the **plan**: the service's current `AppParameters` and the string it would write. Only the `--export-dir` argument differs: on the live service it is **added** for B and **removed** again for A, and every other character is kept exactly as the live service has it. Nothing has changed yet.
5. The script then runs two **pre-flight checks**:
   - **Export check** (`verify_terminal_exports.py`): every one of the 56 files of the target, each indicator file under 120 s old, the newest bar current, 3,000 OHLCV bars, the new statistic sections, the calendar and the symbol specs. If it fails, the prompt asks for the word **`FORCE`** instead of `Y`, so a casual keystroke cannot switch to a terminal that is not ready.
   - **Frozen-baseline check** (`generate_frozen_preset.py --verify`): informational. A terminal that is not frozen keeps refitting its channel and rewriting about 3,000 bars of history; that is fine for a rehearsal and not what the frozen-baseline design wants in production.
6. When prompted, type **`Y`** (or **`FORCE`**) and press **Enter**. Anything else cancels and changes nothing.
7. The script then (`switch_collector_terminal.py apply`):
   - Saves the current `AppParameters` to `C:\Scripts\logs\promote_backups\MT5Collector_AppParameters_<timestamp>.json`, and refuses to go on if it cannot.
   - Runs `nssm set MT5Collector AppParameters "<the new string>"`, then reads the value back from the registry and stops, **without restarting**, if the service does not hold exactly what was intended.
   - Restarts `MT5Collector`, confirms the service is `RUNNING`, and prints the exact manual commands that restore the previous state.
   - Shows the tail of the collector's logs (see section 4: Python logging writes to the **stderr** log).

---

### Alternative: Manual CLI Promotion (Fallback)

If the batch script is unavailable, execute the commands manually in an elevated PowerShell session:

1. Inspect current parameters:
   ```powershell
   nssm get MT5Collector AppParameters
   ```
   On the live service (checked 2026-11-14) this prints only the script, `C:\Scripts\collector\export_collector_validator_v2.py`, with no argument at all. (`nssm get` prints UTF-16 when its output is redirected: read it on the screen, or use `python switch_collector_terminal.py status`.)
2. Write the string back wholesale (`nssm set ... AppParameters` replaces the whole value, so every argument must be repeated). **Copy the string printed by step 1 and change only the `--export-dir` argument.** Do not type the string from memory or from an example: the script path and the other arguments must be the live service's own. For the live string, to **B** (the argument is added):
   ```powershell
   nssm set MT5Collector AppParameters "C:\Scripts\collector\export_collector_validator_v2.py --export-dir C:\MT5-B\MQL5\Files"
   ```
   and back to **A** (the original string, without the argument):
   ```powershell
   nssm set MT5Collector AppParameters "C:\Scripts\collector\export_collector_validator_v2.py"
   ```
   (An earlier version of this runbook showed `C:\Scripts\export_collector_validator_v2.py --export-dir ... --db ...`, taken from the order and not from the VPS: that file does not exist. The live service has no `--export-dir`, no `--db` and no `--timeframes`; it runs on the defaults written in its script.)
3. Restart the service:
   ```powershell
   nssm restart MT5Collector
   ```

> [!CAUTION]
> **Never execute `install_services.bat` to apply a switch.** Batch installation files overwrite environment variables (`AppEnvironmentExtra`), replacing real production credentials with placeholder defaults and breaking push worker ingestion.

---

## 4. Verification & Ingestion Dynamics

### Verification via Collector Logs

Read the collector's log. **Python's `logging` writes to stderr**, so with the stock NSSM setup (`AppStderr` = `C:\Scripts\logs\collector.err.log`, `AppStdout` = `collector.log`) the lines below are in the **`.err.log`** file, not in `collector.log`. Menu **[3]** of the batch file shows both, whatever the service's real log paths are.

1. **Startup Signature:**
   Confirm the ingestion directory has shifted to the new terminal:
   ```text
   🚀 Export collector v2 (v6 pipeline) — db=C:\Scripts\database\xauusd.db exports=C:\MT5-B\MQL5\Files tfs=['M5', 'M15']
   ```
2. **Cycle Execution (Within 5 Minutes):**
   Verify the subsequent cycle passes validation and successfully promotes:
   ```text
   📥 Cycle 10203 (M5, slot 1794321600, attempt 1): collecting
   ✅ Cycle 10203 validated — 3000 bars promoted
   ```

### User-Facing Behavior (Progressive Repaint)

- **Zero Downtime:** Client connections and API gateways experience no outage.
- **History Replay Window:** Re-anchoring triggers a full recalculation of ~6,000 rows across M5/M15 windows. `promote_cycle` sets `synced_at = NULL`.
- **Sync Speed (not measured):** The design estimate was ~500 rows per 30-second cycle, **5–6 minutes** for the whole window. The live push worker sends rows one HTTP POST at a time (the 2026-11-10 Stage B2 measurement: a median of 273 s from slot to READY, against the 120 s ADR-012 threshold) and every cycle re-queues the whole window again, so the window can stay mixed for **hours, and by session B's simulation for days**. See section 10.1.
- **Newest Bars First:** Since the Stage D push worker (build step 2, part 3) each cycle sends its newest 288 M5 and 96 M15 closed bars, and each timeframe's newest row, **first**, then the cycle manifest, and only then the rest of the window oldest-first. After a promote the bars the sensors read change first, and the older bars repaint behind them.

---

## 5. The Standby Discipline Rule

> [!IMPORTANT]
> **Do not modify or shut down the demoted terminal immediately after promotion!**

- When Terminal B is promoted to Active, **Terminal A instantly becomes the Hot Standby**.
- Terminal A represents your **only immediate rollback mechanism**.
- Allow Terminal A to continue running untouched for at least **15–30 minutes** until Terminal B's production stability is definitively verified.
- Only after full verification is Terminal A released for subsequent retuning cycles.

```text
  [Terminal A: Active]   --> Admin tunes Terminal B
                                |
                              Promote
                                v
  [Terminal B: Active]   --> Terminal A frozen as rollback insurance
                                |
                              Verified stable in production
                                v
  [Terminal A: Released] --> Available as next tuning sandbox
```

---

## 6. Emergency Rollback Procedure

If anomalous indicator calculations or ingestion rejections occur:

1. Launch **`promote_terminal.bat`** (Run as Administrator).
2. The tool detects Terminal B as Active and prompts to switch back to Terminal A.
3. Select **`1`**, verify the pre-flight check, and type **`Y`**.
4. `MT5Collector` will point back to `C:\MT5\MQL5\Files` (the `--export-dir` argument is removed again, so the string is the original one) and restart. (Equivalent by hand: `python switch_collector_terminal.py apply --to A`, or restore the string saved in `C:\Scripts\logs\promote_backups\`, which the switch printed as a ready-to-paste `nssm set` command.)
5. Ingestion resumes from Terminal A's exports. **A rollback is another promote, not a restore**: the terminal name changes again, so the gateway records a second `PROMOTE` event and the window counts as mixed again until it has been re-pushed (section 10.1). The values the chart showed between the two switches are not kept anywhere.

---

## 7. Common Gotchas & Troubleshooting

### Issue 1: Stale Export Directory Warning in Logs

```text
newest bar <ts> is <n>s behind cycle slot <ts> (max 600s) — stale export directory
⛔ Cycle slot <ts> (M5) gave up after 3 attempts
```

- **Cause:** The standby terminal was closed, frozen, or disconnected from the trade server (Cold Standby).
- **Remedy:** Roll back to the previous terminal immediately. Investigate the MT5 terminal window, confirm broker connectivity, and ensure the EA/Indicator exports are firing every minute.

### Issue 2: Currency & Gold Index Widget Disappears

- **Cause:** `CGI_EXPORT_DIR` was mistakenly altered to point to Terminal A or B.
- **Remedy:** Ensure `DavinTradeCurrencyIndexEngine` points strictly and permanently to Terminal S (`C:\MT5-S\MQL5\Files`).
- **Terminal S does not exist yet (2026-11-10).** Until it does, the engine reads whatever directory its `CGI_EXPORT_DIR` names, which `install_currency_gold_index_engine_service.bat` sets to `C:\MT5\MQL5\Files`, that is terminal A's. Look at it before you build anything, and print **only that one variable**: the service's environment also holds the gateway API key and URL, so never run a plain `reg query ... /v AppEnvironmentExtra` where its output can be pasted, shared or screenshotted (section 9.1 has the command). If it points at A, the OHLCV charts of the currency-index lane live on A, and **they must not be copied to B** (B carries only the alternating surface, section 9.4; if the clone brings them, close them in B, section 9.3). A promote then leaves them running on the demoted A, which keeps working as long as A stays open. Building S is a separate piece of work, not part of Stage B3. **Checked on the VPS on 2026-11-11: the service `DavinTradeCurrencyIndexEngine` is not installed, and A's folder holds no OHLCV file of any FX pair, so this lane is not live and there is nothing to protect yet.**

### Issue 3: Economic Calendar Stops Ingesting

- **Cause:** `EconomicCalendarExport_v2_29.mq5` was omitted from one of the alternating terminals.
- **Remedy:** Attach the calendar exporter EA to both Terminal A and Terminal B. Its five inputs are right at their defaults on both terminals, so it operates identically on both.
- **Found on 2026-11-11 on terminal A itself (the operator confirmed it): the EA had been removed from the charts by hand**, so nothing refreshed `EconomicCalendar.txt` (it was 9.8 days old, last written 2026-11-01 03:59 UTC). **Put it back while XAUUSD is closed**, so that nothing on A is touched while live cycles run. The collector reads the new file only at its first cycle after the open (it skips every cycle while the market is closed), appends the several hundred releases it has not seen, and the push worker sends them in batches of 120 right after the prices of that cycle: a one-off at the first open. File, New Chart, XAUUSD, and set the period to H1 so that the chart does not join the 8 indicator tabs; open the Navigator (Ctrl+N), Expert Advisors, and drag `EconomicCalendarExport_v2_29` onto the new chart; leave every input at its default (900 s, 2 days back, 14 days ahead, all currencies, `EconomicCalendar.txt`). The Algo Trading button must be green and the chart must show the EA's icon. The Experts tab should print `EconomicCalendarExport: started, every 900s, window -2d/+14d, out=EconomicCalendar.txt` and then `events written`; if it says `terminal not connected`, the next try is 15 minutes later. Then File, Profiles, Save As with the profile's current name, so that the chart survives a restart, and run `verify_terminal_exports.py --dir C:\MT5\MQL5\Files`: the `calendar` line must be PASS. On A, do this **before** you clone it to B (section 9.3), so that B inherits the chart. The default look-back is 2 days, so the `actual` figures of the releases published while the EA was off are never captured; the product reads upcoming releases only, so leave the inputs alone.
- **Causes to check on any terminal**, in each of which the EA leaves the previous file in place and says so only in the **Experts log**, so it is silent everywhere else: the EA is not attached or not running; the terminal is not connected; `CalendarValueHistory` fails or returns 0 events; the rename of the temporary file fails. On this VPS `C:\MT5\MQL5\Logs` holds no log after 2026-09-11 (checked 2026-11-11), so read the **Experts tab of the running terminal** (View, Toolbox, Experts) and, where logs exist, `C:\MT5\MQL5\Logs\<date>.log`, for lines that start with `EconomicCalendarExport:` (`started, every 900s`, `events written`, `terminal not connected`, `CalendarValueHistory failed err=`, `0 events in window; previous export left intact`, `rename failed`), and on the charts for the EA's icon. `verify_terminal_exports.py` reports it as `calendar` and fails when the file is older than 1,800 s.

### Issue 4: Broker Figures (Symbol Specs) Stop Refreshing

- **Cause:** `SymbolSpecsExport_v2_29.mq5` was omitted from one of the alternating terminals, or was attached less than about 30 minutes ago. It writes nothing until it holds 30 spread samples taken while quotes are live (one per 60 s), so it cannot warm up while XAUUSD is closed. `stage_symbol_specs()` returns `'NO_FILE'` when `SymbolSpecs_XAUUSD.txt` is absent, by design, so nothing errors; the figures just go stale, and Report 2 stops being offered once the newest row is a week old.
- **Remedy:** Attach it to an XAUUSD chart on **both** terminals, early, while the market is open. `verify_terminal_exports.py` reports it as `symbol specs` and fails while the file is missing or older than 600 s.

---

## 8. Frozen Baseline & the Centroid Watchdog (added 2026-09-18)

Two changes to the workflow above. Both are **optional until you turn them on** —
with `InpProjectionMode` left at its default, everything in sections 1–7 behaves
exactly as before.

### 8.1 What changed, and why you would want it

**Before.** The ACTIVE terminal kept re-fitting its centroid regression on every
bar. Each pass rewrote `Base_FL`, `UOEDT` and `LOEDT` for roughly 3,000 historical
bars in place — so end users saw charts redraw with no announcement, and stored
history was not what users actually saw at the time. You also had to watch
MetaTrader yourself to notice a new centroid forming.

**After.** The ACTIVE terminal projects the line you approved straight forward and
stops recalculating the past. A background service watches the STANDBY terminal
and messages you once when a genuinely new centroid has formed and settled.

What stays live on the ACTIVE terminal: candles, SSA, SSA crossings (arrow 171),
the 108/119 fractals, ZigZag and the Z-score candles. **Only the channel freezes.**

### 8.2 The promotion workflow, with freezing

The order below is enforced by `promote_terminal.bat`, which now refuses to
promote quietly to a terminal that is not frozen.

| Step | Where                                | What                                                             |
| :--- | :----------------------------------- | :--------------------------------------------------------------- |
| 1    | `promote_terminal.bat` → **[4]**     | Generate `*_FROZEN.set` from the terminal you are promoting      |
| 2    | **MetaTrader, by hand**              | Load each preset into its indicator                              |
| 3    | `promote_terminal.bat` → **[5]**     | Verify the terminal really reports `FROZEN`                      |
| 4    | `promote_terminal.bat` → **[1]/[2]** | Point the collector at it (the original section 3 procedure)     |
| 5    | **MetaTrader, by hand**              | Load `DAVINTRADE_DYNAMIC.set` into the terminal you just demoted |

**Step 2 cannot be automated, and you should be suspicious of anyone who says it
can.** MetaTrader offers no way for an outside program to change a running
indicator's inputs. For each of the 7 centroid indicators on the chart:

> right-click the indicator → **Properties** → **Inputs** tab → **Load** →
> pick the matching `*_FROZEN.set` from `C:\Scripts\presets` → **OK**

**Do not skip step 3.** Loading 7 presets by hand across 2 timeframes is 14
operations, and missing one is the single most likely thing to go wrong here. A
missed indicator does not look broken — it just keeps repainting. Step 5 prints
`ALL FROZEN` or names exactly which ones are not.

**Step 5 matters too.** The terminal you just demoted is now the hot standby, and
its job is to hunt for the next regime. Left frozen, it will never find one.

### 8.3 The Centroid Watchdog

Install once with `install_centroid_watchdog_service.bat`. It only reads `.txt`
files and posts to a webhook — it touches no database and cannot affect data
collection.

**On first start it prints 14 "seeded" lines and sends nothing. That is correct.**
The centroids already on your screen are not news; without seeding, every restart
of the service would announce them as new.

**What an alert means.** A centroid that did not exist before has appeared on the
standby and survived 2 closed bars with at least 6 points in its cluster. The
message also tells you how far the candidate line has moved from the one you
approved — slope change, R², channel width. That is your cue to look at the
standby chart and decide whether to promote. It is **not** an instruction to
promote.

**Two alerts you will see that are not about centroids:**

- _"Standby MT5 terminal is not exporting"_ — the standby died, or its charts were
  detached. Centroid watching is blind until you fix it. This alert exists because
  a frozen export file looks exactly like a market that simply is not forming
  centroids.
- Nothing at all for days — that is normal. Regimes do not change often.

**A centroid that is days old is not news either.** On 18 to 20 November 2026 the
log-only Watchdog wrote 8, 37 and 3 alerts, and most of them announced centroids
2.6 to 38 days old, with a slope change of 0.0 %: probably a new extreme in the window
reshuffles the clusters, and the centre of mass of an old centroid then moves by more
than the 1-bar tolerance. From version `d2d78f762cf0` (approved on 2026-11-23; the date
it started on the VPS is in `docs/handoffs/2026-11-20-centroid-watchdog-recency-filter.md`)
a centroid that is older than the standby's live bar by more than
`WATCHDOG_MAX_CENTROID_AGE_HOURS` hours (default **48**) is filed as known and never
announced. `0` switches the filter off and restores the earlier behaviour; an unreadable
value falls back to 48. The start-up line says `Centroid age limit: 48 h`, and a poll that
files old centroids logs `N centroid(s) older than 48 h filed as known, not tracked`.
To change the limit, add `WATCHDOG_MAX_CENTROID_AGE_HOURS=<hours>` to `AppEnvironmentExtra`
(it replaces the whole set: repeat every other variable, see the box below) and restart the
service. A recent centroid (under 48 h) whose centre of mass moves by more than 1 bar can
still be announced.

> ⚠ **Every time you promote, swap the watchdog's two directories**, or it will
> keep watching the terminal that is now frozen and will never alert again —
> silently, because a frozen terminal reports zero centroids and that looks like a
> quiet market.
>
> ```bat
> nssm set DavinTradeCentroidWatchdog AppEnvironmentExtra WATCHDOG_STANDBY_DIR=C:\MT5\MQL5\Files WATCHDOG_ACTIVE_DIR=C:\MT5-B\MQL5\Files WATCHDOG_STATE_PATH=C:\Scripts\database\centroid_watchdog_state.json WATCHDOG_LOG_DIR=C:\Scripts\logs ADMIN_ALERT_WEBHOOK_URL=... ADMIN_ALERT_WEBHOOK_FORMAT=generic ADMIN_ALERT_TELEGRAM_CHAT_ID=
> nssm restart DavinTradeCentroidWatchdog
> ```
>
> `AppEnvironmentExtra` **replaces the whole set**, so every variable has to be
> repeated — not just the two that changed.

### 8.4 Troubleshooting

| Symptom                                           | Cause                                                                 | Fix                                                           |
| :------------------------------------------------ | :-------------------------------------------------------------------- | :------------------------------------------------------------ |
| `[4]` says _"pre-upgrade .ex5"_                   | The 7 indicators have not been recompiled from the 2026-09-18 sources | Recompile in MetaEditor and reattach                          |
| `[4]` refuses: _"anchor price is empty"_          | The indicator has not resolved a line yet (too few centroids)         | Wait, or check the clustering settings on that chart          |
| `[4]` refuses: _"LOEDT offset is positive"_       | The channel geometry is inverted                                      | Do not override. Investigate the chart — this is a real fault |
| `[4]` refuses: _"export is N min old"_            | That terminal is not running                                          | Start it, attach the charts, wait for one export              |
| `[5]` says `PROBLEM ... preset NOT loaded`        | One or more presets were not applied                                  | Repeat step 2 for exactly the indicators named                |
| Indicator will not start after loading a preset   | `OnInit` rejected the parameters                                      | Read the Experts tab — the message names the exact input      |
| Chart shows no channel at all in frozen mode      | The anchor predates the loaded history                                | Load more history (scroll back) or re-anchor with `[4]`       |
| The channel is a straight line that ignores price | **That is what frozen mode is.**                                      | Nothing to fix. It only updates when you promote again        |
| Watchdog never alerts                             | Watching the wrong directory after a promote                          | See the warning in 8.3                                        |

### 8.5 What has not been proven yet

Everything in this section has been tested against synthetic data, **not against a
live MT5 terminal**. The first real promote with freezing should be rehearsed
during a market close, with the rollback path in section 6 confirmed working
before you need it. Report anything that behaves differently from this document
rather than working around it.

### 8.6 Frozen mode and Stage B3 (added 2026-11-10)

While Stage B3 (five trading days of live shadow accumulation) runs, **do not freeze, unfreeze or re-tune the ACTIVE terminal.** The gateway reads a change of a source's projection mode, or of any tuning or `Frozen *` input (they are part of `config_hash`), as a PROMOTE, exactly as it reads a change of terminal (`railway-gateway/src/cycle/retuning.ts`, rule 1), and marks the cycles RETUNING.

Steps 1 to 3 of section 8.2 can, however, be rehearsed **on the standby** with no effect on production, because the collector does not read the standby: generate the presets from B, load them into B's 14 indicators, check that menu [5] says `ALL FROZEN`, then load `DAVINTRADE_DYNAMIC.set` into the same 14 so that B goes back to hunting for the next regime. Section 9.8 has the detail, and the one thing nobody has tried yet: MetaTrader loading these `.set` files.

---

## 9. Building Terminal B (hot standby) while Stage B3 runs

> **Status 2026-11-14.** B was built and verified on the VPS on 2026-11-14 with the market closed: it lives in `C:\MT5-B`, passed the verifier (58 of 59 checks; only `symbol specs` is missing, which needs live quotes) and both parity checks, and was closed again. This section is written so that nothing in it can reach the pipeline B3 is measuring, and so that the one thing that could, CPU contention on the VPS, is watched with a canary and stopped by an abort rule. **Sections 9.1 and 9.3 were rewritten on 2026-11-14 for the real layout: terminal A is not a portable install.** The scratch collector run (9.5 step 3) and the start-up after a reboot (9.8) have not been done yet.

### 9.0 The rules of the road

1. **Do not touch terminal A's indicators.** A change in a terminal's name, in any source's `config_hash`, or in any source's projection mode counts as a PROMOTE (section 10.1). So during B3: no attaching, removing or re-parameterising an indicator on A, no `.set` file loaded into A, no anchor moved on A, no freezing of A. The calendar exporter is an Expert Advisor, not an indicator: putting it back on a new chart of A (section 7, Issue 3) changes none of the three and is not a promote.
2. **Nothing reads B.** The collector reads one directory. B's files are ignored until a promote, so building B cannot change a single stored value.
3. **Do not re-run `install_services.bat`** (it overwrites the services' real credentials), and **do not rename `C:\MT5`**: it is running, and the services point at it.
4. **B carries only the alternating surface** (section 9.4). It must not carry the currency-index OHLCV charts: if the clone brings them, close them in B (section 9.3).
5. If anything in section 9.7's abort rule triggers, close B first and ask questions afterwards. Closing B can never hurt A.

### 9.1 Before you start: read-only checks on the VPS (about 10 minutes)

**Headroom.** Terminal A already runs 14 centroid clustering passes every minute (7 variants × 2 timeframes, each on the minute change), and a second terminal adds the same again. Nothing measures this VPS yet, so look first:

```powershell
Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores, NumberOfLogicalProcessors
Get-CimInstance Win32_OperatingSystem | Select-Object @{n='FreeGB';e={[math]::Round($_.FreePhysicalMemory/1MB,1)}}, @{n='TotalGB';e={[math]::Round($_.TotalVisibleMemorySize/1MB,1)}}
Get-Process terminal64 | Select-Object Id, @{n='CPU_s';e={[int]$_.CPU}}, @{n='WS_MB';e={[int]($_.WorkingSet64/1MB)}}, Path
```

Free RAM should exceed A's working set by a comfortable margin (rule of thumb: A's figure plus 1 GB), and CPU should not already sit near saturation. If it does, stop and tell the Advisor; do not build B on a box that has no room.

Then measure the load, not only the size. Start the block below about two minutes before :00, :15, :30 or :45 (the VPS clock is UTC), so that the 5 minutes cover a quarter-hour slot. It only reads counters:

```powershell
Get-Process terminal64 | ForEach-Object { 'MT5 pid {0} ({1}) started {2}: CPU {3:N0} s = average {4:N0}% of ONE logical CPU over its life' -f $_.Id, $_.Path, $_.StartTime, $_.CPU, (100 * $_.CPU / ((Get-Date) - $_.StartTime).TotalSeconds) }
'sampling 5 minutes (150 samples, 2 s apart); read-only ...'
$n = [Environment]::ProcessorCount
$s = Get-Counter -Counter '\Processor(_Total)\% Processor Time','\Process(terminal64*)\% Processor Time' -SampleInterval 2 -MaxSamples 150
$tot = foreach ($x in $s) { ($x.CounterSamples | Where-Object { $_.Path -like '*processor(_total)*' }).CookedValue }
$mt5 = foreach ($x in $s) { ($x.CounterSamples | Where-Object { $_.Path -like '*process(terminal64*' } | Measure-Object CookedValue -Sum).Sum / $n }
$a = $tot | Measure-Object -Average -Maximum
$b = $mt5 | Measure-Object -Average -Maximum
'whole machine       : average {0:N0}%   peak {1:N0}%   ({2} logical CPUs)' -f $a.Average, $a.Maximum, $n
'MT5, all terminals  : average {0:N0}%   peak {1:N0}%   (share of the whole machine)' -f $b.Average, $b.Maximum
'if B (a second copy of A) were added to ONE terminal: average {0:N0}%   peak {1:N0}%' -f ($a.Average + $b.Average), ($a.Maximum + $b.Maximum)
```

An estimate (the last line) below about 70 % on average and 90 % at the peak is acceptable; above that, stop and tell the Advisor. **Measured on this VPS on 2026-11-11** (with the single-terminal version of this block): 2 cores and 4 logical CPUs, 8 GB with 4.3 GB free; A is one saturated thread (98 % of one logical CPU over 10 hours); the whole machine averaged 29 % and peaked at 53 %, A alone 25 % and 26 %; the estimate with B added was 54 % and 79 %, inside the rule. That is arithmetic and not a guarantee: A's thread has no slack, and with two saturated threads on two physical cores the collector's bursts would share a core with one of them. Hence the weekend build, the lowered priority, the canary and the decision before the first market open (section 9.7). Run the block again once B is up: its `MT5, all terminals` line is then the real combined load (the last line no longer applies).

**A's baseline (this is the canary you will reuse):**

```powershell
python C:\Scripts\admin\verify_terminal_exports.py --dir C:\MT5\MQL5\Files
```

It must end `RESULT: PASS`. Note the file ages. Optionally also run `python C:\Scripts\check_manifests.py` and note that recent cycles are READY.

**Where does A keep its data? A is not a portable install.** Checked on the VPS on 2026-11-14: `terminal64.exe` runs as `"C:\MT5\terminal64.exe"` with **no** `/portable`, so its data folder is `%APPDATA%\MetaQuotes\Terminal\<hash>` (here `C:\Users\Administrator\AppData\Roaming\MetaQuotes\Terminal\E23367DD11DBEB0EF97D08185EAB7295`, whose `origin.txt` says `C:\MT5`), and `C:\MT5` holds only the program files. The charts, the indicators, `config` and the account are in the data folder; the saved chart profiles are in `<data folder>\MQL5\Profiles\Charts\<profile>\`. The exports still land in `C:\MT5\MQL5\Files` because that path is a **junction** to `<data folder>\MQL5\Files` (created 2026-09-11). To find a terminal's data folder on any VPS:

```powershell
Get-CimInstance Win32_Process -Filter "Name='terminal64.exe'" | ForEach-Object { '{0}  owner={1}  {2}' -f $_.ProcessId, (Invoke-CimMethod -InputObject $_ -MethodName GetOwner).User, $_.CommandLine }
Get-ChildItem "$env:APPDATA\MetaQuotes\Terminal" -Directory | ForEach-Object { '{0}  origin={1}' -f $_.FullName, ((Get-Content (Join-Path $_.FullName 'origin.txt') -ErrorAction SilentlyContinue) -join ' ') }
```

No `/portable` in the command line, and a hash folder whose `origin` is the program folder, mean a non-portable install (in A, File, Open Data Folder opens the same folder). **Do not clone `C:\MT5`:** it would miss everything above, and `robocopy /E` on `C:\MT5\MQL5` would walk into the junction.

**Where does the currency-index engine read?** Print **only** that one variable. The service's environment also holds the gateway API key and URL: never run a plain `reg query ... /v AppEnvironmentExtra`, and never paste its output anywhere.

```powershell
$k = 'HKLM:\SYSTEM\CurrentControlSet\Services\DavinTradeCurrencyIndexEngine\Parameters'
if (Test-Path $k) { @((Get-ItemProperty $k).AppEnvironmentExtra) | Where-Object { $_ -like 'CGI_EXPORT_DIR=*' } } else { 'service DavinTradeCurrencyIndexEngine not found' }
Get-ChildItem C:\MT5\MQL5\Files -Filter 'OHLCV_*.txt' | Select-Object Name, LastWriteTime
```

Record what it prints. Nothing printed by the first command means the engine uses its built-in default, `C:/MT5/MQL5/Files`; either way that is terminal A's folder. The second command lists which OHLCV files A writes: `OHLCV_XAUUSD_M5.txt` and `OHLCV_XAUUSD_M15.txt` belong to the collector itself; any other pair (`OHLCV_EURUSD_M5.txt` and so on) means A hosts the currency-index charts. Leave them on A (section 7, Issue 2); section 9.3 says what to do with them in B.

**Optional safety net:** a Vultr snapshot of the VPS before the build (billed; Davin's call).

### 9.2 When to build

| Window                   | Bangkok (ICT)                                                     | UTC                    | Use it for                                                                                                                                |
| :----------------------- | :---------------------------------------------------------------- | :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- |
| **Weekend close** (49 h) | Sat 04:59 to Mon 06:01                                            | Fri 21:59 to Sun 23:01 | The whole build, the first load of B's 30 indicators, the dry rehearsal (section 10.4). No ticks and no cycles: a CPU spike harms nothing |
| Daily break (62 min)     | 04:59 to 06:01, the morning after each Monday to Thursday session | 21:59 to 23:01         | Copying and the first start; the history sync may run on past the open                                                                    |
| Market open              | otherwise                                                         | otherwise              | Only what needs live quotes: the symbol-specs warm-up, the scratch collector run (9.5), the canary watching                               |

The times above are winter times (server UTC+2, until Sunday 14 March 2027; one hour earlier in UTC and ICT while US daylight saving applies). They come from `is_market_open_xauusd()` in the collector. **The next weekend is Sat 14 to Sun 15 November 2026**, inside the B3 window, which is harmless for everything here (no cycles run while closed).

### 9.3 Build B in C:\MT5-B (a portable terminal made from A's program files and A's data folder)

**Why this way:** B must be a **portable** terminal, so that its data folder is `C:\MT5-B` and its exports land in `C:\MT5-B\MQL5\Files` (the gateway names a terminal after the folder that holds `MQL5`: `MT5-B`). A is not portable (section 9.1), so B is assembled from two places: the **program files** of `C:\MT5` and **A's data folder** (`config` and `MQL5`: the indicators, the two exporters, the saved chart profiles and the settings of the account). Built this way, B opens with A's charts, every indicator with its inputs, and the same account. Run on the VPS on 2026-11-14; the hash folder in `$d` below is A's, so use your own (section 9.1).

1. **Leave A running, and save A's charts to disk.** First check that A's charts carry the calendar exporter (on 2026-11-11 they did not; if it is missing, put it back as Issue 3 in section 7 says), so that B gets it. Then in A: File, Profiles, Save As, with the current profile's name (or a new name), and confirm. It changes nothing on screen. MetaTrader writes the chart files when a profile is saved or the terminal is closed (as far as we know, not on every change), so without this B can get an older layout than the one you see. Afterwards `<data folder>\MQL5\Profiles\Charts\<profile>\` must hold today's `.chr` files (about 10, a few MB each). Then open an elevated PowerShell.
2. **Check before you start:**

```powershell
$d = "$env:APPDATA\MetaQuotes\Terminal\E23367DD11DBEB0EF97D08185EAB7295"
Test-Path C:\MT5-B
Get-PSDrive C | Select-Object @{n='FreeGB';e={[math]::Round($_.Free/1GB,1)}}
'A bases GB: ' + [math]::Round(((Get-ChildItem "$d\bases" -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum)/1GB, 2)
```

`Test-Path` must say `False`, and FreeGB must be well above A's `bases` size (77.7 GB free and 0.09 GB on 2026-11-14).

3. **Copy.** It only reads A's files; nothing in A is changed. `robocopy` exit codes 0 to 7 are success (1 = files copied) and `/XJ` keeps it out of junctions:

```powershell
$d = "$env:APPDATA\MetaQuotes\Terminal\E23367DD11DBEB0EF97D08185EAB7295"
New-Item -ItemType Directory -Force C:\MT5-B | Out-Null
robocopy C:\MT5 C:\MT5-B terminal64.exe MetaEditor64.exe metatester64.exe Terminal.ico /R:1 /W:1 /NP /NFL /NDL /NJH /NJS
'program files exit code: ' + $LASTEXITCODE
robocopy "$d\config" C:\MT5-B\config /E /XJ /R:1 /W:1 /NP /NFL /NDL /NJH /NJS
'config exit code: ' + $LASTEXITCODE
robocopy "$d\MQL5" C:\MT5-B\MQL5 /E /XJ /R:1 /W:1 /NP /NFL /NDL /NJH /NJS /XD "$d\MQL5\Files" "$d\MQL5\Logs"
'MQL5 exit code: ' + $LASTEXITCODE
New-Item -ItemType Directory -Force C:\MT5-B\MQL5\Files | Out-Null
```

- Not copied, on purpose: `bases` (the history: B downloads its own, and copying a running terminal's files is not safe), `MQL5\Files` (B starts with an **empty** export folder, so the check in 9.5 cannot be fooled by A's files) and `MQL5\Logs`.
- `config` carries A's saved account settings: do not open it or paste it anywhere.

4. **Check the copy:**

```powershell
Test-Path C:\MT5-B\terminal64.exe
(Get-ChildItem C:\MT5-B\MQL5\Indicators -Recurse -Filter *.ex5 | Measure-Object).Count
Get-ChildItem C:\MT5-B\MQL5\Profiles\Charts -Directory | Select-Object -ExpandProperty Name
Select-String -Path C:\MT5-B\config\common.ini -Pattern 'ProfileLast|MaxBars' | ForEach-Object { $_.Line }
```

Expect `True`; a count of `.ex5` files (288 on 2026-11-14); A's profile names (and MetaTrader's stock ones); and `ProfileLast=` and `MaxBars=` (at least 3,000).

5. **Start B in portable mode**, in the same interactive session as A, with a lower priority so that A's exports keep their timing:

```powershell
Start-Process -FilePath C:\MT5-B\terminal64.exe -ArgumentList '/portable'
Start-Sleep -Seconds 5
(Get-Process terminal64 | Where-Object { $_.Path -eq 'C:\MT5-B\terminal64.exe' }).PriorityClass = 'BelowNormal'
Get-Process terminal64 | Select-Object Id, PriorityClass, Path
```

Two rows: A (`C:\MT5\...`, Normal) and B (`C:\MT5-B\...`, BelowNormal). Without `/portable` B would use `%APPDATA%`. B must live in the same Windows session as A: disconnecting the RDP session is fine, signing out ends both.

6. **Look at B's window** (the one whose File, Open Data Folder opens `C:\MT5-B`). The **account** is A's (the title shows it and the Trade tab shows the balance); if the broker disconnects one terminal when the other logs in (some limit concurrent sessions), stop and tell the Advisor: B would need a login of its own. The **profile** is A's last one: the same number of chart tabs as A (10 on 2026-11-14: M5 4, M15 5, H1 1), the calendar exporter on its H1 chart, every indicator drawing. If A hosts the currency-index OHLCV charts (section 9.1), the copy brings them to B: **close those seven charts in B.** B carries only the alternating surface (section 9.4).
7. **History.** Let B sync. Each indicator needs about 3,000 bars per timeframe, so the M5 and M15 history must be fully loaded before the first full recalculation is meaningful. The verifier says when: the `ohlcv` lines stop failing with "only N of the 3000 bars". If "Max bars in chart" (Tools, Options, Charts) in B is below 3,000 it never will: B inherits A's setting through `config`. On 2026-11-14 all 55 files existed about 10 minutes after the start (market closed).

### 9.4 What B must carry

|   # | Collector source | Indicator (`.ex5`)                                        | Export prefix         | Statistic file |
| --: | :--------------- | :-------------------------------------------------------- | :-------------------- | :------------: |
|   1 | `best_fit_a`     | `2EDTCentroidRegressionBestFitNonMostRecentA_v2_29`       | `Centriod_Best_Fit_A` |      yes       |
|   2 | `best_fit_b`     | `2EDTCentroidRegressionBestFitNonMostRecentB_v2_29`       | `Centriod_Best_Fit_B` |      yes       |
|   3 | `cherry_a`       | `2EDTCentroidRegressionCherryPickA_v2_29`                 | `Cherry-Pick-A`       |      yes       |
|   4 | `cherry_b`       | `2EDTCentroidRegressionCherryPickB_v2_29`                 | `Cherry-Pick-B`       |      yes       |
|   5 | `most_recent`    | `2EDTCentroidRegressionMostRecentLineExtension_v2_29`     | `Most-Recent`         |      yes       |
|   6 | `non_a`          | `2EDTCentroidRegressionNonMostRecentLineExtensionA_v2_29` | `Non-Recent-A`        |      yes       |
|   7 | `non_b`          | `2EDTCentroidRegressionNonMostRecentLineExtensionB_v2_29` | `Non-Recent-B`        |      yes       |
|   8 | `fractal_edt`    | `2EDTFractalBestFitv5_v2_29`                              | `Fractal_EDT`         |      yes       |
|   9 | `ohlcv`          | `ohlcvexportlightweight_v2_29`                            | `OHLCV`               |       no       |
|  10 | `resistance`     | `SingleBestResistanceLinev3_v2_29`                        | `Resistance_Line`     |      yes       |
|  11 | `support`        | `SingleBestSupportLinev3_v2_29`                           | `Support_Line`        |      yes       |
|  12 | `sr_levels`      | `SupportAndResistantAutoCalibration_v2_29`                | `SR_Levels`           |      yes       |
|  13 | `sr2_levels`     | `S-R-AutoCalibration_v2_29`                               | `S_R_Levels`          |      yes       |
|  14 | `zscore`         | `zscoreohlccandleexport_v2_29`                            | `ZScore`              |       no       |
|  15 | `zigzag`         | `ZigZagExportv43_v2_29`                                   | `ZigZag`              |       no       |

Each on XAUUSD M5 **and** M15, files named `{prefix}_XAUUSD_{M5|M15}.txt` (30), plus `{prefix}_XAUUSD_{TF}_Statistic.txt` for the 12 marked "yes" (24), plus `EconomicCalendar.txt` and `SymbolSpecs_XAUUSD.txt`: **56 files**. `TrendlineDrawing_v2_29` also exports (`Trendline_Drawing_*`) but the collector has no source for it; if it is on A it comes across in the clone and is simply listed as "other files".

### 9.5 Verify B (read-only, every step)

1. **Every file, fresh, complete:**

```powershell
python C:\Scripts\admin\verify_terminal_exports.py --dir C:\MT5-B\MQL5\Files
```

Expect `RESULT: PASS` with 56 lines. Two lines legitimately fail early: `calendar` until the calendar exporter's first write (its interval is 15 minutes), and `symbol specs` until it holds 30 spread samples taken **while quotes are live** (about 30 minutes after the market opens). With the market closed the newest-bar check is skipped (the line says so) and only file ages are tested: add `--ignore-market-hours` to force it.

2. **Is B interchangeable with A?**

```powershell
python C:\Scripts\admin\verify_terminal_exports.py --dir C:\MT5-B\MQL5\Files --compare-dir C:\MT5\MQL5\Files
```

Adds two checks. _OHLC parity_: the last 288 M5 and 96 M15 settled bars equal A's (two terminals on one broker see the same closed bars; tick volume is not compared). _Config parity_: all 24 statistic files carry the same configuration, by the collector's own definition (`STAT_CONFIG_LABELS`, hashed into `config_hash`). When both pass, a promote changes the terminal and nothing else. When a config line fails, it names the input that differs (`'Time-Decay Lambda': this=0.5 other=0.0`): correct **B**, never A.

3. **The real collector, on a scratch database** (the strongest check there is short of a promote: it runs the collector's own parser and cross-source validation on B's files). While XAUUSD is open:

```powershell
C:\Python311\python.exe C:\Scripts\collector\export_collector_validator_v2.py --export-dir C:\MT5-B\MQL5\Files --db C:\Scripts\database\scratch_b_check.db --timeframes M5,M15 --once
echo $LASTEXITCODE
Remove-Item C:\Scripts\database\scratch_b_check.db*
```

Expect one `✅ Cycle N validated` line for M5 and another for M15 (cycles 1 and 2 in a new scratch database), and exit code 0. When the market is closed add `--no-market-hours --no-completeness` (without them the cycle is skipped, or rejected as stale). It writes only to the scratch file. **Never give it `xauusd.db`**, and never run it while the live service's database is the argument. A failed attempt retries twice at 65-second intervals, so allow up to three minutes. The live collector is `C:\Scripts\collector\export_collector_validator_v2.py`; the path `C:\Scripts\export_collector_validator_v2.py` that an earlier version of this runbook gave does not exist (the attempt of 2026-11-14 with it failed with "No such file" and created nothing).

4. **After any indicator rebuild**, confirm a fresh statistic file really contains the new sections: the verifier does this for you (`[EDT CHANNEL]`, `[CENTROIDS_DETAIL]`, `[FROZEN_SNAPSHOT]` for the 7 centroid files, `[SUPPORT-RESISTANCE ...]` for the two S/R files).

### 9.6 Install the Centroid Watchdog (read-only; safe during B3)

It reads `.txt` files and posts to a webhook; it opens no database. In `install_centroid_watchdog_service.bat` the watched directory is B and the "active" directory is A, which since 2026-11-10 defaults to `C:\MT5\MQL5\Files` (it was `C:\MT5-A`). The script also refuses to install when the watchdog file is not where it expects. **Install it when B is running, not while B is closed:** the watchdog first checks that B's centroid statistic files were written in the last 15 minutes (`WATCHDOG_STALE_FILE_MINUTES`); if not, it logs one `STANDBY EXPORTS ARE STALE ... Centroid detection is BLIND` error (and, with a webhook set, sends it), watches nothing, and resumes by itself when B exports again. During B3 B is closed (9.7), so an install then is safe but gives only that line; do the one-day log-only check below after B has been reopened.

- **Leave the webhook URL empty** in the file. Run in log-only mode for a day (alerts are still written in full to `centroid_watchdog.log`), check for the 14 "seeded" lines and no alert, then set the URL **on the VPS service only** with `nssm set DavinTradeCentroidWatchdog AppEnvironmentExtra ...` (every variable repeated, section 8.3). A webhook URL is a credential: never write it into a tracked file.
- It needs B's 7 centroid statistic files to carry `[CENTROIDS_DETAIL]` (9.5 checks that).

### 9.7 While B warms up: the canary and the abort rule

**Decided with Davin on 2026-11-11: close B before the first market open after the build (File, Exit) and reopen it after Stage B3.** The 2026-11-11 measurement shows A's indicator thread with no slack (98 % of one logical CPU) on a VPS with two physical cores. The consequence: B's `symbol specs` line and the newest-bar check, which need live quotes, can only pass after B3, when B runs again through a market session. If the choice is ever reversed, keep B up through an open only while A's canary stays clean for the first hour; if A's file ages climb, or the gateway shows `NO_STATS_AT_SLOT` or slower slots, close B and reopen it after B3 (the live rehearsal comes after B3 anyway).

A is the canary. For the first hour after B starts, and again whenever B reloads, run every few minutes:

```powershell
python C:\Scripts\admin\verify_terminal_exports.py --dir C:\MT5\MQL5\Files --quiet
```

and watch `C:\Scripts\logs\collector.err.log` for `❌ Cycle ... rejected` or `gave up after 3 attempts`, and `check_manifests.py` for cycles that are not READY.

**Abort at once** (close B; A is unaffected) if: A's check fails twice running; or a cycle is rejected; or CPU stays above about 90 % for five minutes. Close B from its own window (File, Exit), or from PowerShell, with the path filter so A cannot be hit by mistake:

```powershell
Get-Process terminal64 | Where-Object { $_.Path -eq 'C:\MT5-B\terminal64.exe' } | Stop-Process
```

Retry at a quieter time, or with fewer chart tabs loaded at once. Once B's history is loaded and its first full recalculation is done, the load settles; keep watching A for another hour.

### 9.8 After B is up

- **Start-up after a VPS reboot.** Find out how A is started (Startup folder or Task Scheduler) and give B the same, with `/portable` and the same session. A reboot without that leaves B cold, which is the one failure the whole design exists to prevent. **Found on 2026-11-18:** A has no automatic start. After a VPS reboot between 14 and 18 November Davin opened A by hand, so there is nothing to copy for B: after any reboot both terminals stay closed until someone opens them (A first, then B with the commands of 9.3 step 5), and the collector rejects every cycle until A exports again. Whether to add an automatic start for both (a start at logon needs the VPS to sign in by itself, which means a stored password) is Davin's decision; until then the manual order above is the procedure.
- **Frozen-baseline rehearsal on B** (section 8.6; no effect on production): menu [4] with B as the source, load the generated presets into B's 14 centroid indicators by hand, menu [5] must say `ALL FROZEN`, then load `DAVINTRADE_DYNAMIC.set` into the same 14. **Never done against a real MT5 yet.** The presets are written as UTF-8 text and MetaTrader normally saves `.set` files as UTF-16; it is believed to read both. Load **one** preset first and look at the Inputs tab before doing the other thirteen. If MetaTrader complains or the values do not load, stop and report; do not work around it.
- **B is free to be tuned** (nothing reads it), but then it no longer equals A and the parity check will say so. Before any rehearsal, put B back to A's configuration.
- **Keep B's indicator builds equal to A's.** B has its own copy of the compiled indicators. After any recompile on A (a new `.ex5` from a changed `.mq5`), copy A's changed `.ex5` files into B, restart B (9.3 step 5) and compare the SHA-256 of each pair: in November 2026 B kept the builds from before the SSA throttle, held a logical CPU at 100 % for days and exported bars up to 1 h 45 min late (hand-off finding 18). A restart of B costs its `symbol specs` line about 30 minutes of live quotes (10.4 step 1). The pre-flight block of the dry rehearsal prints `10 of 10 same` when the 10 files (the seven centroid indicators, the fractal one and the two single best support and resistance lines) are equal.

---

## 10. Rehearsing the promote: what happens, and when

### 10.1 What a promote does (checked against the live code, 2026-11-10)

| Step | Where                                | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| :--- | :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `switch_collector_terminal.py apply` | Adds (for B) or removes (for A) the `--export-dir` argument, or replaces its value if the service has one, and changes nothing else: backup, `nssm set`, read back, `nssm restart`. The collector is down for seconds; the push worker is untouched                                                                                                                                                                                                                                                                                                 |
| 2    | Collector                            | The next cycle reads B. Every cycle stores the directory it came from, and the push worker names the terminal after the folder that holds `MQL5`: `MT5` becomes `MT5-B` in the cycle manifest                                                                                                                                                                                                                                                                                                                                                       |
| 3    | `promote_cycle`                      | Rewrites the whole window with `INSERT OR REPLACE` and clears `synced_at`; the worker re-sends the newest 288 M5 and 96 M15 bars first, then the manifest, then the rest of the window oldest-first                                                                                                                                                                                                                                                                                                                                                 |
| 4    | Gateway, `detectPromote`             | Compared with the **previous cycle**, any one of: the terminal name, **any source's `config_hash`**, **any source's projection mode**. It writes a `PROMOTE` row in `cycle_events` (with what it was before) and marks the cycle RETUNING                                                                                                                                                                                                                                                                                                           |
| 5    | Sensors                              | RETUNING is **read and recorded** on every `mcd_outputs` row (`retuning_observed`). It is **applied** (every sensor CAUTIONARY, `retuning_applied`) only when `SENSOR_RETUNING_ENFORCED=true` on the gateway. It is unset until B5                                                                                                                                                                                                                                                                                                                  |
| 6    | Gateway                              | RETUNING ends at the first **verified** (READY) manifest that finds **0** window rows whose `cycle_id` is older than the promote cycle's, and writes `RETUNE_COMPLETE`                                                                                                                                                                                                                                                                                                                                                                              |
| 7    | How long                             | **Not known.** Session B's simulation (2026-10-02): a worker that can send 100 to 200 rows a minute needs about 10 trading days, 300 about 6, 400 about 4, 600 about half a day, 800 one slot. The real rate is unmeasured (the open item puts it at 375 to 600). Stage B2 on 2026-11-10 measured a median of 273 s from slot to READY, because the worker posts row by row. **Decision 1 (how RETUNING ends) is still listed as open** in `waiting-on.md` and in the B5 row of `deploy-stack-d-step3.md`; no record of Davin settling it was found |
| 8    | Rollback                             | A **second promote**: the terminal name changes again, and "a promote wins over everything else, including a RETUNING that was about to end" (`retuning.ts`)                                                                                                                                                                                                                                                                                                                                                                                        |

Also from `retuning.ts`: nothing that has a hash in only one of the two cycles counts as a promote, and a reconfiguration of the M15 indicators alone is never detected. Terminal name, a changed tuning input, or a changed mode, on M5, is always detected.

**Update of 2026-11-23 on row 7 (how long RETUNING lasts).** The figures of the row are estimates made before a real episode. On 17 and 18 November 2026 RETUNING, which had been on since 10 November because of 223 false promotes (an unstable `config_hash`), lasted 14 h 10 min after the last promote, but not because of the push rate: the gateway rejected M5 bars older than 7 days, so the oldest part of the 3,000-bar window could never be re-sent. With the batched push (`/api/v1/market-data/batch`) and the age limit raised to 18 days (`MARKET_DATA_MAX_AGE_DAYS`, commit `157b841d`), `RETUNE_COMPLETE` followed 6.3 minutes after the fixed gateway started. With both in place expect minutes rather than days; the rate is still unmeasured on a real terminal switch, and **Decision 1 is still open** (hand-off finding 21).

### 10.2 What it means for Stage B3

A live promote during B3 would mark every cycle RETUNING until `RETUNE_COMPLETE`, possibly for days. The rows are not lost: they carry `retuning_observed = true`, and `certify-state-statistics.js --exclude-retuning` drops them. But the clean cycles that count towards the n >= 30 gate, and the status mix B3 is meant to show, would be spoiled for the duration. **Therefore: no live promote during B3, and, by the same rule, nothing that changes A's configuration or mode.** Everything in section 9 is outside that rule.

### 10.3 Two kinds of rehearsal

|                       | **Dry rehearsal** (mechanics)                                                     | **Live rehearsal** (Stage B5)                                                                                        |
| :-------------------- | :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| When                  | A weekend or a daily break, XAUUSD **closed**. Safe during B3                     | After B3 and B4, with Decision 1 settled                                                                             |
| Proves                | The tool, the NSSM swap and restart, the log signature, the rollback, the timings | The `PROMOTE` row, RETUNING, CAUTIONARY (with enforcement on), `RETUNE_COMPLETE`, and how long RETUNING really lasts |
| Cannot show           | The gateway's reaction: **no cycle runs while the market is closed**              |                                                                                                                      |
| What the gateway sees | Nothing, provided A is back **before the open**                                   | All of the above                                                                                                     |
| Risk to B3            | None, provided A is back before the open                                          | Must not overlap B3                                                                                                  |

### 10.4 The dry rehearsal, step by step

Do it early on the Saturday (Bangkok), in one sitting, and be back on A long before Sunday 22:00 UTC (Monday 05:00 ICT). **If the collector is still pointing at B when the market reopens, the first Monday cycle comes from B: a real PROMOTE in the middle of B3.** A VPS reboot while it points at B would do the same, so do not leave it half done. First done on Saturday 21 November 2026 (Davin on the VPS, 02:33Z to 03:05Z, about half an hour, no `FORCE`, the collector on B for 14 minutes): the record, with every screen, is in `docs/handoffs/2026-11-21-dry-rehearsal-collector-switch-pack.md`, whose two read-only check blocks (the pre-flight, block P, and the verify block, block V) are the ones to reuse.

1. **Preconditions:** B built (section 9) and run through market sessions, with the same 10 indicator `.ex5` files as A, byte for byte (**after any recompile on A, copy A's 10 files into B and check the hashes**: in November 2026 B kept the builds from before the SSA throttle, held a logical CPU at 100 % for days and exported bars up to 1 h 45 min late, finding 18 of the hand-off); `verify_terminal_exports.py --dir B --compare-dir A` shows PASS (59 checks; the newest-bar line is skipped while closed); the scratch collector run of 9.5 was done earlier with the market open. **On the weekend of the build itself, B cannot meet the last two conditions:** its `symbol specs` line fails until B has seen about 30 minutes of live quotes after the open (the exporter takes a spread sample only while the last quote is under 120 s old, so a closed market gives none), and the scratch run can then only use the two closed-market flags. The batch menu reports `Export check: FAILED` and asks for the word `FORCE` instead of `Y`. Two ways out: do the dry rehearsal in a later closed window, after B has run through a market session (clean, and it needs no `FORCE`); or accept `FORCE` for this one rehearsal, which is rolled back before the open. (On 2026-11-21 B had been running since 19 Nov: the check passed and `FORCE` was not needed.) **Do not restart B just before the rehearsal**, for the same reason. Run the read-only pre-flight first (block P of the pack): the SHA-256 prefixes of the three tools, `nssm` on PATH, `status`, the verifier on A and on B against A, the 10 `.ex5` hashes, the start times of the two `terminal64` processes, the services, the disk and the last collector lines.
2. **Record the state:** open the menu from an elevated PowerShell with `& 'C:\Scripts\admin\promote_terminal.bat'` (the same as right-click, Run as administrator, and the screen can be copied from the same window). The first screen must read `Reads exports   : C:\MT5\MQL5\Files` with the line `[the script's built-in default: the service has no --export-dir]`, `Active terminal : A    gateway terminal_id: MT5` and `* Terminal A is active. To promote the standby, choose [2].` The menu clears the screen at every page, so copy a screen before you press a key; the apply screens are about 80 lines (maximise the window). Run menu [6] for A: PASS.
3. **Switch:** menu [2]. Read the plan: `AppParameters after` is the bare script path with ` --export-dir C:\MT5-B\MQL5\Files` added, the text says `Only one thing changes: --export-dir C:\MT5-B\MQL5\Files is ADDED at the end`, and the XAUUSD CLOSED note appears. `[1/2]` must end `RESULT: PASS` and the screen must say `Export check: PASSED.`; the frozen note will say "NOT frozen" unless you rehearsed section 8.6: fine. Type `Y`. The apply screen prints the plan again, then `Saved the current AppParameters to C:\Scripts\logs\promote_backups\MT5Collector_AppParameters_<stamp>.json`, `AppParameters set and read back: OK`, `Service restarted: RUNNING`, `DONE. MT5Collector now reads C:\MT5-B\MQL5\Files.`, the commands to go back by hand, and the last log lines. Two things on that screen are normal. The log shows a `Traceback ... KeyboardInterrupt` at `time.sleep`: that is NSSM stopping the old process with Ctrl+C, not an error, and the startup line follows it. And the closing lines say `Within 5 minutes a "Cycle ... validated" line must follow`, which holds only with the market open (closed: step 4). Seen on 2026-11-21: from the time stamp of the backup (02:45:55) to the startup line (02:45:56) took 1 to 2 seconds.
4. **Check:** the stderr log (menu [3] shows it) has the startup line `exports=C:\MT5-B\MQL5\Files` and, at the next slot (within 5 minutes), `💤 Market closed — skipping M5 slot ...` (in the file the emoji shows as `\U0001f4a4`). That is expected, and is why the gateway sees nothing. The main menu now reads `Reads exports   : C:\MT5-B\MQL5\Files`, `Active terminal : B    gateway terminal_id: MT5-B` and `* Terminal B is active. To roll back to Terminal A, choose [1].` Do not stay on B longer than needed (14 minutes on 2026-11-21).
5. **Roll back:** menu [1]. The plan must REMOVE the argument: `AppParameters after` is the bare script path and the text says `the --export-dir argument is REMOVED again`. `Export check: PASSED`, type `Y`. The startup line must show `exports=C:\MT5\MQL5\Files`, and the next slot shows `Market closed — skipping` again. Leave the menu with [0] and run the verify block of the pack (block V, read-only): `status` must say Terminal A without `--export-dir`; the registry's `AppParameters` must be `IDENTICAL` to the original string; the two newest backups in `C:\Scripts\logs\promote_backups` must hold the right strings (the one written by the switch to B holds the bare script path and `change=add`, the one written by the rollback holds the string with B's `--export-dir` and `change=remove`); A passes the verifier (56 checks); both `terminal64` processes keep their old start times; the services are Running. Menu [6] for A shows the full table if you want it.
6. **Prove nothing happened:** after Monday's first cycles (after 06:10 Bangkok), run block V again: the log shows `✅ Cycle N validated` lines and A passes the verifier with the bar-lag rule applied. Then `SELECT event_type, effective_slot, terminal_id FROM cycle_events ORDER BY effective_slot DESC LIMIT 5;` shows no new `PROMOTE` (queries: `docs/runbooks/mt5-terminal-promote.md`, section 4).

What it does **not** prove: a real cycle read from B, the push of the re-queued window, the stale-export guard on B's live data, RETUNING. The scratch run of 9.5 covers the parser and the validation in advance; the rest needs the live rehearsal.

### 10.5 The live rehearsal (B5), after B3 and B4

Prerequisites: B3 evidence complete and B4 written; **Decision 1 settled, or its cost accepted** (RETUNING for hours to days with Option A); `verify_terminal_exports.py --dir B --compare-dir A` passing, so that only the terminal changes; Davin's decision on `SENSOR_RETUNING_ENFORCED=true` for the window (a Railway variable and a redeploy; B5 wants the CAUTIONARY readings seen live).

**Update of 2026-11-23:** "hours to days" above is the estimate made before the episode described in 10.1 (the update under the table). With the batched push and the 18-day age limit in place, a real RETUNING ended 6.3 minutes after the gateway fix. Treat the estimate as an upper bound, not as an observation, until the live rehearsal measures it.

**Suggested timing, a hypothesis not yet tested:** promote about an hour before the Friday close (about 20:55 UTC, Saturday 03:55 ICT in winter). After the close no cycle re-queues the window, so the push worker can drain the backlog over the weekend, and the first verified manifest after the Sunday open may then count 0 and write `RETUNE_COMPLETE`: a whole PROMOTE, RETUNING, RETUNE_COMPLETE story with only the last hour of live cycles affected. If the worker cannot drain about 6,000 rows over a weekend, that is itself the answer to the throughput question. Measure it: `DATABASE_URL="<DATABASE_PUBLIC_URL>" node scripts/measure-cycles.js --db --last 288` from `railway-gateway/` reports each RETUNING episode's length. The alternative, a weekday morning in Bangkok, is easier to watch but the length of RETUNING is then unknown. Skip the live rollback in the same weekend: it would start a second episode.

### 10.6 Order of work

| When                                                                                                | What                                                                                                                                                        |
| :-------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Now to the end of B3                                                                                | Section 9: build B, verify it, install the watchdog log-only, rehearse the frozen presets on B. Nothing touches A                                           |
| The next weekend (14 to 15 Nov)                                                                     | Build B there if not done (calendar exporter back on A first; B closed before the open). No dry rehearsal that weekend (agreed 2026-11-11): see 10.4 step 1 |
| Market open after the build                                                                         | Symbol-specs warm-up (30 minutes of live quotes), verifier with the bar check, scratch collector run, canary                                                |
| After B3 (about Mon 16 Nov if five full trading days are counted from 10 Nov; Davin decides) and B4 | Decision 1. Then the live rehearsal, section 10.5                                                                                                           |
