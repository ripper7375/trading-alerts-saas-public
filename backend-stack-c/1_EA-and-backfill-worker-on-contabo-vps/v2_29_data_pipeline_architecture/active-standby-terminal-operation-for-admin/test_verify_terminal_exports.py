"""Tests for verify_terminal_exports.py -- the read-only readiness check of a terminal.

Run either way (there is no pytest config in this stack):

    python -m pytest test_verify_terminal_exports.py -q
    python test_verify_terminal_exports.py

WHY THIS TOOL HAS ITS OWN TEST FILE
-----------------------------------
promote_terminal.bat used to judge a terminal by "is ANY .txt in the folder newer
than 15 minutes". One live file hides 55 dead ones, and the collector rejects a
whole cycle when a single one of the 15 per-bar exports is missing. The tool
replaced that with a per-file check, so the tests that matter are the ones where
exactly ONE thing is wrong in an otherwise perfect directory:

  test_one_stale_file_among_fresh_ones_fails      -- the old check passed this
  test_missing_indicator_file_fails               -- the collector rejects the cycle
  test_stale_bar_with_fresh_file_fails_while_market_open
                                                  -- terminal writing, chart frozen

The pinning tests keep the literal copies in the tool (source list, market-hours
rule, constants) equal to export_collector_validator_v2, so a new 16th indicator
or a changed rule cannot leave this tool silently checking an old world.
"""
import contextlib
import io
import os
import shutil
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))          # the collector, for the pinning tests

import verify_terminal_exports as v            # noqa: E402
import export_collector_validator_v2 as collector  # noqa: E402

# A Tuesday, 14:37:20 UTC: XAUUSD is open (server time is UTC+2 after US DST ended
# on 2026-11-01). The slot the collector would use is 14:35:00.
NOW = datetime(2026, 11, 10, 14, 37, 20, tzinfo=timezone.utc).timestamp()
SLOT = int(NOW) // 300 * 300
# A Saturday morning: closed.
SATURDAY = datetime(2026, 11, 14, 10, 0, 0, tzinfo=timezone.utc).timestamp()


