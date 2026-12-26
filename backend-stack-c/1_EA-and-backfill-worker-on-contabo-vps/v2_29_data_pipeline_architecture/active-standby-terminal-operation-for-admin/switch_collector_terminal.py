#!/usr/bin/env python3
"""Point MT5Collector at another terminal's export directory -- and change nothing else.

THE ONE JOB
-----------
A promote is a change to one argument of one service:

    nssm set MT5Collector AppParameters "<script> --export-dir <DIR> ..."
    nssm restart MT5Collector

`nssm set ... AppParameters` REPLACES the whole string, so every argument has to
be repeated. promote_terminal.bat used to rebuild the string from constants that
were typed into the script (script path, database, timeframes) and assumed that
terminal A lives in C:\\MT5-A, which it does not: a switch back to A would have
pointed the service at a folder that is not there.

This tool never rebuilds anything. It reads the service's CURRENT AppParameters
from the NSSM registry key, changes the one argument that matters, saves the old
string to a file, writes the new one with `nssm set`, checks that the service
really holds it, and only then restarts.

What "change the one argument" means depends on what the live string looks like.
Checked on the VPS on 2026-11-14: MT5Collector runs C:\\Python311\\python.exe with
the parameters

    C:\\Scripts\\collector\\export_collector_validator_v2.py

and NOTHING else. The collector then uses the defaults written into the script
(DEFAULT_EXPORT_DIR, DEFAULT_DB_PATH), and the default export directory is
terminal A. So:

    to B, the service has no --export-dir      ADD ` --export-dir <B>` at the end
    to B, the service has --export-dir <A>     REPLACE the value
    to A, the last switch had ADDED it         REMOVE it again: the string is the
                                               original, byte for byte
    to A, every other case with --export-dir   REPLACE the value
    to A, no --export-dir and the script's     ADD ` --export-dir <A>` (never rely
          default is not A or not readable     on a default that cannot be seen)

`status` reads DEFAULT_EXPORT_DIR from the script itself, to say which terminal a
service without --export-dir reads. If it cannot read it, it says UNKNOWN and never
guesses.

    python switch_collector_terminal.py status [--batch]
    python switch_collector_terminal.py plan  --to B        (shows; changes nothing)
    python switch_collector_terminal.py apply --to B        (backs up, sets, verifies, restarts)

Terminals are named by directory: --terminal-a (default C:\\MT5\\MQL5\\Files, the
live terminal; that path is a junction to A's real data folder under AppData) and
--terminal-b (default C:\\MT5-B\\MQL5\\Files, a portable terminal). Run as
Administrator, on the VPS.

It refuses, and changes nothing, when: the service has more than one `--export-dir`;
the target directory does not exist; the old AppParameters cannot be saved. If
`nssm set` worked but the value read back is not the intended one, or the restart
fails, it says so and prints the exact commands that restore the old state.

Stdlib only, Python 3.8+, ASCII output. Reads HKLM\\SYSTEM\\CurrentControlSet\\
Services\\<service>\\Parameters (not `nssm get`, whose output is UTF-16 when
redirected and breaks naive parsing).
"""
import argparse
import json
import ntpath
import os
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Callable, Dict, List, Optional, Sequence, Tuple

DEFAULT_SERVICE = 'MT5Collector'
DEFAULT_TERMINAL_A = r'C:\MT5\MQL5\Files'
DEFAULT_TERMINAL_B = r'C:\MT5-B\MQL5\Files'
DEFAULT_BACKUP_DIR = r'C:\Scripts\logs\promote_backups'
SERVICE_KEY = r'SYSTEM\CurrentControlSet\Services\%s\Parameters'
NSSM_VALUES = ('Application', 'AppParameters', 'AppDirectory', 'AppStdout', 'AppStderr')

