"""Tests for switch_collector_terminal.py -- the tool that repoints MT5Collector.

Run either way (there is no pytest config in this stack):

    python -m pytest test_switch_collector_terminal.py -q
    python test_switch_collector_terminal.py

WHAT IS BEING PROTECTED
-----------------------
`nssm set MT5Collector AppParameters ...` replaces the WHOLE argument string. The
batch script that used to do this rebuilt it from constants typed into the script
(and assumed that terminal A lives in C:\\MT5-A, which it does not).

The live service on the VPS (checked 2026-11-14) is C:\\Python311\\python.exe with the
parameters `C:\\Scripts\\collector\\export_collector_validator_v2.py` and NOTHING else:
the collector then uses the defaults written in its script. The tests that matter
prove that the live string survives a switch character for character, except for the
one argument that was meant to change, in all three shapes a service can have:

  test_vps_apply_to_b_adds_the_argument_and_back_gives_the_original_byte_for_byte
                                                   -- the real one: no --export-dir
  test_replace_changes_only_the_export_dir_value   -- an explicit --export-dir, A to B
  test_back_and_forth_restores_the_exact_string    -- explicit, B and back, byte-equal
  test_apply_stops_when_the_value_read_back_differs -- never restart on an unproven set

No test here touches a real service or the real registry key of one: the reader and
the command runner are injected, and the registry reader is exercised against a
throw-away key under HKEY_CURRENT_USER.
"""
import contextlib
import io
import json
import ntpath
import os
import shutil
import sys
import tempfile
import uuid
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

import switch_collector_terminal as sw   # noqa: E402
import export_collector_validator_v2 as collector  # noqa: E402

SERVICE = 'MT5Collector'
NOW = datetime(2026, 11, 14, 5, 30, 0)


class Env(object):
    """Temp terminals A and B (real directories), a backup directory and a fake service."""

    def __init__(self, style='live', script_default='A', **fake_kw):
        self.root = Path(tempfile.mkdtemp(prefix='switch_terminal_'))
        self.a = self.root / 'MT5' / 'MQL5' / 'Files'
        self.b = self.root / 'MT5-B' / 'MQL5' / 'Files'
        self.a.mkdir(parents=True)
        self.b.mkdir(parents=True)
        self.backups = self.root / 'backups'
        self.db = r'C:\Scripts\database\xauusd.db'
        self.script = r'C:\Scripts\collector\export_collector_validator_v2.py'
        if style == 'vps':            # the real service (2026-11-14): the script and nothing else
            self.params = self.script
        elif style == 'live':         # an explicit --export-dir and --db, no --timeframes
            self.params = r'C:\Scripts\export_collector_validator_v2.py --export-dir %s --db %s' % (self.a, self.db)
        else:                         # what install_services.bat writes
            self.params = (r'C:\Scripts\collector\export_collector_validator_v2.py --export-dir "%s" '
                           r'--db "%s" --timeframes M5,M15' % (self.a, self.db))
        # DEFAULT_EXPORT_DIR as the deployed script spells it: 'A' = terminal A with forward
        # slashes (as in the real script); None = the script cannot be read; or any other path.
        self.script_default = str(self.a).replace('\\', '/') if script_default == 'A' else script_default
        self.script_reads = []
        self.now = NOW
        self.fake = FakeNssm(self.params, **fake_kw)

    def script_reader(self, path):
        self.script_reads.append(path)
        return self.script_default

    def argv(self, command, *extra):
        return [command, '--terminal-a', str(self.a), '--terminal-b', str(self.b),
                '--backup-dir', str(self.backups)] + list(extra)

    def run(self, command, *extra):
        out = io.StringIO()
        code = sw.main(self.argv(command, *extra), reader=self.fake.reader, runner=self.fake.runner,
                       out=out, now=self.now, sleep=lambda s: None, script_reader=self.script_reader)
        return code, out.getvalue()

    def close(self):
        shutil.rmtree(str(self.root), ignore_errors=True)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


