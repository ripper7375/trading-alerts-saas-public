#!/usr/bin/env python3
"""Read-only readiness check for ONE MT5 terminal's export directory.

THE QUESTION IT ANSWERS
-----------------------
"If MT5Collector read this directory right now, would the next cycle validate --
and would a promote to this terminal leave anything silently dead?"

It is the pre-flight for a hot standby (Terminal B) and for a promote, and the
canary on the ACTIVE terminal while a standby is being built beside it. It only
reads files: no database, no service, no network, nothing is written.

    python verify_terminal_exports.py --dir C:\\MT5-B\\MQL5\\Files
    python verify_terminal_exports.py --dir C:\\MT5-B\\MQL5\\Files --compare-dir C:\\MT5\\MQL5\\Files
    python verify_terminal_exports.py --dir C:\\MT5\\MQL5\\Files --quiet

WHAT IS CHECKED  (XAUUSD, M5 and M15)
--------------------------------------
 1. The 15 per-bar exports the collector REQUIRES, `{prefix}_XAUUSD_{TF}.txt`.
    If ONE is missing the collector rejects the whole cycle ("missing export
    files"), so each file is checked on its own: it exists, has a header and at
    least one data row, and was written within --max-age seconds (default 120;
    the exporters write once a minute). The OHLCV file, the spine of the stored
    window, must also hold the pipeline's 3000 bars: fewer means the terminal's
    history is still loading, and a promote to it would leave the oldest bars of
    the stored window un-rewritten (RETUNING would last until they age out).
 2. The newest bar of each file against the cycle slot, with the SAME absolute
    rule the collector applies (MAX_BAR_LAG_MULTIPLIER x the bar period). Skipped
    while XAUUSD is closed (weekend, daily break): the newest bar is then
    legitimately old. The file-age check still runs, because the exporters keep
    writing every minute even when no tick arrives. --ignore-market-hours forces it.
 3. The 12 `_Statistic.txt` files (every source except ohlcv, zigzag, zscore),
    fresh; for the 7 centroid indicators they must carry the three sections that
    only a post-2026-09-18 build writes ([EDT CHANNEL], [CENTROIDS_DETAIL],
    [FROZEN_SNAPSHOT]) -- a stale .ex5 fails silently, the new fields just read
    as NULL. sr_levels and sr2_levels must carry [SUPPORT-RESISTANCE ...].
 4. EconomicCalendar.txt (exporter interval 900 s) and SymbolSpecs_XAUUSD.txt
    (interval 300 s). Both are best-effort in the collector: promoting to a
    terminal without them stops the calendar / the broker figures WITHOUT any
    error. That is why a missing or stale one is a FAIL here and not a warning.
 5. Optional, --compare-dir (the OTHER terminal, normally the active one):
    a) the newest settled OHLC bars equal that terminal's. Two terminals on one
       broker see the same closed bars; a difference means a different feed or a
       shallower history. Tick volume is not compared (each terminal counts the
       ticks it received).
    b) every statistic file carries the SAME configuration, using the collector's
       own definition (the labels in STAT_CONFIG_LABELS, hashed into config_hash).
       This is the check that A and B are interchangeable: when it passes, a
       promote registers at the gateway as a change of terminal and nothing else;
       when it fails, the promote also changes an indicator's tuning, and the line
       names the input that differs.

WHAT IT DOES NOT PROVE
----------------------
It does not run the collector's cross-source validation (do all 15 sources agree
on the close of every bar?). For that, run the collector once against this
directory with a scratch database -- the runbook's section 9.5 gives the command.

EXIT CODES: 0 = no FAIL, 1 = at least one FAIL, 2 = bad usage / directory missing.

Stdlib only, Python 3.8+, ASCII output (a VPS console is rarely UTF-8). The
source list below is a literal copy of export_collector_validator_v2.SOURCES,
kept literal so this runs on a VPS with nothing else importable beside it;
test_verify_terminal_exports.py pins the two together.
"""
import argparse
import hashlib
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

SYMBOL = 'XAUUSD'
TIMEFRAMES = ['M5', 'M15']
TF_SECONDS = {'M5': 300, 'M15': 900}
SLOT_SEC = 300                       # the collector's CYCLE_INTERVAL_SEC
MAX_BAR_LAG_MULTIPLIER = 2           # the collector's rule: newest bar <= 2 bars behind the slot
PIPELINE_BARS = 3000                 # the OHLCV exporter's InpBars: the window the collector re-pushes