# `--export-dir X` or `--export-dir=X`, X quoted or not (argparse accepts both).
# Case-sensitive on purpose: the collector's argparse is, and a lookalike it would
# reject must not be mistaken for the real argument.
EXPORT_DIR_RE = re.compile(r'(--export-dir(?:\s+|=))("[^"]*"|\S+)')
# The same argument with the whitespace in front of it: what `remove_export_dir` cuts out,
# so that adding it and removing it again gives back the original string byte for byte.
EXPORT_DIR_ARG_RE = re.compile(r'\s*--export-dir(?:\s+|=)(?:"[^"]*"|\S+)')
# The first thing in AppParameters that ends in .py is the collector script.
SCRIPT_RE = re.compile(r'"[^"]+\.py"|\S+\.py(?=\s|$)', re.IGNORECASE)
# DEFAULT_EXPORT_DIR = 'C:/MT5/MQL5/Files' at the start of a line of the collector's source.
DEFAULT_EXPORT_DIR_RE = re.compile(r'^[ \t]*DEFAULT_EXPORT_DIR[ \t]*=[ \t]*[rR]?(["\'])(.*?)\1', re.MULTILINE)

Runner = Callable[[List[str]], Tuple[int, str]]
Reader = Callable[[str], Dict[str, str]]
ScriptReader = Callable[[str], Optional[str]]


class SwitchError(Exception):
    """A refusal: nothing was changed (or the message says exactly what was)."""


# ----------------------------------------------------------------------------
# Pure helpers (all unit-tested)
# ----------------------------------------------------------------------------
def terminal_label(export_dir) -> str:
    """The terminal an export directory belongs to: the folder that holds MQL5
    (C:/MT5-B/MQL5/Files -> 'MT5-B'). A literal copy of terminal_label() in
    export_collector_validator_v2.py / backfill_worker_api_gateway_v5.py (a test
    pins them): this is the `terminal_id` the gateway will see after the switch."""
    if not export_dir:
        return 'unknown'
    normalised = str(export_dir).replace('\\', '/').rstrip('/')
    parts = [p for p in normalised.split('/') if p]
    for i, part in enumerate(parts):
        if part.upper() == 'MQL5' and i > 0:
            return parts[i - 1]
    return normalised


def normalise_dir(path: str) -> str:
    """Windows path comparison: case, slash direction, quotes and a trailing slash
    do not make two directories different."""
    return ntpath.normcase(ntpath.normpath(path.strip().strip('"'))).rstrip('\\')


def find_export_dirs(params: str) -> List[str]:
    return [m.group(2).strip('"') for m in EXPORT_DIR_RE.finditer(params)]


def extract_export_dir(params: str) -> Optional[str]:
    """The value of --export-dir, or None when it is absent or ambiguous."""
    found = find_export_dirs(params)
    return found[0] if len(found) == 1 else None


def replace_export_dir(params: str, new_dir: str) -> str:
    """`params` with the value of --export-dir replaced by `new_dir`; every other
    character is kept. The quoting of the old value is kept (and added when the new
    path contains a space)."""
    found = list(EXPORT_DIR_RE.finditer(params))
    if not found:
        raise SwitchError('the service\'s AppParameters has no --export-dir, so the collector '
                          'is using its built-in default; refusing to guess how to change that')
    if len(found) > 1:
        raise SwitchError('the service\'s AppParameters has --export-dir %d times; refusing to '
                          'guess which one is meant' % len(found))
    m = found[0]
    quoted = m.group(2).startswith('"') or (' ' in new_dir)
    value = '"%s"' % new_dir if quoted else new_dir
    return params[:m.start(2)] + value + params[m.end(2):]


def add_export_dir(params: str, new_dir: str) -> str:
    """`params` with ` --export-dir <new_dir>` added at the end and nothing else changed:
    for a service that has none, so that its collector uses the built-in default."""
    if find_export_dirs(params):
        raise SwitchError('the service already has an --export-dir; it has to be replaced, not added')
    value = '"%s"' % new_dir if ' ' in new_dir else new_dir
    return params + ('' if params.endswith((' ', '\t')) else ' ') + '--export-dir ' + value


def remove_export_dir(params: str) -> str:
    """`params` without its one --export-dir argument and the whitespace in front of it:
    the exact inverse of add_export_dir()."""
    found = list(EXPORT_DIR_ARG_RE.finditer(params))
    if len(found) != 1:
        raise SwitchError('cannot remove --export-dir: the service has it %d times' % len(found))
    return params[:found[0].start()] + params[found[0].end():]