class FakeNssm(object):
    def __init__(self, params, set_rc=0, restart_rc=0, set_effective=True, running=True):
        self.values = {'Application': r'C:\Python311\python.exe', 'AppParameters': params,
                       'AppDirectory': r'C:\Scripts', 'AppStdout': r'C:\Scripts\logs\collector.log',
                       'AppStderr': r'C:\Scripts\logs\collector.err.log'}
        self.calls = []
        self.set_rc, self.restart_rc = set_rc, restart_rc
        self.set_effective, self.running = set_effective, running

    def reader(self, service):
        return dict(self.values)

    def runner(self, argv):
        self.calls.append(list(argv))
        verb = argv[1] if argv[0] != 'sc' else 'sc'
        if verb == 'set':
            if self.set_effective and self.set_rc == 0:
                self.values['AppParameters'] = argv[4]
            return self.set_rc, 'set: Successfully'
        if verb == 'restart':
            return self.restart_rc, 'restart: ...'
        if verb == 'sc':
            return 0, 'STATE : %s' % ('4  RUNNING' if self.running else '1  STOPPED')
        raise AssertionError('unexpected command %r' % (argv,))


# ----------------------------------------------------------------------------
# Pure helpers
# ----------------------------------------------------------------------------
def test_replace_changes_only_the_export_dir_value():
    """The live service string (script in C:\\Scripts, no --timeframes) from A to B."""
    live = r'C:\Scripts\export_collector_validator_v2.py --export-dir C:\MT5\MQL5\Files --db C:\Scripts\database\xauusd.db'
    new = sw.replace_export_dir(live, r'C:\MT5-B\MQL5\Files')
    assert new == r'C:\Scripts\export_collector_validator_v2.py --export-dir C:\MT5-B\MQL5\Files --db C:\Scripts\database\xauusd.db'
    assert '--timeframes' not in new, 'an argument the service did not have was added'
    assert new.startswith(r'C:\Scripts\export_collector_validator_v2.py '), 'the script path moved'


def test_replace_keeps_quotes_and_the_other_arguments():
    params = (r'C:\Scripts\collector\export_collector_validator_v2.py --export-dir "C:\MT5\MQL5\Files" '
              r'--db "C:\Scripts\database\xauusd.db" --timeframes M5,M15')
    new = sw.replace_export_dir(params, r'C:\MT5-B\MQL5\Files')
    assert new == params.replace(r'C:\MT5\MQL5\Files', r'C:\MT5-B\MQL5\Files')


def test_replace_handles_the_equals_form_and_a_dir_at_the_end():
    assert sw.replace_export_dir(r'x.py --db d.db --export-dir=C:\MT5\MQL5\Files', r'C:\MT5-B\MQL5\Files') \
        == r'x.py --db d.db --export-dir=C:\MT5-B\MQL5\Files'


def test_replace_quotes_a_new_path_that_contains_a_space():
    new = sw.replace_export_dir(r'x.py --export-dir C:\MT5\MQL5\Files --db d', r'D:\My Terminals\B\MQL5\Files')
    assert '--export-dir "D:\\My Terminals\\B\\MQL5\\Files" --db d' in new


def test_replace_refuses_a_missing_or_a_duplicate_export_dir():
    for bad in (r'x.py --db d.db', r'x.py --export-dir C:\a --export-dir C:\b'):
        try:
            sw.replace_export_dir(bad, r'C:\MT5-B\MQL5\Files')
        except sw.SwitchError:
            continue
        raise AssertionError('accepted %r' % bad)
    assert sw.extract_export_dir(r'x.py --db d.db') is None
    assert sw.extract_export_dir(r'x.py --export-dir C:\a --export-dir C:\b') is None


def test_flag_lookalikes_are_not_the_argument():
    assert sw.extract_export_dir(r'x.py --export-directory C:\a --db d') is None
    assert sw.extract_export_dir(r'x.py --EXPORT-DIR C:\a') is None


def test_classify_ignores_case_slashes_quotes_and_trailing_slash():
    a, b = r'C:\MT5\MQL5\Files', r'C:\MT5-B\MQL5\Files'
    for text in (r'c:\mt5\mql5\files', 'C:/MT5/MQL5/Files', r'C:\MT5\MQL5\Files\\', '"C:\\MT5\\MQL5\\Files"'):
        assert sw.classify(text, a, b) == 'A', text
    assert sw.classify('C:/mt5-b/mql5/files/', a, b) == 'B'
    assert sw.classify(r'C:\MT5-A\MQL5\Files', a, b) == 'OTHER'
    assert sw.classify(None, a, b) == 'UNKNOWN'


def test_terminal_label_matches_the_collector_and_names_the_folder_above_mql5():
    for path in (r'C:\MT5\MQL5\Files', r'C:\MT5-B\MQL5\Files', 'C:/MT5-A/MQL5/Files', r'D:\x\MQL5', '', None, r'C:\plain'):
        assert sw.terminal_label(path) == collector.terminal_label(path), path
    assert sw.terminal_label(r'C:\MT5\MQL5\Files') == 'MT5'
    assert sw.terminal_label(r'C:\MT5-B\MQL5\Files') == 'MT5-B'