DEFAULT_MAX_AGE_SEC = 120            # indicator exports: written every minute
DEFAULT_MAX_CALENDAR_AGE_SEC = 1800  # EconomicCalendarExport InpIntervalSec = 900, two intervals of slack
DEFAULT_MAX_SPECS_AGE_SEC = 600      # SymbolSpecsExport InpExportSec = 300, two intervals of slack

# (collector source key, export file prefix). Order = the collector's SOURCES.
SOURCES: List[Tuple[str, str]] = [
    ('best_fit_a', 'Centriod_Best_Fit_A'),
    ('best_fit_b', 'Centriod_Best_Fit_B'),
    ('cherry_a', 'Cherry-Pick-A'),
    ('cherry_b', 'Cherry-Pick-B'),
    ('most_recent', 'Most-Recent'),
    ('non_a', 'Non-Recent-A'),
    ('non_b', 'Non-Recent-B'),
    ('fractal_edt', 'Fractal_EDT'),
    ('ohlcv', 'OHLCV'),
    ('resistance', 'Resistance_Line'),
    ('support', 'Support_Line'),
    ('sr_levels', 'SR_Levels'),
    ('sr2_levels', 'S_R_Levels'),
    ('zscore', 'ZScore'),
    ('zigzag', 'ZigZag'),
]
NO_STATISTIC = ('ohlcv', 'zigzag', 'zscore')
CENTROID_SOURCES = ('best_fit_a', 'best_fit_b', 'cherry_a', 'cherry_b',
                    'most_recent', 'non_a', 'non_b')

# Section headers a statistic file must contain, matched as substrings (the files
# are written FILE_ANSI and long headers can arrive mangled, so the shortest
# stable prefix is used, without the closing bracket).
_CENTROID_SECTIONS = ('[EDT CHANNEL', '[CENTROIDS_DETAIL', '[FROZEN_SNAPSHOT')
REQUIRED_SECTIONS: Dict[str, Tuple[str, ...]] = {s: _CENTROID_SECTIONS for s in CENTROID_SOURCES}
REQUIRED_SECTIONS['sr_levels'] = ('[SUPPORT-RESISTANCE',)
REQUIRED_SECTIONS['sr2_levels'] = ('[SUPPORT-RESISTANCE',)

CALENDAR_FILE = 'EconomicCalendar.txt'
SYMBOL_SPECS_FILE = 'SymbolSpecs_%s.txt' % SYMBOL

# --compare-dir: how many settled bars to compare, and how many of the newest to skip
# (the forming bar and the bar that has only just closed may still differ in a
# last tick between two terminals).
PARITY_BARS = {'M5': 288, 'M15': 96}
PARITY_SKIP_NEWEST = 2
PARITY_MIN_COMMON = 60
PARITY_PRICE_TOLERANCE = 0.011       # one XAUUSD point (0.01) plus float noise

# The statistic-file labels the collector treats as CONFIGURATION and hashes into
# config_hash -- a literal copy of export_collector_validator_v2.STAT_CONFIG_LABELS,
# pinned by the test (together with the hash itself).
# Dynamic runtime labels ('Visual EDT Window (Bars)', 'Excluded Recent Centroids (Box A)')
# are excluded so normal bar-to-bar lookback / fallback changes never appear as drift.
CONFIG_LABELS = frozenset([
    'Regression Centroids (Box B)',
    'Excluded Centroids', 'Time-Decay Lambda',
    'Timeframe (Sec)', 'Fractal Bars', 'Min Touches', 'Require Both Sides',
    'Max Line Angle', 'Tolerance Type', 'Tolerance Percent',
    'Tolerance ATR Multiplier', 'EDT Min Touches', 'LOEDT Min Touches',
    'UOEDT Min Touches', 'Extend To Current',
    'Projection Mode', 'Frozen Anchor TS (Server)', 'Frozen Slope (b)',
    'Frozen Anchor Price', 'Frozen UOEDT Offset', 'Frozen LOEDT Offset',
    'Calculation Mode', 'Window Mode', 'Min Touches Filter', 'Max Window Bars',
])

Finding = Tuple[str, str, str]       # (status, label, detail); status: PASS FAIL SKIP INFO


# ----------------------------------------------------------------------------
# Market hours -- literal copy of export_collector_validator_v2.is_market_open_xauusd
# (pinned by the test). Server time is UTC+2, UTC+3 while US DST is active.
# ----------------------------------------------------------------------------
def _nth_sunday_utc(year: int, month: int, nth: int) -> datetime:
    d = datetime(year, month, 1, tzinfo=timezone.utc)
    return d + timedelta(days=(6 - d.weekday()) % 7 + 7 * (nth - 1))