def script_path_from_params(params: str) -> Optional[str]:
    """The collector script named in AppParameters: its first token that ends in .py."""
    m = SCRIPT_RE.search(params or '')
    return m.group(0).strip('"') if m else None


def resolve_script(params: str, values: Dict[str, str]) -> Optional[str]:
    """The script path as the service sees it: a relative one is relative to AppDirectory."""
    script = script_path_from_params(params)
    if not script or ntpath.isabs(script):
        return script
    base = values.get('AppDirectory')
    return ntpath.join(base, script) if base else script


def parse_default_export_dir(source: str) -> Optional[str]:
    """The value of the DEFAULT_EXPORT_DIR constant in the collector's source, or None.
    The LAST assignment wins, as it does when Python runs the file."""
    found = list(DEFAULT_EXPORT_DIR_RE.finditer(source or ''))
    return found[-1].group(2) if found else None


def effective_export_dir(params: str, script_default: Optional[str]) -> Tuple[Optional[str], str]:
    """(directory, source). source is 'explicit' (one --export-dir in AppParameters),
    'default' (none: the collector uses the default written in its script), 'ambiguous'
    (more than one) or 'unknown' (none, and the script's default could not be read)."""
    found = find_export_dirs(params)
    if len(found) > 1:
        return None, 'ambiguous'
    if found:
        return found[0], 'explicit'
    if script_default:
        return ntpath.normpath(script_default), 'default'
    return None, 'unknown'


def plan_change(params: str, to: str, target: str, dir_a: str, script_default: Optional[str],
                backup_had_arg: Optional[bool]) -> Tuple[str, str]:
    """(new AppParameters, how). how is 'nothing', 'replace', 'add' or 'remove'.

    backup_had_arg: did the string saved by the last `apply` contain --export-dir? None
    when there is no readable backup. It only decides, on the way back to A, between
    removing the argument (the service was originally without it) and replacing its value."""
    found = find_export_dirs(params)
    if len(found) > 1:
        raise SwitchError('the service\'s AppParameters has --export-dir %d times; refusing to '
                          'guess which one is meant' % len(found))
    current, _source = effective_export_dir(params, script_default)
    if current is not None and normalise_dir(current) == normalise_dir(target):
        return params, 'nothing'
    if found:
        if (to == 'A' and backup_had_arg is False and script_default
                and normalise_dir(script_default) == normalise_dir(dir_a)):
            return remove_export_dir(params), 'remove'
        return replace_export_dir(params, target), 'replace'
    return add_export_dir(params, target), 'add'


def classify(export_dir: Optional[str], dir_a: str, dir_b: str) -> str:
    """'A', 'B', 'OTHER' (a directory that is neither) or 'UNKNOWN' (no directory known)."""
    if not export_dir:
        return 'UNKNOWN'
    here = normalise_dir(export_dir)
    if here == normalise_dir(dir_a):
        return 'A'
    if here == normalise_dir(dir_b):
        return 'B'
    return 'OTHER'


# ----------------------------------------------------------------------------
# The two edges: the registry and the command line
# ----------------------------------------------------------------------------
def read_service_values(service: str, root=None, key_format: str = SERVICE_KEY) -> Dict[str, str]:
    """The NSSM parameters of a service, from the registry."""
    import winreg                                  # Windows only, imported where it is used
    if root is None:
        root = winreg.HKEY_LOCAL_MACHINE
    try:
        key = winreg.OpenKey(root, key_format % service)
    except OSError as exc:
        raise SwitchError('cannot open the NSSM parameters of service "%s" (%s): is the name '
                          'right, is NSSM what installed it, and is this an Administrator '
                          'console?' % (service, exc))
    values: Dict[str, str] = {}
    try:
        for name in NSSM_VALUES:
            try:
                value, kind = winreg.QueryValueEx(key, name)
            except OSError:
                continue
            value = str(value)
            if kind == winreg.REG_EXPAND_SZ:       # e.g. %SystemRoot%\logs\x.log
                value = os.path.expandvars(value)
            values[name] = value
    finally:
        winreg.CloseKey(key)
    return values