def test_script_path_is_the_first_py_token():
    live = r'C:\Scripts\collector\export_collector_validator_v2.py'
    assert sw.script_path_from_params(live) == live
    assert sw.script_path_from_params(r'"C:\My Scripts\collector.py" --export-dir C:\a') == r'C:\My Scripts\collector.py'
    assert sw.script_path_from_params(r'-u C:\x\collector.PY --db d.db') == r'C:\x\collector.PY'
    assert sw.script_path_from_params(r'--db d.db') is None
    assert sw.script_path_from_params(r'x.pyc --db d.db') is None, 'a .pyc file is not the script'
    assert sw.script_path_from_params('') is None


def test_resolve_script_joins_a_relative_path_to_the_app_directory():
    assert sw.resolve_script(r'collector.py', {'AppDirectory': r'C:\Scripts'}) == r'C:\Scripts\collector.py'
    assert sw.resolve_script(r'C:\x\collector.py', {'AppDirectory': r'C:\Scripts'}) == r'C:\x\collector.py'
    assert sw.resolve_script(r'collector.py', {}) == 'collector.py'
    assert sw.resolve_script(r'--db d', {'AppDirectory': r'C:\Scripts'}) is None


def test_parse_default_export_dir_reads_the_constant_and_nothing_else():
    src = ("# DEFAULT_EXPORT_DIR = 'C:/old'\n"
           "DEFAULT_EXPORT_DIR_OLD = 'C:/older'\n"
           "DEFAULT_DB_PATH = 'C:/Scripts/database/xauusd.db'\n"
           "DEFAULT_EXPORT_DIR = 'C:/MT5/MQL5/Files'\n"
           "x = DEFAULT_EXPORT_DIR\n"
           "# DEFAULT_EXPORT_DIR = 'C:/a commented-out line after it must not win'\n")
    assert sw.parse_default_export_dir(src) == 'C:/MT5/MQL5/Files'
    assert sw.parse_default_export_dir('DEFAULT_EXPORT_DIR = r"C:\\MT5\\MQL5\\Files"\n') == 'C:\\MT5\\MQL5\\Files'
    assert sw.parse_default_export_dir('    DEFAULT_EXPORT_DIR   =   "C:/x"  # note\n') == 'C:/x'
    assert sw.parse_default_export_dir('DEFAULT_EXPORT_DIR = os.environ["X"]\n') is None
    assert sw.parse_default_export_dir('') is None and sw.parse_default_export_dir(None) is None
    # the last assignment wins, as it does when Python runs the file
    assert sw.parse_default_export_dir("DEFAULT_EXPORT_DIR = 'C:/a'\nDEFAULT_EXPORT_DIR = 'C:/b'\n") == 'C:/b'


def test_the_repository_collector_has_the_default_the_tool_reads():
    """The tool reads a constant out of the collector's source: pin it to the real file."""
    default = sw.read_script_default(str(HERE.parent / 'export_collector_validator_v2.py'))
    assert default is not None, 'DEFAULT_EXPORT_DIR is gone from the collector: the tool cannot say which terminal it reads'
    assert default == collector.DEFAULT_EXPORT_DIR
    assert sw.classify(default, r'C:\MT5\MQL5\Files', r'C:\MT5-B\MQL5\Files') == 'A', default


def test_read_script_default_reads_the_deployed_file_and_survives_a_missing_one():
    root = Path(tempfile.mkdtemp(prefix='switch_script_'))
    try:
        script = root / 'export_collector_validator_v2.py'
        script.write_text("DEFAULT_EXPORT_DIR = 'C:/MT5/MQL5/Files'\n", encoding='utf-8')
        assert sw.read_script_default(str(script)) == 'C:/MT5/MQL5/Files'
        script.write_text('# no such constant here\n', encoding='utf-8')
        assert sw.read_script_default(str(script)) is None
        assert sw.read_script_default(str(root / 'missing.py')) is None
    finally:
        shutil.rmtree(str(root), ignore_errors=True)