def is_dst_active(dt_utc: datetime) -> bool:
    return _nth_sunday_utc(dt_utc.year, 3, 2) <= dt_utc < _nth_sunday_utc(dt_utc.year, 11, 1)


def is_market_open_xauusd(ts_utc: Optional[float] = None) -> bool:
    dt_utc = datetime.fromtimestamp(ts_utc, tz=timezone.utc) if ts_utc \
        else datetime.now(timezone.utc)
    server = dt_utc + timedelta(hours=3 if is_dst_active(dt_utc) else 2)
    if server.weekday() > 4:
        return False
    minutes = server.hour * 60 + server.minute
    return 61 <= minutes < 23 * 60 + 59


# ----------------------------------------------------------------------------
# File helpers
# ----------------------------------------------------------------------------
def fmt_ts(ts: Optional[int]) -> str:
    if ts is None:
        return '-'
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime('%Y-%m-%d %H:%M:%SZ')


def file_age_sec(path: Path, now: float) -> int:
    """Seconds since the file was last written; never negative (clock skew)."""
    return max(0, int(now - path.stat().st_mtime))


def scan_timeseries(path: Path) -> Tuple[List[str], int, Optional[int]]:
    """(header columns, parseable data rows, newest timestamp), in one pass.

    The newest bar is the MAX of column 0, not the last line: nothing here
    assumes the row order. Column 0 is the unix-UTC bar time the collector keys on."""
    with open(str(path), 'r', encoding='utf-8', errors='replace') as fh:
        header = fh.readline().rstrip('\r\n')
        columns = header.split('\t') if header.strip() else []
        rows = 0
        newest = None
        for line in fh:
            if not line.strip():
                continue
            try:
                ts = int(line.split('\t', 1)[0])
            except ValueError:
                continue
            rows += 1
            if newest is None or ts > newest:
                newest = ts
    return columns, rows, newest


def read_text(path: Path) -> str:
    with open(str(path), 'r', encoding='utf-8', errors='replace') as fh:
        return fh.read()


def load_ohlc(path: Path) -> Dict[int, Tuple[float, float, float, float]]:
    """{bar time: (open, high, low, close)} from an OHLCV export, by header name.

    close is column 3 by position (the collector's key columns are always
    timestamp, symbol, timeframe, close); open/high/low are located by name."""
    out: Dict[int, Tuple[float, float, float, float]] = {}
    with open(str(path), 'r', encoding='utf-8', errors='replace') as fh:
        header = fh.readline().rstrip('\r\n').split('\t')
        try:
            i_open = header.index('ohlcv_open')
            i_high = header.index('ohlcv_high')
            i_low = header.index('ohlcv_low')
        except ValueError:
            return out
        for line in fh:
            parts = line.rstrip('\r\n').split('\t')
            try:
                out[int(parts[0])] = (float(parts[i_open]), float(parts[i_high]),
                                      float(parts[i_low]), float(parts[3]))
            except (ValueError, IndexError):
                continue
    return out


def read_config(path: Path) -> Optional[Dict[str, str]]:
    """The collector's `config` for one statistic file: label -> value of every line
    whose label is configuration (parse_statistic_file; the last occurrence of a
    label wins, and section headers are ignored). None if unreadable or without a
    single `Key: Value` line -- the collector would not stage such a file either."""
    try:
        text = read_text(path)
    except OSError:
        return None
    config: Dict[str, str] = {}
    saw_a_key = False
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith('[') or ':' not in line:
            continue
        saw_a_key = True
        label, _, value = line.partition(':')
        label, value = label.strip(), value.strip()
        if label in CONFIG_LABELS:
            config[label] = value
    return config if saw_a_key else None


