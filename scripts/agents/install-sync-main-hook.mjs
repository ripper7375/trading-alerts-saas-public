#!/usr/bin/env node
/**
 * install-sync-main-hook: opt-in, per-computer SessionStart hook for sync-main --check.
 *
 *   node scripts/agents/install-sync-main-hook.mjs --show      read-only: what is set up
 *   node scripts/agents/install-sync-main-hook.mjs --install   add the SessionStart entry
 *   node scripts/agents/install-sync-main-hook.mjs --remove    take only that entry away again
 *   --home <dir>                                               another home folder (tests)
 *
 * Writes only <home>/.claude/settings.json, after a timestamped backup next to it. Every other
 * setting and hook entry is preserved. The hook is `sync-main.mjs --check`, which prints nothing
 * when clean, always exits 0 and does nothing outside this repository.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const MARK = 'scripts/agents/sync-main.mjs';
const toSlash = (p) => p.replace(/\\/g, '/');
export const hookCommand = (repo = REPO) =>
  `node "${toSlash(path.join(repo, 'scripts', 'agents', 'sync-main.mjs'))}" --check`;
const masked = (p) => p.replace(/([\\/]Users[\\/])[^\\/]+/i, '$1<USER>');

export const isOurs = (hook) =>
  typeof hook?.command === 'string' && toSlash(hook.command).includes(MARK);

export function withoutHook(settings) {
  const out = structuredClone(settings);
  const groups = out.hooks?.SessionStart;
  if (!Array.isArray(groups)) return out;
  out.hooks.SessionStart = groups
    .map((g) =>
      Array.isArray(g.hooks) && g.hooks.some(isOurs)
        ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h)) }
        : g
    )
    .filter((g) => !Array.isArray(g.hooks) || g.hooks.length);
  if (!out.hooks.SessionStart.length) delete out.hooks.SessionStart;
  if (!Object.keys(out.hooks).length) delete out.hooks;
  return out;
}

export function withHook(settings, repo = REPO) {
  const out = withoutHook(settings);
  out.hooks ??= {};
  (out.hooks.SessionStart ??= []).push({
    matcher: '',
    hooks: [{ type: 'command', command: hookCommand(repo), timeout: 10 }],
  });
  return out;
}

function load(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new Error(`${masked(file)} is not valid JSON; nothing was changed`);
  }
}

function backupName(file) {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T.Z]/g, '')
    .slice(0, 17);
  let name = `${file}.before-sync-main-${stamp}`;
  for (let i = 1; fs.existsSync(name); i += 1)
    name = `${file}.before-sync-main-${stamp}-${i}`;
  return name;
}

export function save(file, before, after) {
  if (JSON.stringify(before) === JSON.stringify(after)) return 'unchanged';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, backupName(file));
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(after, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
  return 'written';
}

export function main(argv, log = console.log) {
  const home = argv.includes('--home')
    ? argv[argv.indexOf('--home') + 1]
    : os.homedir();
  const file = path.join(home, '.claude', 'settings.json');
  const show = () => {
    const entries = (load(file).hooks?.SessionStart ?? [])
      .flatMap((g) => g.hooks ?? [])
      .filter(isOurs);
    log(
      `settings file: ${masked(file)} (${fs.existsSync(file) ? 'exists' : 'missing'})`
    );
    log(`SessionStart entries for sync-main: ${entries.length}`);
    for (const e of entries) log(`  ${e.command}`);
    log(`entry that --install would write: ${hookCommand()}`);
  };
  try {
    if (argv.includes('--install')) {
      const before = load(file);
      log(`Claude Code settings: ${save(file, before, withHook(before))}`);
      show();
    } else if (argv.includes('--remove')) {
      const before = load(file);
      log(`Claude Code settings: ${save(file, before, withoutHook(before))}`);
      show();
    } else if (argv.includes('--show')) show();
    else {
      log(
        'usage: node scripts/agents/install-sync-main-hook.mjs --show | --install | --remove [--home <dir>]'
      );
      return 1;
    }
    return 0;
  } catch (e) {
    console.error(`STOP: ${e.message}`);
    return 1;
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main(process.argv.slice(2));
}