def test_add_then_remove_is_a_byte_exact_round_trip():
    for original in (r'C:\Scripts\collector\export_collector_validator_v2.py',
                     r'C:\Scripts\collector\export_collector_validator_v2.py --db C:\Scripts\database\xauusd.db',
                     r'"C:\My Scripts\x.py" --timeframes M5,M15'):
        added = sw.add_export_dir(original, r'C:\MT5-B\MQL5\Files')
        assert added == original + r' --export-dir C:\MT5-B\MQL5\Files'
        assert sw.remove_export_dir(added) == original, original
    # the argument in the middle: only that argument and the space in front of it go
    assert sw.remove_export_dir(r'x.py --export-dir "C:\a b" --db d') == r'x.py --db d'
    assert sw.remove_export_dir(r'x.py --export-dir=C:\a --db d') == r'x.py --db d'


def test_add_quotes_a_path_with_a_space_and_never_doubles_the_separator():
    assert sw.add_export_dir(r'x.py', r'D:\My Terminals\B\MQL5\Files') == r'x.py --export-dir "D:\My Terminals\B\MQL5\Files"'
    assert sw.add_export_dir('x.py ', r'C:\b') == r'x.py --export-dir C:\b'


def test_add_and_remove_refuse_to_guess():
    try:
        sw.add_export_dir(r'x.py --export-dir C:\a', r'C:\b')
    except sw.SwitchError:
        pass
    else:
        raise AssertionError('added a second --export-dir')
    for bad in (r'x.py --db d', r'x.py --export-dir C:\a --export-dir C:\b'):
        try:
            sw.remove_export_dir(bad)
        except sw.SwitchError:
            continue
        raise AssertionError('removed from %r' % bad)


def test_effective_export_dir_explicit_default_ambiguous_unknown():
    d = 'C:/MT5/MQL5/Files'
    assert sw.effective_export_dir(r'x.py --export-dir C:\MT5-B\MQL5\Files', d) == (r'C:\MT5-B\MQL5\Files', 'explicit')
    assert sw.effective_export_dir('x.py', d) == (r'C:\MT5\MQL5\Files', 'default')
    assert sw.effective_export_dir('x.py', None) == (None, 'unknown')
    assert sw.effective_export_dir(r'x.py --export-dir C:\a --export-dir C:\b', d) == (None, 'ambiguous')
    assert sw.effective_export_dir(r'x.py --export-dir C:\a', None)[1] == 'explicit', 'an explicit value needs no script'


def test_plan_change_covers_every_case():
    a, b = r'C:\MT5\MQL5\Files', r'C:\MT5-B\MQL5\Files'
    default_a = 'C:/MT5/MQL5/Files'
    orig = r'x.py'
    on_b = r'x.py --export-dir C:\MT5-B\MQL5\Files'
    on_a = r'x.py --export-dir C:\MT5\MQL5\Files'
    # no --export-dir, and the script's default is A
    assert sw.plan_change(orig, 'B', b, a, default_a, None) == (on_b, 'add')
    assert sw.plan_change(orig, 'A', a, a, default_a, None) == (orig, 'nothing')
    # the default cannot be read: B is still added, and A is said explicitly, never assumed
    assert sw.plan_change(orig, 'B', b, a, None, None) == (on_b, 'add')
    assert sw.plan_change(orig, 'A', a, a, None, None) == (on_a, 'add')
    # the default is some other directory: A has to be said explicitly
    assert sw.plan_change(orig, 'A', a, a, 'D:/other', None) == (on_a, 'add')
    # on B because the last switch ADDED the argument, and the default is A: remove it again
    assert sw.plan_change(on_b, 'A', a, a, default_a, False) == (orig, 'remove')
    # on B, but the original had an explicit value, or there is no backup: replace, never rely on the default
    assert sw.plan_change(on_b, 'A', a, a, default_a, True) == (on_a, 'replace')
    assert sw.plan_change(on_b, 'A', a, a, default_a, None) == (on_a, 'replace')
    # removal needs the default to BE A
    assert sw.plan_change(on_b, 'A', a, a, 'D:/other', False)[1] == 'replace'
    assert sw.plan_change(on_b, 'A', a, a, None, False)[1] == 'replace'
    # already there
    assert sw.plan_change(on_b, 'B', b, a, default_a, False) == (on_b, 'nothing')
    # an explicit A goes to B by a plain replace, other arguments untouched
    assert sw.plan_change(r'x.py --export-dir C:\MT5\MQL5\Files --db d', 'B', b, a, default_a, None) == \
        (r'x.py --export-dir C:\MT5-B\MQL5\Files --db d', 'replace')