def config_hash(config: Dict[str, str]) -> str:
    """Exactly the collector's config_hash (sha256 of the canonical JSON)."""
    canonical = json.dumps(config, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(canonical.encode('utf-8')).hexdigest()


# ----------------------------------------------------------------------------
# The checks. Each appends Findings; none raises on a bad file.
# ----------------------------------------------------------------------------
def check_timeseries(directory: Path, source: str, prefix: str, tf: str, now: float,
                     max_age: int, lag_applies: bool, results: List[Finding]) -> None:
    name = '%s_%s_%s.txt' % (prefix, SYMBOL, tf)
    label = '%s/%s' % (source, tf)
    path = directory / name
    if not path.is_file():
        results.append(('FAIL', label, 'MISSING %s -- the collector rejects the whole '
                                       'cycle while one of the 15 is absent' % name))
        return
    try:
        age = file_age_sec(path, now)
        columns, rows, newest = scan_timeseries(path)
    except OSError as exc:
        results.append(('FAIL', label, 'cannot read %s: %s' % (name, exc)))
        return

    problems: List[str] = []
    notes = ['age=%ds' % age]
    if age > max_age:
        problems.append('written %ds ago (max %ds) -- is the terminal running with the '
                        'chart attached?' % (age, max_age))
    if not columns or rows == 0 or newest is None:
        problems.append('no data rows')
    else:
        notes.append('rows=%d' % rows)
        notes.append('newest=%s' % fmt_ts(newest))
        if source == 'ohlcv' and rows < PIPELINE_BARS:
            problems.append('only %d of the %d bars the pipeline window needs -- the terminal\'s '
                            'history is still loading, or "Max bars in chart" is below %d; a promote '
                            'here would leave the oldest stored bars un-rewritten'
                            % (rows, PIPELINE_BARS, PIPELINE_BARS))
        if lag_applies:
            tf_sec = TF_SECONDS[tf]
            slot = int(now) // SLOT_SEC * SLOT_SEC
            lag = slot - int(round(newest / float(tf_sec)) * tf_sec)
            limit = MAX_BAR_LAG_MULTIPLIER * tf_sec
            notes.append('lag=%ds' % lag)
            if lag > limit:
                problems.append('newest bar is %ds behind the slot (max %ds) -- '
                                'stale export directory' % (lag, limit))
    if problems:
        results.append(('FAIL', label, '; '.join(problems)))
    else:
        results.append(('PASS', label, '%s  %s' % (name, ' '.join(notes))))


def check_statistic(directory: Path, source: str, prefix: str, tf: str, now: float,
                    max_age: int, results: List[Finding]) -> None:
    name = '%s_%s_%s_Statistic.txt' % (prefix, SYMBOL, tf)
    label = '%s/%s stat' % (source, tf)
    path = directory / name
    if not path.is_file():
        results.append(('FAIL', label, 'MISSING %s' % name))
        return
    try:
        age = file_age_sec(path, now)
        text = read_text(path)
    except OSError as exc:
        results.append(('FAIL', label, 'cannot read %s: %s' % (name, exc)))
        return
    problems: List[str] = []
    if age > max_age:
        problems.append('written %ds ago (max %ds)' % (age, max_age))
    if not text.strip():
        problems.append('empty file')
    else:
        missing = [m for m in REQUIRED_SECTIONS.get(source, ()) if m not in text]
        if missing:
            problems.append('missing section(s) %s -- an indicator built before '
                            '2026-09-18? recompile it and reattach' % ', '.join(missing))
    if problems:
        results.append(('FAIL', label, '; '.join(problems)))
    else:
        sections = len(REQUIRED_SECTIONS.get(source, ()))
        results.append(('PASS', label, '%s  age=%ds%s' % (
            name, age, '  sections ok (%d)' % sections if sections else '')))


def check_best_effort_file(directory: Path, filename: str, label: str, max_age: int,
                           now: float, why: str, results: List[Finding]) -> None:
    path = directory / filename
    if not path.is_file():
        results.append(('FAIL', label, 'MISSING %s -- %s' % (filename, why)))
        return
    try:
        age = file_age_sec(path, now)
        size = path.stat().st_size
    except OSError as exc:
        results.append(('FAIL', label, 'cannot read %s: %s' % (filename, exc)))
        return
    if size == 0:
        results.append(('FAIL', label, '%s is empty' % filename))
    elif age > max_age:
        results.append(('FAIL', label, '%s written %ds ago (max %ds) -- %s' % (
            filename, age, max_age, why)))
    else:
        results.append(('PASS', label, '%s  age=%ds' % (filename, age)))


def expected_names(timeframes: Sequence[str]) -> List[str]:
    names = []
    for source, prefix in SOURCES:
        for tf in timeframes:
            names.append('%s_%s_%s.txt' % (prefix, SYMBOL, tf))
            if source not in NO_STATISTIC:
                names.append('%s_%s_%s_Statistic.txt' % (prefix, SYMBOL, tf))
    names.extend([CALENDAR_FILE, SYMBOL_SPECS_FILE])
    return names


def check_extras(directory: Path, timeframes: Sequence[str], results: List[Finding]) -> None:
    known = set(expected_names(timeframes))
    try:
        extras = sorted(p.name for p in directory.iterdir()
                        if p.is_file() and p.suffix.lower() == '.txt' and p.name not in known)
    except OSError:
        return
    if extras:
        shown = ', '.join(extras[:8]) + (' ...' if len(extras) > 8 else '')
        results.append(('INFO', 'other files', '%d other .txt file(s) not part of the '
                                              'pipeline set: %s' % (len(extras), shown)))


def check_parity(directory: Path, other: Path, timeframes: Sequence[str],
                 results: List[Finding]) -> None:
    for tf in timeframes:
        label = 'parity OHLCV/%s' % tf
        name = 'OHLCV_%s_%s.txt' % (SYMBOL, tf)
        try:
            mine = load_ohlc(directory / name)
            theirs = load_ohlc(other / name)
        except OSError as exc:
            results.append(('FAIL', label, 'cannot read %s: %s' % (name, exc)))
            continue
        common = sorted(set(mine) & set(theirs))
        settled = common[:-PARITY_SKIP_NEWEST] if len(common) > PARITY_SKIP_NEWEST else []
        settled = settled[-PARITY_BARS[tf]:]
        if len(settled) < PARITY_MIN_COMMON:
            results.append(('FAIL', label, 'only %d settled bar(s) in common with %s -- '
                                           'a different feed, or a much shallower history'
                            % (len(settled), other)))
            continue
        worst = 0.0
        differing = 0
        first_bad = None
        for ts in settled:
            delta = max(abs(a - b) for a, b in zip(mine[ts], theirs[ts]))
            if delta > PARITY_PRICE_TOLERANCE:
                differing += 1
                if first_bad is None:
                    first_bad = ts
            worst = max(worst, delta)
        if differing:
            results.append(('FAIL', label, '%d of %d settled bars differ from %s (largest '
                                           'difference %.2f, first at %s) -- the two terminals '
                                           'are not seeing the same market data'
                            % (differing, len(settled), other, worst, fmt_ts(first_bad))))
        else:
            results.append(('PASS', label, '%d settled bars identical to %s (newest compared %s)'
                            % (len(settled), other, fmt_ts(settled[-1]))))


def check_config_parity(directory: Path, other: Path, timeframes: Sequence[str],
                        results: List[Finding]) -> None:
    """Every statistic file carries the same configuration as the other terminal's."""
    compared = 0
    differing = 0
    for source, prefix in SOURCES:
        if source in NO_STATISTIC:
            continue
        for tf in timeframes:
            name = '%s_%s_%s_Statistic.txt' % (prefix, SYMBOL, tf)
            label = 'config %s/%s' % (source, tf)
            mine = read_config(directory / name)
            theirs = read_config(other / name)
            if mine is None or theirs is None:
                differing += 1
                results.append(('FAIL', label, 'cannot compare: %s is missing or empty on %s'
                                % (name, 'this terminal' if mine is None else 'the other terminal')))
                continue
            compared += 1
            if config_hash(mine) == config_hash(theirs):
                continue
            differing += 1
            keys = sorted(k for k in set(mine) | set(theirs) if mine.get(k) != theirs.get(k))
            shown = '; '.join("'%s': this=%s other=%s" % (k, mine.get(k, '(absent)'),
                                                          theirs.get(k, '(absent)'))
                              for k in keys[:3]) + (' ...' if len(keys) > 3 else '')
            results.append(('FAIL', label, 'configuration differs -- a promote would also '
                                           'change this indicator\'s tuning: %s' % shown))
    if not differing:
        results.append(('PASS', 'config parity', '%d statistic files carry identical '
                        'configuration (same config_hash): a promote would change the terminal '
                        'and nothing else' % compared))


def run_checks(directory: Path, now: float, timeframes: Sequence[str] = tuple(TIMEFRAMES),
               max_age: int = DEFAULT_MAX_AGE_SEC,
               max_calendar_age: int = DEFAULT_MAX_CALENDAR_AGE_SEC,
               max_specs_age: int = DEFAULT_MAX_SPECS_AGE_SEC,
               ignore_market_hours: bool = False,
               compare_dir: Optional[Path] = None) -> List[Finding]:
    results: List[Finding] = []
    market_open = is_market_open_xauusd(now)
    lag_applies = market_open or ignore_market_hours
    if not lag_applies:
        results.append(('SKIP', 'bar lag', 'XAUUSD is closed right now: the newest bar is '
                                           'legitimately old, so only file ages are checked '
                                           '(--ignore-market-hours forces the bar check)'))
    for source, prefix in SOURCES:
        for tf in timeframes:
            check_timeseries(directory, source, prefix, tf, now, max_age, lag_applies, results)
    for source, prefix in SOURCES:
        if source in NO_STATISTIC:
            continue
        for tf in timeframes:
            check_statistic(directory, source, prefix, tf, now, max_age, results)
    check_best_effort_file(
        directory, CALENDAR_FILE, 'calendar', max_calendar_age, now,
        'promoting here would stop economic-calendar capture with no error; attach '
        'EconomicCalendarExport_v2_29 on this terminal', results)
    check_best_effort_file(
        directory, SYMBOL_SPECS_FILE, 'symbol specs', max_specs_age, now,
        'promoting here would stop the broker figures refreshing with no error; attach '
        'SymbolSpecsExport_v2_29 to an XAUUSD chart (it writes nothing for ~30 minutes: '
        'it needs 30 spread samples taken while quotes are live)', results)
    check_extras(directory, timeframes, results)
    if compare_dir is not None:
        check_parity(directory, compare_dir, timeframes, results)
        check_config_parity(directory, compare_dir, timeframes, results)
    return results


def summarise(results: Sequence[Finding]) -> Dict[str, int]:
    counts = {'PASS': 0, 'FAIL': 0, 'SKIP': 0, 'INFO': 0}
    for status, _, _ in results:
        counts[status] = counts.get(status, 0) + 1
    return counts


def print_report(directory: Path, now: float, results: Sequence[Finding], quiet: bool) -> None:
    print('Terminal export directory : %s' % directory)
    print('Checked at                : %s   (XAUUSD market %s)' % (
        fmt_ts(int(now)), 'OPEN' if is_market_open_xauusd(now) else 'CLOSED'))
    print('')
    for status, label, detail in results:
        if quiet and status == 'PASS':
            continue
        print('  %-4s  %-22s %s' % (status, label, detail))
    counts = summarise(results)
    print('')
    checked = counts['PASS'] + counts['FAIL']
    if counts['FAIL']:
        print('RESULT: FAIL -- %d of %d check(s) failed. Do NOT promote to this terminal.'
              % (counts['FAIL'], checked))
    else:
        print('RESULT: PASS -- %d check(s) passed. The collector would find every file it needs.'
              % counts['PASS'])
        print('        (This does not run the collector\'s cross-source validation: see the '
              'runbook, section 9.5.)')


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(
        description='Read-only readiness check of one MT5 terminal export directory.')
    ap.add_argument('--dir', required=True, help='the terminal\'s MQL5\\Files directory')
    ap.add_argument('--max-age', type=int, default=DEFAULT_MAX_AGE_SEC,
                    help='max age in seconds of an indicator export (default %(default)s)')
    ap.add_argument('--max-calendar-age', type=int, default=DEFAULT_MAX_CALENDAR_AGE_SEC)
    ap.add_argument('--max-specs-age', type=int, default=DEFAULT_MAX_SPECS_AGE_SEC)
    ap.add_argument('--timeframes', nargs='+', default=TIMEFRAMES, choices=sorted(TF_SECONDS))
    ap.add_argument('--compare-dir', help='the other terminal\'s MQL5\\Files (normally the '
                                          'active one): compare settled OHLC bars and the '
                                          'configuration of every statistic file')
    ap.add_argument('--ignore-market-hours', action='store_true',
                    help='apply the newest-bar check even while XAUUSD is closed')
    ap.add_argument('--quiet', action='store_true', help='print problems and the result only')
    args = ap.parse_args(argv)

    directory = Path(args.dir)
    if not directory.is_dir():
        print('ERROR: not a directory: %s' % directory)
        return 2
    compare = Path(args.compare_dir) if args.compare_dir else None
    if compare is not None and not compare.is_dir():
        print('ERROR: --compare-dir is not a directory: %s' % compare)
        return 2

    now = time.time()
    results = run_checks(directory, now, tuple(args.timeframes), args.max_age,
                         args.max_calendar_age, args.max_specs_age,
                         args.ignore_market_hours, compare)
    print_report(directory, now, results, args.quiet)
    return 1 if summarise(results)['FAIL'] else 0


if __name__ == '__main__':
    sys.exit(main())