def run_command(argv: List[str]) -> Tuple[int, str]:
    """(exit code, combined output without NUL bytes). NSSM prints UTF-16 when its
    output is redirected; the NULs are stripped so the text stays readable."""
    try:
        proc = subprocess.run(argv, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=180)
    except FileNotFoundError:
        return 127, '%s was not found on PATH' % argv[0]
    except subprocess.TimeoutExpired:
        return 124, '%s did not finish within 180 s' % ' '.join(argv[:3])
    text = proc.stdout.decode('utf-8', 'replace').replace('\x00', '').strip()
    return proc.returncode, text


def read_script_default(script_path: str) -> Optional[str]:
    """DEFAULT_EXPORT_DIR from the collector's source file, or None when the file cannot be
    read or has no such constant."""
    try:
        with open(script_path, 'r', encoding='utf-8', errors='replace') as handle:
            return parse_default_export_dir(handle.read())
    except OSError:
        return None


def latest_backup_had_export_dir(backup_dir: str, service: str) -> Optional[bool]:
    """Did the AppParameters saved by the most recent `apply` contain --export-dir?
    None when there is no readable backup."""
    try:
        files = sorted(Path(backup_dir).glob('%s_AppParameters_*.json' % service))
    except OSError:
        return None
    if not files:
        return None
    try:
        saved = json.loads(files[-1].read_text(encoding='utf-8'))
        return bool(find_export_dirs(saved['app_parameters']))
    except (OSError, ValueError, KeyError, TypeError):
        return None

# ----------------------------------------------------------------------------
# Operations
# ----------------------------------------------------------------------------
def _target_dir(args) -> str:
    return args.terminal_a if args.to == 'A' else args.terminal_b


def _describe(label: str, directory: str) -> str:
    return 'Terminal %s  (%s, gateway terminal_id "%s")' % (label, directory, terminal_label(directory))


def _market_note() -> Optional[str]:
    try:                                           # optional: deployed beside this file
        from verify_terminal_exports import is_market_open_xauusd
    except ImportError:
        return None
    if is_market_open_xauusd():
        return ('XAUUSD is OPEN: the next cycle is collected from the new directory, and the '
                'gateway then records a PROMOTE event and marks the cycles RETUNING.')
    return ('XAUUSD is CLOSED: no cycle runs until it reopens, so nothing is collected from the '
            'new directory yet. Switch back before the open and the gateway sees no change at all.')


def cmd_status(args, reader: Reader, runner: Runner, out, script_reader: ScriptReader) -> int:
    values = reader(args.service)
    params = values.get('AppParameters', '')
    script = resolve_script(params, values)
    script_default = script_reader(script) if script else None
    current, source = effective_export_dir(params, script_default)
    which = classify(current, args.terminal_a, args.terminal_b)
    if args.batch:
        # KEY=VALUE, never an empty value (a batch FOR /F cannot read one reliably).
        def v(x):
            return x if x else '-'
        for key, value in (('SERVICE', args.service), ('ACTIVE', which),
                           ('EXPORT_DIR', current), ('LABEL', terminal_label(current) if current else None),
                           ('EXPORT_DIR_SOURCE', source if source in ('explicit', 'default') else None),
                           ('APPLICATION', values.get('Application')),
                           ('APPDIRECTORY', values.get('AppDirectory')),
                           ('STDOUT_LOG', values.get('AppStdout')),
                           ('STDERR_LOG', values.get('AppStderr'))):
            print('%s=%s' % (key, v(value)), file=out)
        return 0
    print('Service        : %s' % args.service, file=out)
    print('Application    : %s' % values.get('Application', '(not set)'), file=out)
    print('AppParameters  : %s' % (params or '(not set)'), file=out)
    if source == 'default':
        print('Export dir     : %s  (no --export-dir in AppParameters: the built-in default of %s)'
              % (current, script), file=out)
    elif source == 'explicit':
        print('Export dir     : %s  (--export-dir in AppParameters)' % current, file=out)
    if which in ('A', 'B'):
        print('Active terminal: %s' % _describe(which, current), file=out)
    elif which == 'OTHER':
        print('Active terminal: neither A (%s) nor B (%s): %s' % (
            args.terminal_a, args.terminal_b, current), file=out)
    elif source == 'ambiguous':
        print('Active terminal: UNKNOWN -- more than one --export-dir in AppParameters', file=out)
    else:
        print('Active terminal: UNKNOWN -- no --export-dir in AppParameters, and the default in the '
              'script could not be read (%s)' % (script or 'no .py file named in AppParameters'), file=out)
    return 0