def test_plan_change_refuses_two_export_dirs_in_every_direction():
    """Which of two --export-dir arguments is meant? Never guessed, whichever way the switch goes."""
    a, b = r'C:\MT5\MQL5\Files', r'C:\MT5-B\MQL5\Files'
    dup = r'x.py --export-dir C:\a --export-dir C:\b'
    for to, target in (('A', a), ('B', b)):
        for backup in (None, False, True):
            try:
                sw.plan_change(dup, to, target, a, 'C:/MT5/MQL5/Files', backup)
            except sw.SwitchError as exc:
                assert 'refusing to guess' in str(exc), str(exc)
            else:
                raise AssertionError('accepted two --export-dir (to %s, backup %r)' % (to, backup))


def test_latest_backup_had_export_dir_reads_the_newest_backup_only():
    root = Path(tempfile.mkdtemp(prefix='switch_backups_'))
    try:
        assert sw.latest_backup_had_export_dir(str(root / 'none'), SERVICE) is None
        assert sw.latest_backup_had_export_dir(str(root), SERVICE) is None
        (root / 'MT5Collector_AppParameters_20261114_050000.json').write_text(
            json.dumps({'app_parameters': r'x.py --export-dir C:\a'}), encoding='utf-8')
        assert sw.latest_backup_had_export_dir(str(root), SERVICE) is True
        (root / 'MT5Collector_AppParameters_20261114_060000.json').write_text(
            json.dumps({'app_parameters': 'x.py'}), encoding='utf-8')
        assert sw.latest_backup_had_export_dir(str(root), SERVICE) is False, 'the newest backup decides'
        (root / 'MT5Collector_AppParameters_20261114_070000.json').write_text('not json', encoding='utf-8')
        assert sw.latest_backup_had_export_dir(str(root), SERVICE) is None, 'an unreadable backup is "unknown"'
        (root / 'Other_AppParameters_20261114_080000.json').write_text(
            json.dumps({'app_parameters': r'x.py --export-dir C:\a'}), encoding='utf-8')
        assert sw.latest_backup_had_export_dir(str(root), 'Other') is True, 'another service has its own backups'
    finally:
        shutil.rmtree(str(root), ignore_errors=True)

# ----------------------------------------------------------------------------
# status / plan: read only
# ----------------------------------------------------------------------------
def test_status_batch_output_is_key_value_without_empty_values():
    with Env() as e:
        code, text = e.run('status', '--batch')
        assert code == 0
        kv = dict(line.split('=', 1) for line in text.splitlines())
        assert kv['ACTIVE'] == 'A' and kv['LABEL'] == 'MT5' and kv['EXPORT_DIR'] == str(e.a)
        assert kv['APPLICATION'] == r'C:\Python311\python.exe' and kv['STDERR_LOG'].endswith('collector.err.log')
        assert kv['EXPORT_DIR_SOURCE'] == 'explicit'
        assert all(v for v in kv.values()), 'an empty value would break FOR /F in the batch file'
        e.fake.values.pop('AppStderr')
        kv = dict(line.split('=', 1) for line in e.run('status', '--batch')[1].splitlines())
        assert kv['STDERR_LOG'] == '-'


def test_batch_status_failure_keeps_stdout_clean_for_the_batch_file():
    """A batch FOR /F reads stdout line by line: an error message there would be parsed
    as a variable. In --batch mode the refusal goes to stderr and stdout stays empty."""
    def broken(service):
        raise sw.SwitchError('cannot open the NSSM parameters of service "x"')
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stderr(err):
        code = sw.main(['status', '--batch'], reader=broken, runner=None, out=out)
    assert code == 1 and out.getvalue() == '' and 'REFUSED / FAILED' in err.getvalue()


def test_status_reports_b_other_and_unknown():
    with Env() as e:
        e.fake.values['AppParameters'] = e.params.replace(str(e.a), str(e.b))
        assert dict(l.split('=', 1) for l in e.run('status', '--batch')[1].splitlines())['ACTIVE'] == 'B'
        e.fake.values['AppParameters'] = e.params.replace(str(e.a), r'C:\somewhere\MQL5\Files')
        assert dict(l.split('=', 1) for l in e.run('status', '--batch')[1].splitlines())['ACTIVE'] == 'OTHER'
        e.fake.values['AppParameters'] = r'x.py --db d.db'
        e.script_default = None                      # no --export-dir, and no readable default
        code, text = e.run('status')
        assert code == 0 and 'UNKNOWN' in text