# ----------------------------------------------------------------------------
# Fixture builders
# ----------------------------------------------------------------------------
def price(ts: int) -> float:
    """A deterministic close for a bar time, so two terminals agree exactly."""
    return round(2650.0 + ((ts // 300) % 97) * 0.37, 2)


def write_series(path: Path, source: str, tf: str, newest: int, rows: int = 100,
                 volume_offset: int = 0, header_only: bool = False) -> None:
    tf_sec = v.TF_SECONDS[tf]
    if source == 'ohlcv':
        header = ['timestamp', 'symbol', 'timeframe', 'close',
                  'ohlcv_open', 'ohlcv_high', 'ohlcv_low', 'ohlcv_volume']
    else:
        header = ['timestamp', 'symbol', 'timeframe', 'close', 'value']
    lines = ['\t'.join(header)]
    if not header_only:
        for i in range(rows):
            ts = newest - (rows - 1 - i) * tf_sec
            close = price(ts)
            if source == 'ohlcv':
                lines.append('\t'.join([str(ts), 'XAUUSD', tf, '%.2f' % close,
                                        '%.2f' % (close - 0.20), '%.2f' % (close + 0.50),
                                        '%.2f' % (close - 0.60), str(100 + i + volume_offset)]))
            else:
                lines.append('\t'.join([str(ts), 'XAUUSD', tf, '%.2f' % close, '1.0']))
    path.write_bytes(('\r\n'.join(lines) + '\r\n').encode('utf-8'))


DEFAULT_CONFIG = (('Timeframe (Sec)', '300'), ('Regression Centroids (Box B)', '5'),
                  ('Time-Decay Lambda', '0.5'), ('Projection Mode', 'DYNAMIC'),
                  ('Frozen Slope (b)', '0.0'))


def stat_text(source: str, drop=(), config=None, measurements=()) -> str:
    """A statistic file: configuration lines (labels the collector hashes), some
    measurement lines (which it does not), and the section headers the tool demands."""
    lines = ['[PARAMETERS]']
    lines += ['%s: %s' % kv for kv in (DEFAULT_CONFIG if config is None else config)]
    lines += ['%s: %s' % kv for kv in measurements]
    for marker in v.REQUIRED_SECTIONS.get(source, ()):
        if marker in drop:
            continue
        full = '[SUPPORT-RESISTANCE AUTO-CALIBRATION]' if marker == '[SUPPORT-RESISTANCE' \
            else marker + ']'
        lines += [full, 'Key: 1']
    return '\n'.join(lines) + '\n'


def touch(path: Path, mtime: float) -> None:
    os.utime(str(path), (mtime, mtime))


def build_dir(root: Path, now: float = NOW, age: int = 30, rows: int = 100,
              ohlcv_rows: int = v.PIPELINE_BARS) -> Path:
    """A complete, healthy terminal directory: every file the collector needs, written
    `age` seconds before `now`, newest bar current. The OHLCV spine holds the pipeline's
    3000 bars; the other files are small, since only their newest bar and age matter."""
    root.mkdir(parents=True, exist_ok=True)
    slot = int(now) // 300 * 300
    mtime = now - age
    for source, prefix in v.SOURCES:
        for tf in v.TIMEFRAMES:
            tf_sec = v.TF_SECONDS[tf]
            p = root / ('%s_XAUUSD_%s.txt' % (prefix, tf))
            write_series(p, source, tf, slot - slot % tf_sec, ohlcv_rows if source == 'ohlcv' else rows)
            touch(p, mtime)
            if source not in v.NO_STATISTIC:
                sp = root / ('%s_XAUUSD_%s_Statistic.txt' % (prefix, tf))
                sp.write_text(stat_text(source), encoding='utf-8')
                touch(sp, mtime)
    for name, body in ((v.CALENDAR_FILE, 'event\n'), (v.SYMBOL_SPECS_FILE, 'h\nrow\n')):
        p = root / name
        p.write_text(body, encoding='utf-8')
        touch(p, mtime)
    return root


def by_label(results):
    return {label: (status, detail) for status, label, detail in results}


def fails(results):
    return [(label, detail) for status, label, detail in results if status == 'FAIL']


class Tmp(object):
    def __enter__(self):
        self.path = Path(tempfile.mkdtemp(prefix='verify_terminal_'))
        return self.path

    def __exit__(self, *exc):
        shutil.rmtree(str(self.path), ignore_errors=True)


# ----------------------------------------------------------------------------
# Pinning: the literal copies in the tool equal the collector's
# ----------------------------------------------------------------------------
def test_source_list_matches_the_collector():
    expected = [(key, spec['prefix']) for key, spec in collector.SOURCES.items()]
    assert v.SOURCES == expected, 'source list drifted from the collector: %r vs %r' % (
        v.SOURCES, expected)
    assert set(v.NO_STATISTIC) == set(collector.SOURCES) - set(collector.STAT_SOURCES), \
        'the set of sources without a statistic file drifted'
    assert tuple(collector.CENTROID_VARIANTS) == v.CENTROID_SOURCES
    assert v.SYMBOL == collector.SYMBOL and v.TF_SECONDS == collector.TF_SECONDS
    assert v.SLOT_SEC == collector.CYCLE_INTERVAL_SEC
    assert v.MAX_BAR_LAG_MULTIPLIER == collector.MAX_BAR_LAG_MULTIPLIER
    assert v.CALENDAR_FILE == collector.ECONOMIC_CALENDAR_FILE
    assert v.SYMBOL_SPECS_FILE == collector.SYMBOL_SPECS_FILE


def test_market_hours_rule_matches_the_collector():
    start = datetime(2026, 1, 1, tzinfo=timezone.utc).timestamp()
    for i in range(0, 14500):                       # a year, every 37 minutes: both DST changes
        ts = start + i * 37 * 60
        assert v.is_market_open_xauusd(ts) == collector.is_market_open_xauusd(ts), \
            'market-hours rule differs at %s' % v.fmt_ts(int(ts))


def test_config_labels_and_hash_match_the_collector():
    """The parity check is only worth anything if its notion of 'configuration' and its
    hash are the collector's own. Pinned against the real parse_statistic_file()."""
    assert v.CONFIG_LABELS == frozenset(collector.STAT_CONFIG_LABELS), \
        'configuration labels drifted from the collector'
    text = '\n'.join([
        '[PARAMETERS]', 'Timeframe (Sec): 300', 'Regression Centroids (Box B): 5',
        'Time-Decay Lambda: 0.5', 'R-Square: 0.91',                 # a measurement: not hashed
        '[FROZEN_SNAPSHOT]', 'Projection Mode: DYNAMIC', 'Projection Mode: FROZEN',   # last one wins
        'Frozen Slope (b): 0.125', 'Sample (n): 12', '[EMPTY SECTION]', ''])
    with Tmp() as d:
        p = d / 'x_XAUUSD_M5_Statistic.txt'
        p.write_text(text, encoding='utf-8')
        real = collector.parse_statistic_file(p)
        mine = v.read_config(p)
        assert mine is not None and real is not None
        assert v.config_hash(mine) == real['config_hash'], 'hash differs from the collector\'s'
        assert mine['Projection Mode'] == 'FROZEN' and 'R-Square' not in mine


def test_the_expected_set_is_56_files():
    assert len(v.expected_names(['M5', 'M15'])) == 56      # 30 series + 24 statistics + 2


# ----------------------------------------------------------------------------
# A healthy directory
# ----------------------------------------------------------------------------
def test_complete_fresh_directory_passes():
    with Tmp() as d:
        build_dir(d)
        results = v.run_checks(d, NOW)
        assert not fails(results), 'a healthy directory failed: %r' % fails(results)
        assert v.summarise(results)['PASS'] == 56, v.summarise(results)


def test_each_line_names_the_source_and_timeframe():
    with Tmp() as d:
        build_dir(d)
        labels = by_label(v.run_checks(d, NOW))
        for source, _ in v.SOURCES:
            for tf in v.TIMEFRAMES:
                assert '%s/%s' % (source, tf) in labels, 'no line for %s/%s' % (source, tf)


# ----------------------------------------------------------------------------
# One thing wrong in an otherwise perfect directory
# ----------------------------------------------------------------------------
def test_missing_indicator_file_fails():
    with Tmp() as d:
        build_dir(d)
        (d / 'Cherry-Pick-B_XAUUSD_M15.txt').unlink()
        bad = dict(fails(v.run_checks(d, NOW)))
        assert list(bad) == ['cherry_b/M15'], bad
        assert 'MISSING' in bad['cherry_b/M15'] and 'rejects the whole cycle' in bad['cherry_b/M15']


def test_one_stale_file_among_fresh_ones_fails():
    """The failure the old 'any file newer than 15 minutes' check could not see."""
    with Tmp() as d:
        build_dir(d)
        touch(d / 'ZigZag_XAUUSD_M5.txt', NOW - 600)
        bad = dict(fails(v.run_checks(d, NOW)))
        assert list(bad) == ['zigzag/M5'], bad
        assert 'written 600s ago' in bad['zigzag/M5']


def test_age_limit_is_inclusive_at_120_seconds():
    with Tmp() as d:
        build_dir(d)
        touch(d / 'OHLCV_XAUUSD_M5.txt', NOW - 120)
        assert not fails(v.run_checks(d, NOW)), 'exactly 120 s must pass'
        touch(d / 'OHLCV_XAUUSD_M5.txt', NOW - 121)
        assert [label for label, _ in fails(v.run_checks(d, NOW))] == ['ohlcv/M5']


def test_max_age_is_a_parameter():
    with Tmp() as d:
        build_dir(d, age=200)
        assert len(fails(v.run_checks(d, NOW))) == 54, 'every indicator file is 200 s old'
        assert not fails(v.run_checks(d, NOW, max_age=300))


def test_shallow_ohlcv_history_fails_because_the_stored_window_would_not_be_rewritten():
    """A terminal still loading its history exports fewer than 3000 bars. Promote to it and the
    oldest stored bars are never overwritten, so the gateway counts them as pre-promote rows and
    RETUNING lasts until they age out of the window."""
    with Tmp() as d:
        build_dir(d, ohlcv_rows=2500)
        bad = dict(fails(v.run_checks(d, NOW)))
        assert sorted(bad) == ['ohlcv/M15', 'ohlcv/M5'], bad
        assert 'only 2500 of the 3000 bars' in bad['ohlcv/M5'] and 'still loading' in bad['ohlcv/M5']
    with Tmp() as d:                  # exactly the pipeline's window is enough
        build_dir(d, ohlcv_rows=3000)
        assert not fails(v.run_checks(d, NOW))


def test_only_the_ohlcv_spine_is_held_to_3000_rows():
    with Tmp() as d:
        build_dir(d, rows=10)         # every other source is tiny in this fixture
        assert not fails(v.run_checks(d, NOW))


def test_header_only_file_fails():
    with Tmp() as d:
        build_dir(d)
        write_series(d / 'Support_Line_XAUUSD_M5.txt', 'support', 'M5', SLOT, header_only=True)
        touch(d / 'Support_Line_XAUUSD_M5.txt', NOW - 30)
        bad = dict(fails(v.run_checks(d, NOW)))
        assert 'no data rows' in bad['support/M5'], bad


def test_stale_bar_with_fresh_file_fails_while_market_open():
    """A terminal that is writing every minute but whose chart has no live data."""
    with Tmp() as d:
        build_dir(d)
        write_series(d / 'Resistance_Line_XAUUSD_M5.txt', 'resistance', 'M5', SLOT - 3600)
        touch(d / 'Resistance_Line_XAUUSD_M5.txt', NOW - 30)
        bad = dict(fails(v.run_checks(d, NOW)))
        assert list(bad) == ['resistance/M5'], bad
        assert 'behind the slot' in bad['resistance/M5'] and 'max 600s' in bad['resistance/M5']


def test_bar_lag_boundary_is_two_bar_periods_like_the_collector():
    with Tmp() as d:
        build_dir(d)
        p = d / 'ZScore_XAUUSD_M5.txt'
        write_series(p, 'zscore', 'M5', SLOT - 600)          # lag exactly 600 s
        touch(p, NOW - 30)
        assert not fails(v.run_checks(d, NOW)), 'a lag of exactly 2 x 300 s must pass'
        write_series(p, 'zscore', 'M5', SLOT - 900)          # lag 900 s
        touch(p, NOW - 30)
        assert [label for label, _ in fails(v.run_checks(d, NOW))] == ['zscore/M5']
        q = d / 'ZScore_XAUUSD_M15.txt'
        write_series(q, 'zscore', 'M15', SLOT - SLOT % 900 - 1800 + 900)   # M15 limit is 1800 s
        touch(q, NOW - 30)
        assert not [f for f in fails(v.run_checks(d, NOW)) if f[0] == 'zscore/M15']


def test_bar_check_is_skipped_while_the_market_is_closed():
    with Tmp() as d:
        build_dir(d, now=SATURDAY)
        # Friday's last bar is hours old, which is normal on a Saturday ...
        for source, prefix in v.SOURCES:
            for tf in v.TIMEFRAMES:
                p = d / ('%s_XAUUSD_%s.txt' % (prefix, tf))
                write_series(p, source, tf, int(SATURDAY) - 12 * 3600,
                             rows=v.PIPELINE_BARS if source == 'ohlcv' else 100)
                touch(p, SATURDAY - 30)
        results = v.run_checks(d, SATURDAY)
        assert not fails(results), fails(results)
        assert by_label(results)['bar lag'][0] == 'SKIP'
        # ... but a file that stopped being written is still caught, market closed or not.
        touch(d / 'OHLCV_XAUUSD_M5.txt', SATURDAY - 900)
        assert [label for label, _ in fails(v.run_checks(d, SATURDAY))] == ['ohlcv/M5']
        # and the flag forces the bar check on
        touch(d / 'OHLCV_XAUUSD_M5.txt', SATURDAY - 30)
        forced = v.run_checks(d, SATURDAY, ignore_market_hours=True)
        assert len(fails(forced)) == 30, 'every 12-hour-old bar must fail when forced'


# ----------------------------------------------------------------------------
# Statistic files
# ----------------------------------------------------------------------------
def test_missing_statistic_file_fails():
    with Tmp() as d:
        build_dir(d)
        (d / 'Fractal_EDT_XAUUSD_M5_Statistic.txt').unlink()
        assert [label for label, _ in fails(v.run_checks(d, NOW))] == ['fractal_edt/M5 stat']


def test_centroid_statistic_without_the_new_sections_fails():
    """A pre-2026-09-18 .ex5 writes none of them: its new fields just read as NULL."""
    with Tmp() as d:
        build_dir(d)
        p = d / 'Centriod_Best_Fit_A_XAUUSD_M5_Statistic.txt'
        p.write_text(stat_text('best_fit_a', drop=('[FROZEN_SNAPSHOT',)), encoding='utf-8')
        touch(p, NOW - 30)
        bad = dict(fails(v.run_checks(d, NOW)))
        assert list(bad) == ['best_fit_a/M5 stat'], bad
        assert '[FROZEN_SNAPSHOT' in bad['best_fit_a/M5 stat']
        assert 'recompile' in bad['best_fit_a/M5 stat']


def test_every_centroid_variant_is_held_to_the_three_sections():
    for source in v.CENTROID_SOURCES:
        with Tmp() as d:
            build_dir(d)
            prefix = dict(v.SOURCES)[source]
            p = d / ('%s_XAUUSD_M15_Statistic.txt' % prefix)
            p.write_text('[PARAMETERS]\nKey: 1\n', encoding='utf-8')
            touch(p, NOW - 30)
            assert [label for label, _ in fails(v.run_checks(d, NOW))] == [source + '/M15 stat']


def test_sr_statistic_needs_its_own_section_not_the_centroid_ones():
    with Tmp() as d:
        build_dir(d)
        p = d / 'S_R_Levels_XAUUSD_M5_Statistic.txt'
        p.write_text('[PARAMETERS]\nKey: 1\n', encoding='utf-8')
        touch(p, NOW - 30)
        bad = dict(fails(v.run_checks(d, NOW)))
        assert list(bad) == ['sr2_levels/M5 stat'] and '[SUPPORT-RESISTANCE' in bad['sr2_levels/M5 stat']
    with Tmp() as d:        # and the centroid sections are NOT demanded of the S/R files
        build_dir(d)
        assert not fails(v.run_checks(d, NOW))


def test_line_indicator_statistic_needs_no_section():
    with Tmp() as d:
        build_dir(d)
        p = d / 'Support_Line_XAUUSD_M5_Statistic.txt'
        p.write_text('anything at all\n', encoding='utf-8')
        touch(p, NOW - 30)
        assert not fails(v.run_checks(d, NOW))


def test_stale_statistic_file_fails():
    with Tmp() as d:
        build_dir(d)
        touch(d / 'Cherry-Pick-A_XAUUSD_M5_Statistic.txt', NOW - 400)
        assert [label for label, _ in fails(v.run_checks(d, NOW))] == ['cherry_a/M5 stat']


# ----------------------------------------------------------------------------
# Calendar and symbol specs: the two lanes that die silently on a promote
# ----------------------------------------------------------------------------
def test_missing_calendar_fails_and_says_why():
    with Tmp() as d:
        build_dir(d)
        (d / v.CALENDAR_FILE).unlink()
        bad = dict(fails(v.run_checks(d, NOW)))
        assert list(bad) == ['calendar'] and 'no error' in bad['calendar']


def test_missing_symbol_specs_fails_and_mentions_the_warmup():
    with Tmp() as d:
        build_dir(d)
        (d / v.SYMBOL_SPECS_FILE).unlink()
        bad = dict(fails(v.run_checks(d, NOW)))
        assert list(bad) == ['symbol specs'] and '30 spread samples' in bad['symbol specs']


def test_calendar_and_specs_have_their_own_age_limits():
    with Tmp() as d:
        build_dir(d)
        touch(d / v.CALENDAR_FILE, NOW - 1500)           # exporter interval is 900 s
        touch(d / v.SYMBOL_SPECS_FILE, NOW - 500)        # exporter interval is 300 s
        assert not fails(v.run_checks(d, NOW)), 'both are within two export intervals'
        touch(d / v.CALENDAR_FILE, NOW - 2000)
        touch(d / v.SYMBOL_SPECS_FILE, NOW - 700)
        assert sorted(label for label, _ in fails(v.run_checks(d, NOW))) == ['calendar', 'symbol specs']


def test_empty_calendar_file_fails():
    with Tmp() as d:
        build_dir(d)
        (d / v.CALENDAR_FILE).write_text('', encoding='utf-8')
        touch(d / v.CALENDAR_FILE, NOW - 30)
        assert [label for label, _ in fails(v.run_checks(d, NOW))] == ['calendar']


def test_other_files_are_reported_but_never_fail():
    with Tmp() as d:
        build_dir(d)
        (d / 'OHLCV_EURUSD_M5.txt').write_text('x\n', encoding='utf-8')
        results = v.run_checks(d, NOW)
        assert not fails(results)
        assert by_label(results)['other files'][0] == 'INFO'
        assert 'OHLCV_EURUSD_M5.txt' in by_label(results)['other files'][1]


# ----------------------------------------------------------------------------
# --compare-dir: are the two terminals seeing the same market?
# ----------------------------------------------------------------------------
def test_parity_identical_terminals_pass_even_if_tick_volume_differs():
    with Tmp() as a, Tmp() as b:
        build_dir(a)
        build_dir(b)
        write_series(b / 'OHLCV_XAUUSD_M5.txt', 'ohlcv', 'M5', SLOT, volume_offset=7)
        results = v.run_checks(a, NOW, compare_dir=b)
        assert not fails(results), fails(results)
        assert by_label(results)['parity OHLCV/M5'][0] == 'PASS'


def test_parity_difference_in_a_settled_bar_fails():
    with Tmp() as a, Tmp() as b:
        build_dir(a)
        build_dir(b)
        p = b / 'OHLCV_XAUUSD_M5.txt'
        lines = p.read_bytes().decode('utf-8').split('\r\n')
        n = len(lines) - 2                                   # index of the newest row (the last item is '')
        parts = lines[n - 10].split('\t')                    # a settled bar inside the compared window
        parts[3] = '%.2f' % (float(parts[3]) + 1.5)
        lines[n - 10] = '\t'.join(parts)
        p.write_bytes('\r\n'.join(lines).encode('utf-8'))
        touch(p, NOW - 30)
        bad = dict(fails(v.run_checks(a, NOW, compare_dir=b)))
        assert list(bad) == ['parity OHLCV/M5'] and '1 of' in bad['parity OHLCV/M5']


def test_parity_ignores_the_two_newest_bars():
    with Tmp() as a, Tmp() as b:
        build_dir(a)
        build_dir(b)
        p = b / 'OHLCV_XAUUSD_M5.txt'
        lines = p.read_bytes().decode('utf-8').split('\r\n')
        n = len(lines) - 2
        for i in (n, n - 1):                                   # the forming bar and the one just closed
            parts = lines[i].split('\t')
            parts[3] = '%.2f' % (float(parts[3]) + 9.0)
            lines[i] = '\t'.join(parts)
        p.write_bytes('\r\n'.join(lines).encode('utf-8'))
        touch(p, NOW - 30)
        assert not fails(v.run_checks(a, NOW, compare_dir=b))


def test_parity_needs_enough_bars_in_common():
    with Tmp() as a, Tmp() as b:
        build_dir(a)
        build_dir(b, rows=20, ohlcv_rows=20)                   # a terminal with a shallow history
        bad = dict(fails(v.run_checks(a, NOW, compare_dir=b)))
        assert 'parity OHLCV/M5' in bad and 'shallower history' in bad['parity OHLCV/M5']


def _set_stat(directory, source, tf, **kw):
    prefix = dict(v.SOURCES)[source]
    p = directory / ('%s_XAUUSD_%s_Statistic.txt' % (prefix, tf))
    p.write_text(stat_text(source, **kw), encoding='utf-8')
    touch(p, NOW - 30)


def test_identical_configuration_passes_the_parity_check():
    with Tmp() as a, Tmp() as b:
        build_dir(a)
        build_dir(b)
        results = by_label(v.run_checks(a, NOW, compare_dir=b))
        assert results['config parity'][0] == 'PASS' and '24 statistic files' in results['config parity'][1]


def test_a_different_input_is_named_by_the_parity_check():
    with Tmp() as a, Tmp() as b:
        build_dir(a)
        build_dir(b)
        _set_stat(b, 'best_fit_b', 'M5', config=(('Timeframe (Sec)', '300'),
                  ('Regression Centroids (Box B)', '5'), ('Time-Decay Lambda', '0.0'),
                  ('Projection Mode', 'DYNAMIC'), ('Frozen Slope (b)', '0.0')))
        bad = dict(fails(v.run_checks(a, NOW, compare_dir=b)))
        assert list(bad) == ['config best_fit_b/M5'], bad
        assert "'Time-Decay Lambda': this=0.5 other=0.0" in bad['config best_fit_b/M5']


def test_projection_mode_counts_as_configuration():
    """DYNAMIC on one terminal and FROZEN on the other IS a different configuration:
    the gateway reads it as a promote, and so must this check."""
    with Tmp() as a, Tmp() as b:
        build_dir(a)
        build_dir(b)
        _set_stat(b, 'cherry_a', 'M15', config=(('Timeframe (Sec)', '300'),
                  ('Regression Centroids (Box B)', '5'), ('Time-Decay Lambda', '0.5'),
                  ('Projection Mode', 'FROZEN'), ('Frozen Slope (b)', '0.0')))
        bad = dict(fails(v.run_checks(a, NOW, compare_dir=b)))
        assert list(bad) == ['config cherry_a/M15'] and 'Projection Mode' in bad['config cherry_a/M15']


def test_measurements_are_not_configuration():
    """R-Square etc. drift every cycle and are not hashed by the collector: two
    interchangeable terminals differ in them all the time."""
    with Tmp() as a, Tmp() as b:
        build_dir(a)
        build_dir(b)
        _set_stat(a, 'non_a', 'M5', measurements=(('R-Square', '0.91'), ('Live Close', '2650.10')))
        _set_stat(b, 'non_a', 'M5', measurements=(('R-Square', '0.55'), ('Live Close', '2650.35')))
        assert not fails(v.run_checks(a, NOW, compare_dir=b))


def test_parity_check_fails_when_the_other_terminal_lacks_a_statistic_file():
    with Tmp() as a, Tmp() as b:
        build_dir(a)
        build_dir(b)
        (b / 'Support_Line_XAUUSD_M5_Statistic.txt').unlink()
        bad = dict(fails(v.run_checks(a, NOW, compare_dir=b)))
        assert 'config support/M5' in bad and 'the other terminal' in bad['config support/M5']


# ----------------------------------------------------------------------------
# The command line
# ----------------------------------------------------------------------------
def _run_main(argv):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = v.main(argv)
    return code, out.getvalue()


def test_main_exit_codes_and_report():
    now = time.time()
    with Tmp() as d:
        build_dir(d, now=now)
        code, text = _run_main(['--dir', str(d)])
        assert code == 0 and 'RESULT: PASS' in text, text
        (d / 'Most-Recent_XAUUSD_M5.txt').unlink()
        code, text = _run_main(['--dir', str(d)])
        assert code == 1 and 'RESULT: FAIL' in text and 'Do NOT promote' in text, text
        code, text = _run_main(['--dir', str(d), '--quiet'])
        assert 'PASS  ' not in text.replace('RESULT: PASS', ''), 'quiet mode must hide passing lines'
    code, text = _run_main(['--dir', str(d)])                   # directory is gone now
    assert code == 2 and 'ERROR' in text


def test_main_rejects_a_missing_compare_dir():
    with Tmp() as d:
        build_dir(d, now=time.time())
        code, text = _run_main(['--dir', str(d), '--compare-dir', str(d / 'nope')])
        assert code == 2 and '--compare-dir' in text


def test_report_is_pure_ascii():
    with Tmp() as d:
        build_dir(d)
        (d / v.CALENDAR_FILE).unlink()
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            v.print_report(d, NOW, v.run_checks(d, NOW), quiet=False)
        out.getvalue().encode('ascii')                          # raises on any non-ASCII character


if __name__ == '__main__':
    failures = 0
    for name, fn in sorted(globals().items()):
        if not name.startswith('test_') or not callable(fn):
            continue
        try:
            fn()
            print('PASS  %s' % name)
        except AssertionError as exc:
            failures += 1
            print('FAIL  %s: %s' % (name, exc))
        except Exception as exc:                          # noqa: BLE001
            failures += 1
            print('ERROR %s: %s: %s' % (name, type(exc).__name__, exc))
    print('\n%s - %d failure(s)' % ('FAILED' if failures else 'OK', failures))
    sys.exit(1 if failures else 0)