def _plan(args, reader: Reader, script_reader: ScriptReader, out):
    values = reader(args.service)
    params = values.get('AppParameters')
    if not params:
        raise SwitchError('service "%s" has no AppParameters in the registry' % args.service)
    target = _target_dir(args)
    script = resolve_script(params, values)
    script_default = script_reader(script) if script else None
    new_params, how = plan_change(params, args.to, target, args.terminal_a, script_default,
                                  latest_backup_had_export_dir(args.backup_dir, args.service))
    current, source = effective_export_dir(params, script_default)
    which = classify(current, args.terminal_a, args.terminal_b)
    if which in ('A', 'B'):
        now_text = _describe(which, current) + ('' if source == 'explicit' else "  [the script's built-in default]")
    elif current:
        now_text = 'NOT terminal A or B: %s' % current
    else:
        now_text = 'not known: no --export-dir, and the default in the script could not be read'
    print('Service        : %s' % args.service, file=out)
    print('Application    : %s' % values.get('Application', '(not set)'), file=out)
    print('Currently      : %s' % now_text, file=out)
    print('Switch to      : %s' % _describe(args.to, target), file=out)
    print('', file=out)
    print('AppParameters now   : %s' % params, file=out)
    print('AppParameters after : %s' % new_params, file=out)
    if how == 'add':
        print('Only one thing changes: --export-dir %s is ADDED at the end. The service has none today, '
              'so the collector reads the built-in default of its script (%s).'
              % (target, script_default or 'not readable'), file=out)
    elif how == 'remove':
        print('Only one thing changes: the --export-dir argument is REMOVED again, which gives back the '
              'string the service had before the last switch. The collector then reads the built-in '
              'default of its script (%s), which is terminal A.' % script_default, file=out)
    elif how == 'replace':
        print('Only the --export-dir value differs; every other argument is kept exactly as the '
              'service has it.', file=out)
    return values, params, new_params, target, how, source


def cmd_plan(args, reader: Reader, runner: Runner, out, script_reader: ScriptReader) -> int:
    values, params, new_params, target, how, source = _plan(args, reader, script_reader, out)
    if how == 'nothing':
        print('\nNothing to do: the service already reads this directory%s.'
              % (" (the script's built-in default)" if source == 'default' else ''), file=out)
        return 0
    note = _market_note()
    if note:
        print('\n' + note, file=out)
    print('\nThis was a plan only. Nothing was changed.', file=out)
    return 0