def test_plan_changes_nothing_and_shows_both_strings():
    with Env() as e:
        code, text = e.run('plan', '--to', 'B')
        assert code == 0 and e.fake.calls == [], 'plan must not run any command'
        assert not e.backups.exists(), 'plan must not write a backup'
        assert e.params in text and e.params.replace(str(e.a), str(e.b)) in text
        assert 'terminal_id "MT5-B"' in text and 'plan only' in text


def test_plan_says_when_nothing_would_change():
    with Env() as e:
        code, text = e.run('plan', '--to', 'A')
        assert code == 0 and 'Nothing to do' in text and e.fake.calls == []


# ----------------------------------------------------------------------------
# apply
# ----------------------------------------------------------------------------
def test_apply_happy_path_backs_up_sets_verifies_and_restarts():
    with Env() as e:
        old = e.params
        code, text = e.run('apply', '--to', 'B')
        assert code == 0, text
        new = old.replace(str(e.a), str(e.b))
        assert e.fake.calls[0] == ['nssm', 'set', SERVICE, 'AppParameters', new]
        assert e.fake.calls[1] == ['nssm', 'restart', SERVICE]
        assert e.fake.calls[2][:2] == ['sc', 'query']
        assert e.fake.values['AppParameters'] == new
        saved = list(e.backups.glob('MT5Collector_AppParameters_20261114_053000.json'))
        assert len(saved) == 1, 'the old string must be saved'
        import json
        assert json.loads(saved[0].read_text(encoding='utf-8'))['app_parameters'] == old
        assert 'read back: OK' in text and 'RUNNING' in text and ('exports=%s' % e.b) in text
        assert 'nssm set MT5Collector AppParameters "%s"' % old in text, 'the exact manual rollback is printed'


def test_apply_runs_nothing_but_set_restart_and_a_status_query():
    with Env() as e:
        e.run('apply', '--to', 'B')
        for argv in e.fake.calls:
            assert argv[:4] == ['nssm', 'set', SERVICE, 'AppParameters'] or argv == ['nssm', 'restart', SERVICE] \
                or argv[:3] == ['sc', 'query', SERVICE], 'unexpected command: %r' % (argv,)


def test_back_and_forth_restores_the_exact_string():
    for style in ('live', 'install'):
        with Env(style=style) as e:
            original = e.params
            assert e.run('apply', '--to', 'B')[0] == 0
            assert e.fake.values['AppParameters'] != original
            assert e.run('apply', '--to', 'A')[0] == 0
            assert e.fake.values['AppParameters'] == original, 'a round trip must be byte-exact (%s)' % style


def test_apply_when_already_there_does_nothing_at_all():
    with Env() as e:
        code, text = e.run('apply', '--to', 'A')
        assert code == 0 and e.fake.calls == [] and not e.backups.exists()
        assert 'No change, no restart' in text


def test_apply_refuses_when_the_target_directory_does_not_exist():
    with Env() as e:
        shutil.rmtree(str(e.b.parent.parent))
        code, text = e.run('apply', '--to', 'B')
        assert code == 1 and 'does not exist' in text and e.fake.calls == []


def test_apply_refuses_when_the_old_string_cannot_be_saved():
    with Env() as e:
        e.backups.write_text('i am a file, not a directory', encoding='utf-8')
        code, text = e.run('apply', '--to', 'B')
        assert code == 1 and 'cannot save' in text
        assert e.fake.calls == [], 'nothing may be changed without a backup of the old value'


def test_apply_stops_when_nssm_set_fails():
    with Env(set_rc=1) as e:
        code, text = e.run('apply', '--to', 'B')
        assert code == 1 and 'nssm set" failed' in text
        assert [c[1] for c in e.fake.calls] == ['set'], 'must not restart after a failed set'


def test_apply_stops_when_the_value_read_back_differs():
    """`nssm set` said yes and the service still holds the old string: never restart on that."""
    with Env(set_effective=False) as e:
        old = e.params
        code, text = e.run('apply', '--to', 'B')
        assert code == 1 and 'NOT restarted' in text
        assert [c[1] for c in e.fake.calls] == ['set']
        assert e.fake.values['AppParameters'] == old
        assert 'nssm set MT5Collector AppParameters "%s"' % old in text


def test_apply_reports_a_failed_restart_loudly_with_the_way_back():
    with Env(restart_rc=1) as e:
        old = e.params
        code, text = e.run('apply', '--to', 'B')
        assert code == 1 and 'MAY BE STOPPED' in text and 'nssm start MT5Collector' in text
        assert 'nssm set MT5Collector AppParameters "%s"' % old in text


def test_apply_says_when_it_cannot_confirm_the_service_is_running():
    with Env(running=False) as e:
        code, text = e.run('apply', '--to', 'B')
        assert code == 0 and 'could not confirm it is RUNNING' in text


def test_refusal_is_reported_on_stdout_with_exit_code_1():
    """Two --export-dir arguments: which one is meant? The tool does not guess and runs nothing."""
    with Env() as e:
        e.fake.values['AppParameters'] = r'x.py --export-dir C:\a --export-dir C:\b'
        code, text = e.run('apply', '--to', 'B')
        assert code == 1 and 'REFUSED / FAILED' in text and '2 times' in text and e.fake.calls == []


# ----------------------------------------------------------------------------
# The real service: the collector script and no --export-dir at all (VPS, 2026-11-14)
# ----------------------------------------------------------------------------
def test_vps_status_reads_the_script_default_when_the_service_has_no_export_dir():
    with Env(style='vps') as e:
        code, text = e.run('status')
        assert code == 0 and 'Active terminal: Terminal A' in text and 'built-in default' in text
        assert e.script in text, 'the script that was read must be named'
        kv = dict(line.split('=', 1) for line in e.run('status', '--batch')[1].splitlines())
        assert kv['ACTIVE'] == 'A' and kv['LABEL'] == 'MT5' and kv['EXPORT_DIR_SOURCE'] == 'default'
        assert sw.normalise_dir(kv['EXPORT_DIR']) == sw.normalise_dir(str(e.a))
        assert all(v for v in kv.values()), 'an empty value would break FOR /F in the batch file'
        assert e.script_reads and set(e.script_reads) == {e.script}, e.script_reads


def test_vps_status_says_unknown_when_the_script_default_cannot_be_read():
    with Env(style='vps', script_default=None) as e:
        code, text = e.run('status')
        assert code == 0 and 'UNKNOWN' in text and 'could not be read' in text
        kv = dict(line.split('=', 1) for line in e.run('status', '--batch')[1].splitlines())
        assert kv['ACTIVE'] == 'UNKNOWN' and kv['EXPORT_DIR'] == '-' and kv['EXPORT_DIR_SOURCE'] == '-'


def test_vps_status_reports_b_after_the_argument_was_added():
    with Env(style='vps') as e:
        e.fake.values['AppParameters'] = e.params + ' --export-dir ' + str(e.b)
        kv = dict(line.split('=', 1) for line in e.run('status', '--batch')[1].splitlines())
        assert kv['ACTIVE'] == 'B' and kv['LABEL'] == 'MT5-B' and kv['EXPORT_DIR_SOURCE'] == 'explicit'


def test_vps_plan_to_b_adds_one_argument_and_changes_nothing():
    with Env(style='vps') as e:
        code, text = e.run('plan', '--to', 'B')
        assert code == 0 and e.fake.calls == [] and not e.backups.exists(), 'plan must change nothing'
        assert e.params + ' --export-dir ' + str(e.b) in text
        assert 'ADDED' in text and 'plan only' in text and 'terminal_id "MT5-B"' in text
        assert "built-in default" in text


def test_vps_plan_to_a_says_nothing_to_do():
    with Env(style='vps') as e:
        code, text = e.run('plan', '--to', 'A')
        assert code == 0 and 'Nothing to do' in text and 'built-in default' in text and e.fake.calls == []
        code, text = e.run('apply', '--to', 'A')
        assert code == 0 and 'No change, no restart' in text and e.fake.calls == [] and not e.backups.exists()


def test_vps_apply_to_b_adds_the_argument_and_back_gives_the_original_byte_for_byte():
    with Env(style='vps') as e:
        original = e.params
        code, text = e.run('apply', '--to', 'B')
        assert code == 0, text
        on_b = original + ' --export-dir ' + str(e.b)
        assert e.fake.calls[0] == ['nssm', 'set', SERVICE, 'AppParameters', on_b]
        assert e.fake.calls[1] == ['nssm', 'restart', SERVICE]
        assert e.fake.values['AppParameters'] == on_b
        saved = json.loads(next(e.backups.glob('*.json')).read_text(encoding='utf-8'))
        assert saved['app_parameters'] == original and saved['export_dir'] is None
        assert saved['export_dir_source'] == 'default' and saved['change'] == 'add'
        assert 'nssm set MT5Collector AppParameters "%s"' % original in text, 'the manual rollback is the original'
        # back to A: the service originally had no --export-dir and the default is A, so remove it again
        e.now = datetime(2026, 11, 14, 5, 45, 0)
        code, text = e.run('apply', '--to', 'A')
        assert code == 0, text
        assert e.fake.values['AppParameters'] == original, 'back to A must give the original string byte for byte'
        assert 'REMOVED' in text and len(list(e.backups.glob('*.json'))) == 2