def cmd_apply(args, reader: Reader, runner: Runner, out, now: Optional[datetime] = None,
              sleep: Callable[[float], None] = time.sleep,
              script_reader: Optional[ScriptReader] = None) -> int:
    script_reader = script_reader or read_script_default
    values, params, new_params, target, how, source = _plan(args, reader, script_reader, out)
    if how == 'nothing':
        print('\nNothing to do: the service already reads this directory. No change, no restart.', file=out)
        return 0
    if not Path(target).is_dir():
        raise SwitchError('the target directory does not exist: %s (nothing was changed)' % target)

    # 1. Save the old state BEFORE touching anything; refuse if that is impossible.
    stamp = (now or datetime.now()).strftime('%Y%m%d_%H%M%S')
    backup = Path(args.backup_dir) / ('%s_AppParameters_%s.json' % (args.service, stamp))
    try:
        backup.parent.mkdir(parents=True, exist_ok=True)
        backup.write_text(json.dumps({
            'service': args.service, 'saved_at': stamp,
            'application': values.get('Application'), 'app_parameters': params,
            'export_dir': extract_export_dir(params), 'export_dir_source': source,
            'change': how}, indent=2), encoding='utf-8')
    except OSError as exc:
        raise SwitchError('cannot save the current AppParameters to %s (%s); nothing was changed'
                          % (backup, exc))
    print('\nSaved the current AppParameters to %s' % backup, file=out)

    restore = ('nssm set %s AppParameters "%s"\nnssm restart %s' % (args.service, params, args.service))

    # 2. Write the new value, then prove the service holds it.
    code, text = runner([args.nssm, 'set', args.service, 'AppParameters', new_params])
    if code != 0:
        raise SwitchError('"nssm set" failed (exit %d): %s\nNothing was restarted. Check the current '
                          'value with: nssm get %s AppParameters' % (code, text, args.service))
    held = reader(args.service).get('AppParameters')
    if held != new_params:
        raise SwitchError('"nssm set" reported success but the service holds:\n  %s\ninstead of:\n  %s\n'
                          'NOT restarted. To restore the old value:\n%s' % (held, new_params, restore))
    print('AppParameters set and read back: OK', file=out)

    # 3. Restart. From here on a failure means ingestion may be down.
    code, text = runner([args.nssm, 'restart', args.service])
    if code != 0:
        raise SwitchError('"nssm restart" failed (exit %d): %s\nTHE COLLECTOR MAY BE STOPPED, so no new '
                          'cycles are being collected. Start it with: nssm start %s\nTo go back to the '
                          'previous terminal instead:\n%s' % (code, text, args.service, restore))
    running = None
    for _ in range(10):
        c, status = runner(['sc', 'query', args.service])
        running = ('RUNNING' in status.upper()) if c == 0 else None
        if running:
            break
        sleep(1.0)
    print('Service restarted: %s' % ('RUNNING' if running else
                                     'could not confirm it is RUNNING -- check: nssm status %s' % args.service),
          file=out)

    print('\nDONE. MT5Collector now reads %s.' % target, file=out)
    note = _market_note()
    if note:
        print(note, file=out)
    print('\nVerify, within a minute: the collector\'s startup line must show exports=%s' % target, file=out)
    print('  (it is in the service\'s stderr log: Python logging writes to stderr).', file=out)
    print('To go back, exactly as it was:  python switch_collector_terminal.py apply --to %s'
          % ('A' if args.to == 'B' else 'B'), file=out)
    print('or by hand:\n%s' % restore, file=out)
    return 0

# ----------------------------------------------------------------------------
def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        description='Point MT5Collector at terminal A or B by changing only --export-dir.')
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument('--service', default=DEFAULT_SERVICE)
    common.add_argument('--terminal-a', default=DEFAULT_TERMINAL_A,
                        help='export directory of terminal A (default %(default)s)')
    common.add_argument('--terminal-b', default=DEFAULT_TERMINAL_B,
                        help='export directory of terminal B (default %(default)s)')
    common.add_argument('--nssm', default='nssm', help='the nssm executable (default: on PATH)')
    common.add_argument('--backup-dir', default=DEFAULT_BACKUP_DIR)
    sub = ap.add_subparsers(dest='command', required=True)
    st = sub.add_parser('status', parents=[common], help='show what the service reads now')
    st.add_argument('--batch', action='store_true', help='KEY=VALUE lines for a batch file')
    for name, text in (('plan', 'show the change; change nothing'),
                       ('apply', 'back up, set, verify and restart')):
        p = sub.add_parser(name, parents=[common], help=text)
        p.add_argument('--to', required=True, choices=['A', 'B'], type=str.upper)
    return ap


def main(argv: Optional[Sequence[str]] = None, reader: Optional[Reader] = None,
         runner: Optional[Runner] = None, out=None, now: Optional[datetime] = None,
         sleep: Callable[[float], None] = time.sleep,
         script_reader: Optional[ScriptReader] = None) -> int:
    out = out or sys.stdout
    args = build_parser().parse_args(argv)
    reader = reader or read_service_values
    runner = runner or run_command
    script_reader = script_reader or read_script_default
    try:
        if args.command == 'status':
            return cmd_status(args, reader, runner, out, script_reader)
        if args.command == 'plan':
            return cmd_plan(args, reader, runner, out, script_reader)
        return cmd_apply(args, reader, runner, out, now, sleep, script_reader)
    except SwitchError as exc:
        # `status --batch` feeds a batch FOR /F: its stdout must hold KEY=VALUE lines only.
        target = sys.stderr if getattr(args, 'batch', False) else out
        print('\nREFUSED / FAILED: %s' % exc, file=target)
        return 1


if __name__ == '__main__':
    sys.exit(main())