def test_vps_back_to_a_without_a_backup_says_a_explicitly_instead_of_guessing():
    with Env(style='vps') as e:
        original = e.params
        assert e.run('apply', '--to', 'B')[0] == 0
        shutil.rmtree(str(e.backups))
        e.now = datetime(2026, 11, 14, 5, 45, 0)
        assert e.run('apply', '--to', 'A')[0] == 0
        assert e.fake.values['AppParameters'] == original + ' --export-dir ' + str(e.a)


def test_vps_to_a_when_the_script_default_is_not_a_adds_an_explicit_a():
    with Env(style='vps', script_default='D:/somewhere/MQL5/Files') as e:
        assert e.run('apply', '--to', 'A')[0] == 0
        assert e.fake.values['AppParameters'] == e.params + ' --export-dir ' + str(e.a)


def test_vps_to_b_works_even_when_the_script_default_cannot_be_read():
    with Env(style='vps', script_default=None) as e:
        assert e.run('apply', '--to', 'B')[0] == 0
        assert e.fake.values['AppParameters'] == e.params + ' --export-dir ' + str(e.b)


def test_vps_apply_still_stops_when_the_value_read_back_differs():
    with Env(style='vps', set_effective=False) as e:
        original = e.params
        code, text = e.run('apply', '--to', 'B')
        assert code == 1 and 'NOT restarted' in text and [c[1] for c in e.fake.calls] == ['set']
        assert e.fake.values['AppParameters'] == original

# ----------------------------------------------------------------------------
# The two edges
# ----------------------------------------------------------------------------
def test_registry_reader_reads_the_values_of_a_service_key():
    import winreg
    base = r'Software\DavinTradeTests\Services\%s\Parameters'
    name = 'Fake%s' % uuid.uuid4().hex[:8]
    key_path = base % name
    key = winreg.CreateKey(winreg.HKEY_CURRENT_USER, key_path)
    try:
        winreg.SetValueEx(key, 'Application', 0, winreg.REG_SZ, r'C:\Python311\python.exe')
        winreg.SetValueEx(key, 'AppParameters', 0, winreg.REG_SZ, r'x.py --export-dir C:\MT5\MQL5\Files')
        winreg.SetValueEx(key, 'AppStderr', 0, winreg.REG_EXPAND_SZ, r'%TEMP%\logs\collector.err.log')
        winreg.CloseKey(key)
        got = sw.read_service_values(name, root=winreg.HKEY_CURRENT_USER, key_format=base)
        assert got == {'Application': r'C:\Python311\python.exe',
                       'AppParameters': r'x.py --export-dir C:\MT5\MQL5\Files',
                       'AppStderr': os.path.expandvars(r'%TEMP%\logs\collector.err.log')}, got
        assert '%' not in got['AppStderr'], 'a REG_EXPAND_SZ value must come back expanded'
        try:
            sw.read_service_values('NoSuch' + name, root=winreg.HKEY_CURRENT_USER, key_format=base)
        except sw.SwitchError as exc:
            assert 'Administrator' in str(exc)
        else:
            raise AssertionError('a missing service key must be a SwitchError')
    finally:
        for path in (key_path, r'Software\DavinTradeTests\Services\%s' % name):
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, path)
            except OSError:
                pass
        for path in (r'Software\DavinTradeTests\Services', r'Software\DavinTradeTests'):
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, path)
            except OSError:
                pass


def test_run_command_strips_nul_bytes_and_survives_a_missing_executable():
    code, text = sw.run_command([sys.executable, '-c',
                                 "import sys; sys.stdout.buffer.write('MT5Collector: OK'.encode('utf-16-le'))"])
    assert code == 0 and text == 'MT5Collector: OK', repr(text)
    code, text = sw.run_command(['definitely-not-nssm-xyz', 'get'])
    assert code == 127 and 'not found' in text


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
