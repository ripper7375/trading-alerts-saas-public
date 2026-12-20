#!/usr/bin/env node
/**
 * sync-main: permanent, conservative post-merge sync for the main checkout.
 *
 *   node scripts/agents/sync-main.mjs                       read-only dry-run report (sync, GC, deps)
 *   node scripts/agents/sync-main.mjs --check [--json]      fast read-only SessionStart check; always exits 0
 *   node scripts/agents/sync-main.mjs --apply [--sync] [--gc] [--deps]   mutate (all three when no selector)
 *   node scripts/agents/sync-main.mjs --stamp-current [--only a,b] [--force]
 *   --repo <path>                                           another repository (unit tests)
 *
 * Never used: git stash, reset --hard, clean, branch -D, worktree remove --force, bare `pnpm install`,
 * bare `npm install`, `--lockfile-only`. Zero npm dependencies (node:* only).
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_REPO = path.resolve(SCRIPT_DIR, '..', '..');
const MAIN_REF = 'origin/main';
export const HEAD_GUARD_BLOCKED = Object.freeze([
  'BEHIND',
  'BRANCH',
  'DIVERGED',
  'UNCLEAR',
  'UNKNOWN',
]);
export const INSTALL_WARNING =
  'npm ci on Windows can take 15-25 min per service (NTFS/antivirus scanning); it is never run by --check.';

/**
 * The four independent dependency roots. `install` runs when the lockfile or a manifest changed,
 * `schema` runs when only a Prisma schema changed. The services set `ignore-scripts=true` in .npmrc,
 * so `npm ci` skips their postinstall: `prisma:generate` is always an explicit second command.
 */
export const PACKAGES = Object.freeze([
  {
    name: 'root',
    dir: '.',
    lockfile: 'pnpm-lock.yaml',
    manifests: [
      'package.json',
      'pnpm-workspace.yaml',
      'packages/types/package.json',
    ],
    schemas: [
      'prisma/market-data/schema.prisma',
      'prisma/non-market-data/schema.prisma',
    ],
    pnpm: true,
    // A user-level .npmrc with ignore-scripts=true (seen on computer 2) makes pnpm skip the root
    // `postinstall` (prisma:generate + packages/types build), so both steps are explicit commands that
    // mirror it. Stamping happens only when all three exit 0.
    install: [
      { cmd: 'pnpm', args: ['install', '--frozen-lockfile'] },
      { cmd: 'pnpm', args: ['run', 'prisma:generate'] },
      {
        cmd: 'pnpm',
        args: ['--filter', '@trading-alerts/types', 'run', 'build'],
      },
    ],
    schemaOnly: [{ cmd: 'pnpm', args: ['run', 'prisma:generate'] }],
  },
  ...['money-service', 'operation-service', 'railway-gateway'].map((svc) => ({
    name: svc,
    dir: svc,
    lockfile: `${svc}/package-lock.json`,
    manifests: [`${svc}/package.json`],
    schemas: [`${svc}/prisma/schema.prisma`],
    install: [
      { cmd: 'npm', args: ['--prefix', svc, 'ci'] },
      { cmd: 'npm', args: ['--prefix', svc, 'run', 'prisma:generate'] },
    ],
    schemaOnly: [
      { cmd: 'npm', args: ['--prefix', svc, 'run', 'prisma:generate'] },
    ],
  })),
]);

// ------------------------------------------------------------------ git plumbing

function cleanEnv() {
  const env = { ...process.env };
  for (const k of [
    'GIT_DIR',
    'GIT_INDEX_FILE',
    'GIT_WORK_TREE',
    'GIT_PREFIX',
    'GIT_COMMON_DIR',
  ])
    delete env[k];
  return env;
}

export function git(cwd, args, extra = {}) {
  const r = spawnSync('git', args, {
    cwd,
    env: cleanEnv(),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...extra,
  });
  return {
    status: r.status ?? 1,
    stdout: r.stdout ?? '',
    stderr: (r.stderr ?? '').trim(),
    error: r.error,
  };
}

const lines = (s) => s.split(/\r?\n/).filter(Boolean);

export function normalizePath(p) {
  let out;
  try {
    out = fs.realpathSync.native(p);
  } catch {
    out = path.resolve(p);
  }
  out = out.replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? out.toLowerCase() : out;
}

/** Absolute, normalised `git rev-parse` answers for a working directory, or null outside a repository. */
export function repoInfo(cwd) {
  const r = git(cwd, [
    'rev-parse',
    '--path-format=absolute',
    '--show-toplevel',
    '--git-dir',
    '--git-common-dir',
  ]);
  if (r.status !== 0) return null;
  const [toplevel, gitDir, commonDir] = lines(r.stdout);
  if (!toplevel || !gitDir || !commonDir) return null;
  return {
    toplevel,
    gitDir,
    commonDir,
    linked: normalizePath(gitDir) !== normalizePath(commonDir),
  };
}

export const statePath = (commonDir) =>
  path.join(commonDir, 'deps-sync', 'state.json');

function hasRef(repo, ref) {
  return (
    git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
      .status === 0
  );
}

function isAncestor(repo, commit, ref) {
  return git(repo, ['merge-base', '--is-ancestor', commit, ref]).status === 0;
}

// ------------------------------------------------------------------ worktrees and branches

export function parseWorktreeList(porcelain) {
  const out = [];
  let cur = null;
  for (const raw of porcelain.split(/\r?\n/)) {
    if (!raw) {
      cur = null;
      continue;
    }
    const sp = raw.indexOf(' ');
    const key = sp === -1 ? raw : raw.slice(0, sp);
    const val = sp === -1 ? '' : raw.slice(sp + 1);
    if (key === 'worktree') {
      cur = {
        path: val,
        head: '',
        branch: '',
        detached: false,
        locked: false,
        lockReason: '',
        prunable: false,
        bare: false,
      };
      out.push(cur);
    } else if (cur) {
      if (key === 'HEAD') cur.head = val;
      else if (key === 'branch') cur.branch = val.replace(/^refs\/heads\//, '');
      else if (key === 'detached') cur.detached = true;
      else if (key === 'locked') {
        cur.locked = true;
        cur.lockReason = val;
      } else if (key === 'prunable') cur.prunable = true;
      else if (key === 'bare') cur.bare = true;
    }
  }
  return out;
}

export function listWorktrees(repo) {
  const r = git(repo, ['worktree', 'list', '--porcelain']);
  return r.status === 0 ? parseWorktreeList(r.stdout) : [];
}

export function listBranches(repo) {
  const r = git(repo, [
    'for-each-ref',
    '--format=%(refname:short)%09%(upstream:short)%09%(upstream:track)%09%(objectname)',
    'refs/heads',
  ]);
  if (r.status !== 0) return [];
  return lines(r.stdout).map((l) => {
    const [name, upstream = '', track = '', sha = ''] = l.split('\t');
    return { name, upstream, gone: track.includes('gone'), sha };
  });
}

/** Untracked-but-live agent state: a worktree holding any of these is never auto-removed. */
export const LIVE_STATE_FILES = Object.freeze([
  '.claude/state/checkpoints/latest.md',
  '.claude/state/active-tasks.md',
]);

export function liveStateFiles(wtPath) {
  return LIVE_STATE_FILES.filter((rel) =>
    fs.existsSync(path.join(wtPath, rel))
  );
}

/** Directories directly inside <main>/.claude/worktrees/ that git does not know about. */
export function findOrphanDirs(mainPath, worktrees) {
  const dir = path.join(mainPath, '.claude', 'worktrees');
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const known = new Set(worktrees.map((w) => normalizePath(w.path)));
  return entries
    .filter(
      (e) =>
        e.isDirectory() && !known.has(normalizePath(path.join(dir, e.name)))
    )
    .map((e) => path.join(dir, e.name).replace(/\\/g, '/'));
}

/**
 * Plan the garbage collection (pure reads). `exclude` is the toplevel of the checkout being run from,
 * which is never offered for removal.
 */
export function planGc(repo, { exclude } = {}) {
  const info = repoInfo(repo);
  const worktrees = listWorktrees(repo);
  const mainWt = worktrees[0];
  const haveMain = hasRef(repo, MAIN_REF);
  const skip = normalizePath(exclude ?? info?.toplevel ?? repo);
  const plan = {
    haveMainRef: haveMain,
    worktrees: [],
    branches: [],
    orphanDirs: [],
    pruneable: [],
  };

  const removable = new Set();
  for (const wt of worktrees.slice(1)) {
    const entry = {
      path: wt.path,
      branch: wt.branch,
      head: wt.head,
      verdict: 'NEEDS_REVIEW',
      reason: '',
      liveReview: false,
    };
    plan.worktrees.push(entry);
    const onDisk = fs.existsSync(wt.path);
    if (normalizePath(wt.path) === skip) {
      entry.verdict = 'KEEP';
      entry.reason = 'current checkout';
    } else if (wt.locked) {
      entry.reason = `locked${wt.lockReason ? ` (${wt.lockReason})` : ''}`;
    } else if (!onDisk || wt.prunable) {
      entry.reason = 'missing on disk';
      if (!wt.locked) plan.pruneable.push(wt.path);
    } else if (!haveMain) {
      entry.reason = `${MAIN_REF} not available`;
    } else {
      const st = git(wt.path, [
        'status',
        '--porcelain',
        '--untracked-files=normal',
      ]);
      if (st.status !== 0) entry.reason = 'status failed';
      else if (st.stdout.trim())
        entry.reason = 'dirty (modified or untracked files)';
      else if (!wt.head || !isAncestor(repo, wt.head, MAIN_REF))
        entry.reason = `HEAD is not an ancestor of ${MAIN_REF}`;
      else {
        const live = liveStateFiles(wt.path);
        if (live.length) {
          entry.liveReview = true;
          entry.reason = `clean and merged, but holds live agent state (${live.join(', ')}); never auto-removed`;
        } else {
          entry.verdict = 'REMOVE';
          entry.reason = `clean, unlocked, merged into ${MAIN_REF}`;
          removable.add(normalizePath(wt.path));
        }
      }
    }
  }

  // Branches still checked out after the planned removals (main checkout included).
  const checkedOut = new Set(
    worktrees
      .filter((w) => w.branch && !removable.has(normalizePath(w.path)))
      .map((w) => w.branch)
  );
  for (const b of listBranches(repo)) {
    const entry = {
      name: b.name,
      upstream: b.upstream,
      verdict: 'KEEP',
      reason: '',
    };
    plan.branches.push(entry);
    if (b.name === 'main') entry.reason = 'main';
    else if (b.name.startsWith('backup/'))
      entry.reason = 'backup/* is never deleted automatically';
    else if (checkedOut.has(b.name)) entry.reason = 'checked out in a worktree';
    else if (b.gone) {
      if (haveMain && isAncestor(repo, b.sha, MAIN_REF)) {
        entry.verdict = 'DELETE';
        entry.reason = `upstream gone, merged into ${MAIN_REF}`;
      } else {
        entry.verdict = 'NEEDS_REVIEW';
        entry.reason =
          'upstream gone but not an ancestor (possible squash-merge)';
      }
    } else entry.reason = b.upstream ? 'active upstream' : 'no upstream';
  }

  if (mainWt) plan.orphanDirs = findOrphanDirs(mainWt.path, worktrees);
  return plan;
}

export function applyGc(repo, plan, log = console.log) {
  const result = {
    removedWorktrees: [],
    deletedBranches: [],
    failures: [],
    pruned: false,
  };
  for (const wt of plan.worktrees.filter((w) => w.verdict === 'REMOVE')) {
    const live = liveStateFiles(wt.path);
    if (live.length) {
      // State appeared after planning (ignored files would be deleted silently by `worktree remove`).
      result.failures.push(
        `worktree remove ${wt.path}: live agent state appeared (${live.join(', ')})`
      );
      log(`NOT removed ${wt.path}: live agent state (${live.join(', ')})`);
      continue;
    }
    const r = git(repo, ['worktree', 'remove', wt.path]); // never --force
    if (r.status === 0) {
      result.removedWorktrees.push(wt.path);
      log(`removed worktree ${wt.path}`);
    } else {
      result.failures.push(`worktree remove ${wt.path}: ${r.stderr}`);
      log(`NOT removed ${wt.path}: ${r.stderr}`);
    }
  }
  // Re-plan so the branch step sees the worktrees that are really gone.
  const fresh = planGc(repo);
  for (const b of fresh.branches.filter((x) => x.verdict === 'DELETE')) {
    const r = git(repo, ['branch', '-d', b.name]); // never -D
    if (r.status === 0) {
      result.deletedBranches.push(b.name);
      log(`deleted branch ${b.name}`);
    } else {
      result.failures.push(`branch -d ${b.name}: ${r.stderr}`);
      log(`NOT deleted ${b.name}: ${r.stderr}`);
    }
  }
  const pr = git(repo, ['worktree', 'prune']);
  result.pruned = pr.status === 0;
  if (pr.status !== 0) result.failures.push(`worktree prune: ${pr.stderr}`);
  return result;
}

// ------------------------------------------------------------------ sync

/** Verdict of the HEAD guard installed in this checkout, or NOT_INSTALLED. */
export function defaultHeadGuard(repo) {
  const info = repoInfo(repo);
  if (!info) return 'UNKNOWN';
  const script = path.join(info.commonDir, 'head-guard', 'head-guard.mjs');
  if (!fs.existsSync(script)) return 'NOT_INSTALLED';
  const r = spawnSync(process.execPath, [script, '--status', '--json'], {
    cwd: info.toplevel,
    env: cleanEnv(),
    encoding: 'utf8',
    timeout: 20000,
  });
  try {
    return (
      JSON.parse(r.stdout.trim().split(/\r?\n/).pop()).verdict || 'UNKNOWN'
    );
  } catch {
    return 'UNKNOWN';
  }
}

function operationInProgress(info) {
  const marks = [
    'MERGE_HEAD',
    'CHERRY_PICK_HEAD',
    'REVERT_HEAD',
    'rebase-merge',
    'rebase-apply',
  ];
  return marks.filter((m) => fs.existsSync(path.join(info.gitDir, m)));
}

/** Paths from `git status --porcelain -z --untracked-files=all` (renames contribute both names). */
export function dirtyPaths(repo) {
  const r = git(repo, ['status', '--porcelain', '-z', '--untracked-files=all']);
  if (r.status !== 0) return null;
  const parts = r.stdout.split('\0').filter(Boolean);
  const out = [];
  for (let i = 0; i < parts.length; i += 1) {
    const rec = parts[i];
    const xy = rec.slice(0, 2);
    out.push(rec.slice(3));
    if (xy.includes('R') || xy.includes('C')) {
      i += 1;
      if (parts[i]) out.push(parts[i]);
    }
  }
  return out;
}

export function findCollisions(incoming, dirty) {
  const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const d = dirty.map((p) => ({ raw: p, n: norm(p) }));
  const hits = new Set();
  for (const f of incoming) {
    const n = norm(f);
    for (const x of d) {
      if (x.n === n || x.n.startsWith(`${n}/`) || n.startsWith(`${x.n}/`))
        hits.add(x.raw);
    }
  }
  return [...hits].sort();
}

/**
 * Fast-forward main to origin/main. Returns { ok, stops[], moved, from, to, behind, collisions, notes[] }.
 * Dry-run (apply=false) neither fetches nor merges.
 */
export function syncMain(
  repo,
  { apply = false, headGuard = defaultHeadGuard, log = console.log } = {}
) {
  const res = {
    ok: false,
    stops: [],
    moved: false,
    from: '',
    to: '',
    behind: 0,
    ahead: 0,
    collisions: [],
    notes: [],
  };
  const stop = (msg) => {
    res.stops.push(msg);
    return res;
  };
  const info = repoInfo(repo);
  if (!info) return stop('not a git repository');
  if (info.linked)
    return stop(
      'refusing to sync inside a linked worktree: run it from the main checkout'
    );
  const branch = git(repo, [
    'symbolic-ref',
    '--short',
    '-q',
    'HEAD',
  ]).stdout.trim();
  if (branch !== 'main')
    return stop(`current branch is "${branch || 'detached HEAD'}", not main`);
  const busy = operationInProgress(info);
  if (busy.length)
    return stop(
      `a git operation is in progress (${busy.join(', ')}); finish or abort it first`
    );

  const verdict = headGuard(repo);
  res.notes.push(`head-guard verdict: ${verdict}`);
  if (HEAD_GUARD_BLOCKED.includes(verdict))
    return stop(`head-guard verdict ${verdict} blocks the sync`);

  if (apply) {
    const f = git(repo, ['fetch', '--prune', 'origin']);
    if (f.status !== 0)
      return stop(`git fetch --prune origin failed: ${f.stderr}`);
  } else
    res.notes.push(`dry-run: no fetch, ${MAIN_REF} is as of the last fetch`);
  if (!hasRef(repo, MAIN_REF)) return stop(`${MAIN_REF} does not exist`);

  const lr = git(repo, [
    'rev-list',
    '--left-right',
    '--count',
    `HEAD...${MAIN_REF}`,
  ]);
  if (lr.status !== 0) return stop(`rev-list failed: ${lr.stderr}`);
  const [ahead, behind] = lr.stdout.trim().split(/\s+/).map(Number);
  res.ahead = ahead;
  res.behind = behind;
  res.from = git(repo, ['rev-parse', 'HEAD']).stdout.trim();
  if (ahead > 0 && behind > 0)
    return stop(
      `main has diverged from ${MAIN_REF} (${ahead} ahead, ${behind} behind): resolve by hand`
    );
  if (behind === 0) {
    res.ok = true;
    res.notes.push(
      ahead
        ? `main is ${ahead} commit(s) ahead of ${MAIN_REF}; nothing to pull`
        : 'already up to date'
    );
    return res;
  }

  const diff = git(repo, ['diff', '--name-only', '-z', `HEAD..${MAIN_REF}`]);
  const dirty = dirtyPaths(repo);
  if (diff.status !== 0 || dirty === null)
    return stop('could not read the diff or the working tree status');
  res.collisions = findCollisions(
    diff.stdout.split('\0').filter(Boolean),
    dirty
  );
  if (res.collisions.length) {
    stop(
      `${res.collisions.length} incoming path(s) collide with local changes; nothing was touched`
    );
    for (const c of res.collisions) res.stops.push(`  collides: ${c}`);
    return res;
  }

  if (!apply) {
    res.ok = true;
    res.notes.push(
      `dry-run: would fast-forward ${behind} commit(s) with git merge --ff-only ${MAIN_REF}`
    );
    return res;
  }
  const m = git(repo, ['merge', '--ff-only', MAIN_REF]);
  if (m.status !== 0) return stop(`git merge --ff-only failed: ${m.stderr}`);
  res.to = git(repo, ['rev-parse', 'HEAD']).stdout.trim();
  res.moved = res.to !== res.from;
  res.ok = true;
  res.notes.push(
    `fast-forwarded ${behind} commit(s): ${res.from.slice(0, 8)} -> ${res.to.slice(0, 8)}`
  );
  if (res.moved) {
    let id = '';
    try {
      id = fs
        .readFileSync(path.join(info.commonDir, 'realign-computer-id'), 'utf8')
        .trim();
    } catch {
      /* no computer id on this machine */
    }
    if (id === '1' || id === '2') {
      const other = id === '1' ? '2' : '1';
      res.notes.push(
        `HEAD moved on computer ${id}: INPUTS-from-computer-${id}.md should be refreshed by the head-move hook (verify it). ` +
          `Computer ${other} must realign; do NOT run --sync on computer ${other} from origin/main before Syncthing has delivered the file and that realign is done.`
      );
    } else
      res.notes.push(
        'HEAD moved; no .git/realign-computer-id here, so no computer reminder.'
      );
  }
  log(res.notes.at(-1));
  return res;
}

// ------------------------------------------------------------------ dependency drift

export function sha256File(file) {
  try {
    return crypto
      .createHash('sha256')
      .update(fs.readFileSync(file))
      .digest('hex');
  } catch {
    return 'MISSING';
  }
}

export function hashPackageFiles(repo, pkg) {
  const files = {};
  for (const rel of [pkg.lockfile, ...pkg.manifests, ...pkg.schemas])
    files[rel] = sha256File(path.join(repo, rel));
  return files;
}

export function readState(commonDir) {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(commonDir), 'utf8'));
    return s && typeof s === 'object' && s.packages ? s : null;
  } catch {
    return null;
  }
}

export function writeState(commonDir, state) {
  const file = statePath(commonDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
}

/** Status per package: UNSTAMPED | CLEAN | INSTALL (lockfile/manifest changed) | SCHEMA (schema only). */
export function depsStatus(repo, commonDir) {
  const state = readState(commonDir);
  return PACKAGES.map((pkg) => {
    const now = hashPackageFiles(repo, pkg);
    const stamped = state?.packages?.[pkg.name]?.files;
    if (!stamped)
      return { name: pkg.name, status: 'UNSTAMPED', changed: [], now };
    const diff = (list) => list.filter((f) => stamped[f] !== now[f]);
    const installChanged = diff([pkg.lockfile, ...pkg.manifests]);
    const schemaChanged = diff(pkg.schemas);
    if (installChanged.length)
      return {
        name: pkg.name,
        status: 'INSTALL',
        changed: [...installChanged, ...schemaChanged],
        now,
      };
    if (schemaChanged.length)
      return { name: pkg.name, status: 'SCHEMA', changed: schemaChanged, now };
    return { name: pkg.name, status: 'CLEAN', changed: [], now };
  });
}

function defaultRunner(cmd, args, { cwd }) {
  const win = process.platform === 'win32';
  const r = spawnSync(win ? `${cmd}.cmd` : cmd, args, {
    cwd,
    env: cleanEnv(),
    stdio: 'inherit',
    shell: win,
  });
  return { status: r.status ?? 1 };
}

function defaultPnpmVersion(repo) {
  const win = process.platform === 'win32';
  const r = spawnSync(win ? 'pnpm.cmd' : 'pnpm', ['-v'], {
    cwd: repo,
    encoding: 'utf8',
    shell: win,
  });
  return r.status === 0 ? r.stdout.trim() : '';
}

/**
 * Run the install / generate commands for drifted packages and stamp each package only when every
 * command of it exited 0. UNSTAMPED packages are never installed automatically.
 */
export function runDeps(
  repo,
  {
    apply = false,
    only = null,
    runner = defaultRunner,
    pnpmVersion = defaultPnpmVersion,
    log = console.log,
  } = {}
) {
  const info = repoInfo(repo);
  const out = { ok: true, packages: [], errors: [] };
  if (!info) return { ...out, ok: false, errors: ['not a git repository'] };
  if (info.linked)
    return {
      ...out,
      ok: false,
      errors: [
        'deps sync works in the main checkout only (node_modules are per checkout)',
      ],
    };
  const status = depsStatus(repo, info.commonDir).filter(
    (s) => !only || only.includes(s.name)
  );
  const state = readState(info.commonDir) ?? { version: 1, packages: {} };

  for (const s of status) {
    const pkg = PACKAGES.find((p) => p.name === s.name);
    const row = {
      name: s.name,
      status: s.status,
      changed: s.changed,
      ran: [],
      stamped: false,
    };
    out.packages.push(row);
    if (s.status === 'CLEAN') continue;
    if (s.status === 'UNSTAMPED') {
      row.note =
        'UNSTAMPED: no record of what is installed; verify node_modules, then run --stamp-current (never auto-installed)';
      continue;
    }
    const cmds = s.status === 'INSTALL' ? pkg.install : pkg.schemaOnly;
    row.planned = cmds.map((c) => `${c.cmd} ${c.args.join(' ')}`);
    if (!apply) continue;
    if (pkg.pnpm && cmds.some((c) => c.cmd === 'pnpm')) {
      const v = pnpmVersion(repo);
      if (!/^10\./.test(v)) {
        row.error = `pnpm 10 is required (found ${v || 'none'}); matches .husky/pre-push`;
        out.errors.push(`${s.name}: ${row.error}`);
        out.ok = false;
        continue;
      }
    }
    if (s.status === 'INSTALL' && !pkg.pnpm) log(`NOTE: ${INSTALL_WARNING}`);
    let allOk = true;
    for (const c of cmds) {
      log(`> ${c.cmd} ${c.args.join(' ')}   (${s.name})`);
      const r = runner(c.cmd, c.args, { cwd: repo });
      row.ran.push({ cmd: `${c.cmd} ${c.args.join(' ')}`, status: r.status });
      if (r.status !== 0) {
        allOk = false;
        row.error = `${c.cmd} ${c.args.join(' ')} exited ${r.status}`;
        break;
      }
    }
    if (allOk) {
      state.packages[s.name] = {
        files: s.now,
        stampedAt: new Date().toISOString(),
      };
      writeState(info.commonDir, state);
      row.stamped = true;
    } else {
      out.ok = false;
      out.errors.push(`${s.name}: ${row.error} (not stamped)`);
    }
  }
  return out;
}

/** Record the current hashes. Only for a human-confirmed "node_modules match these lockfiles". */
export function stampCurrent(repo, { only = null, force = false } = {}) {
  const info = repoInfo(repo);
  if (!info)
    return {
      ok: false,
      stamped: [],
      skipped: [],
      errors: ['not a git repository'],
    };
  if (info.linked)
    return {
      ok: false,
      stamped: [],
      skipped: [],
      errors: ['stamp from the main checkout only'],
    };
  const status = depsStatus(repo, info.commonDir).filter(
    (s) => !only || only.includes(s.name)
  );
  const state = readState(info.commonDir) ?? { version: 1, packages: {} };
  const res = { ok: true, stamped: [], skipped: [], errors: [] };
  for (const s of status) {
    const pkg = PACKAGES.find((p) => p.name === s.name);
    const nm = path.join(repo, pkg.dir, 'node_modules');
    if (!fs.existsSync(nm)) {
      res.skipped.push(
        `${s.name}: no node_modules at ${pkg.dir}/node_modules, nothing to certify`
      );
      res.ok = false;
      continue;
    }
    if ((s.status === 'INSTALL' || s.status === 'SCHEMA') && !force) {
      res.skipped.push(
        `${s.name}: drift (${s.status}: ${s.changed.join(', ')}); run --deps --apply, or --force if you installed by hand`
      );
      res.ok = false;
      continue;
    }
    state.packages[s.name] = {
      files: s.now,
      stampedAt: new Date().toISOString(),
    };
    res.stamped.push(s.name);
  }
  if (res.stamped.length) writeState(info.commonDir, state);
  return res;
}

// ------------------------------------------------------------------ check and report

/** Everything --check needs; read-only, no fetch, no install. */
export function collectCheck(repo) {
  const info = repoInfo(repo);
  if (!info) return { applicable: false };
  const gc = planGc(repo, { exclude: info.toplevel });
  const deps = info.linked ? null : depsStatus(repo, info.commonDir);
  const warnings = [];
  for (const w of gc.worktrees.filter((x) => x.verdict === 'REMOVE'))
    warnings.push(`stale worktree (merged, clean): ${w.path}`);
  for (const w of gc.worktrees.filter((x) => x.liveReview))
    warnings.push(
      `worktree NEEDS_REVIEW (merged, clean, but holds live checkpoint/active-tasks; never auto-removed): ${w.path}`
    );
  for (const b of gc.branches.filter((x) => x.verdict === 'DELETE'))
    warnings.push(`stale branch (merged, upstream gone): ${b.name}`);
  for (const d of gc.orphanDirs)
    warnings.push(`ORPHAN_DIR (NEEDS_REVIEW): ${d}`);
  for (const s of deps ?? []) {
    if (s.status === 'UNSTAMPED')
      warnings.push(
        `deps ${s.name}: UNSTAMPED (no record of installed lockfile hashes)`
      );
    else if (s.status === 'INSTALL')
      warnings.push(
        `deps ${s.name}: lockfile/manifest changed since last install (${s.changed.join(', ')})`
      );
    else if (s.status === 'SCHEMA')
      warnings.push(
        `deps ${s.name}: Prisma schema changed since last generate (${s.changed.join(', ')})`
      );
  }
  return {
    applicable: true,
    ok: warnings.length === 0,
    warnings,
    gc: {
      removeWorktrees: gc.worktrees
        .filter((x) => x.verdict === 'REMOVE')
        .map((x) => x.path),
      reviewWorktrees: gc.worktrees
        .filter((x) => x.liveReview)
        .map((x) => x.path),
      deleteBranches: gc.branches
        .filter((x) => x.verdict === 'DELETE')
        .map((x) => x.name),
      orphanDirs: gc.orphanDirs,
    },
    deps: (deps ?? []).map(({ name, status, changed }) => ({
      name,
      status,
      changed,
    })),
  };
}

/**
 * Human-readable --check notice (pure). Returns [] when there is nothing to report.
 * Recommended commands are printed only for the categories present in `r`.
 */
export function formatCheckNotice(r) {
  if (!r?.applicable || !r.warnings?.length) return [];
  const gc = r.gc ?? {};
  const deps = r.deps ?? [];
  const names = (statuses) =>
    deps
      .filter((d) => statuses.includes(d.status))
      .map((d) => d.name)
      .join(',');
  const lines = [
    `sync-main: ${r.warnings.length} item(s) need attention (read-only check):`,
    ...r.warnings.map((w) => `  - ${w}`),
    '  run: node scripts/agents/sync-main.mjs   (dry-run report)',
    'ACTION FOR AGENT: Briefly report these items to the user in your first reply (even if they asked about another task), suggest the relevant command(s) below, and do NOT run --apply without explicit user approval.',
  ];
  if (gc.removeWorktrees?.length || gc.deleteBranches?.length)
    lines.push(
      '  - GC: run `node scripts/agents/sync-main.mjs` (dry-run), then `node scripts/agents/sync-main.mjs --apply --gc` after approval'
    );
  if (gc.orphanDirs?.length || gc.reviewWorktrees?.length)
    lines.push(
      '  - Manual review (never auto-removed, never rm -rf): inspect ORPHAN_DIR / live-state worktrees before any removal'
    );
  const installNames = names(['INSTALL', 'SCHEMA']);
  if (installNames)
    lines.push(
      `  - Deps: run \`node scripts/agents/sync-main.mjs --apply --deps --only ${installNames}\` (INSTALL on Windows can take 15-25 min/service; SCHEMA takes seconds)`
    );
  const unstamped = names(['UNSTAMPED']);
  if (unstamped)
    lines.push(
      `  - Unstamped deps: verify \`node_modules\` match lockfiles (install manually if stale), then run \`node scripts/agents/sync-main.mjs --stamp-current --only ${unstamped}\``
    );
  lines.push(
    '  - Note: --check does not fetch origin/main; use `node scripts/agents/sync-main.mjs --apply --sync` on the leading machine only (never on a BEHIND machine before realign).'
  );
  return lines;
}

function printGcPlan(plan, apply, log) {
  log(`== GC ${apply ? '(apply)' : '(dry-run)'} ==`);
  if (!plan.haveMainRef)
    log(`  ${MAIN_REF} is missing: nothing can be judged merged`);
  for (const w of plan.worktrees)
    log(`  worktree ${w.verdict.padEnd(12)} ${w.path}  [${w.reason}]`);
  for (const b of plan.branches.filter((x) => x.verdict !== 'KEEP'))
    log(`  branch   ${b.verdict.padEnd(12)} ${b.name}  [${b.reason}]`);
  const kept = plan.branches.filter((x) => x.verdict === 'KEEP').length;
  log(
    `  branch   KEEP         ${kept} other branch(es) (main, backup/*, active, no upstream, checked out)`
  );
  for (const d of plan.orphanDirs)
    log(
      `  ORPHAN_DIR (NEEDS_REVIEW) ${d}  [not registered in git worktree list; never auto-deleted]`
    );
  if (plan.pruneable.length)
    log(
      `  git worktree prune would drop the records of ${plan.pruneable.length} missing worktree(s)`
    );
  else log('  git worktree prune: nothing to prune');
}

function printDeps(status, log) {
  log('== DEPS ==');
  for (const s of status) {
    const pkg = PACKAGES.find((p) => p.name === s.name);
    const cmds =
      s.status === 'INSTALL'
        ? pkg.install
        : s.status === 'SCHEMA'
          ? pkg.schemaOnly
          : [];
    const plan = cmds.length
      ? `  -> ${cmds.map((c) => `${c.cmd} ${c.args.join(' ')}`).join('  THEN  ')}`
      : '';
    log(
      `  ${s.name.padEnd(16)} ${s.status}${s.changed.length ? ` (${s.changed.join(', ')})` : ''}${plan}`
    );
  }
  log(`  note: ${INSTALL_WARNING}`);
}

function parseArgs(argv) {
  const a = { flags: new Set(), repo: null, only: null };
  for (let i = 0; i < argv.length; i += 1) {
    const t = argv[i];
    if (t === '--repo') a.repo = argv[(i += 1)];
    else if (t === '--only')
      a.only = (argv[(i += 1)] ?? '').split(',').filter(Boolean);
    else a.flags.add(t);
  }
  return a;
}

export function main(
  argv,
  {
    log = console.log,
    errlog = console.error,
    cwd = process.cwd(),
    deps = {},
  } = {}
) {
  const a = parseArgs(argv);
  const has = (f) => a.flags.has(f);

  if (has('--check')) {
    // Always exit 0 and stay silent when clean or when run from another project.
    try {
      let repo = a.repo;
      if (!repo) {
        const here = repoInfo(cwd);
        const mine = repoInfo(SCRIPT_REPO);
        if (
          !here ||
          !mine ||
          normalizePath(here.commonDir) !== normalizePath(mine.commonDir)
        ) {
          if (has('--json')) log(JSON.stringify({ applicable: false }));
          return 0;
        }
        repo = here.toplevel;
      }
      const r = collectCheck(repo);
      if (has('--json')) log(JSON.stringify(r));
      else for (const line of formatCheckNotice(r)) log(line);
    } catch (e) {
      if (has('--json'))
        log(
          JSON.stringify({
            applicable: true,
            ok: false,
            error: String(e?.message ?? e),
          })
        );
    }
    return 0;
  }

  const repo = a.repo ?? repoInfo(SCRIPT_REPO)?.toplevel ?? SCRIPT_REPO;
  const info = repoInfo(repo);
  if (!info) {
    errlog(`STOP: ${repo} is not a git repository`);
    return 1;
  }

  if (has('--stamp-current')) {
    const r = stampCurrent(repo, { only: a.only, force: has('--force') });
    for (const n of r.stamped) log(`stamped ${n}`);
    for (const s of r.skipped) log(`SKIPPED ${s}`);
    for (const e of r.errors) errlog(`STOP: ${e}`);
    return r.ok ? 0 : 1;
  }

  const apply = has('--apply');
  const selected = ['--sync', '--gc', '--deps'].filter(has);
  const run = (name) => (selected.length ? selected.includes(name) : true);
  let code = 0;

  if (run('--sync')) {
    log(`== SYNC ${apply ? '(apply)' : '(dry-run)'} ==`);
    const r = syncMain(repo, {
      apply,
      headGuard: deps.headGuard,
      log: () => {},
    });
    for (const n of r.notes) log(`  ${n}`);
    for (const s of r.stops) log(`  STOP: ${s}`);
    if (!r.ok) {
      code = 1;
      if (apply) {
        log('  aborting the remaining steps');
        return code;
      }
    }
  }
  if (run('--gc')) {
    const plan = planGc(repo, { exclude: info.toplevel });
    printGcPlan(plan, apply, log);
    if (apply) {
      const r = applyGc(repo, plan, (m) => log(`  ${m}`));
      if (r.failures.length) {
        code = 1;
        for (const f of r.failures) log(`  FAILED ${f}`);
      }
    } else {
      const dry = git(repo, ['worktree', 'prune', '--dry-run', '-v']);
      if (dry.stdout.trim())
        log(`  prune --dry-run:\n    ${lines(dry.stdout).join('\n    ')}`);
    }
  }
  if (run('--deps')) {
    if (info.linked)
      log(
        '== DEPS ==\n  skipped: linked worktree (deps are tracked for the main checkout only)'
      );
    else if (!apply) printDeps(depsStatus(repo, info.commonDir), log);
    else {
      log('== DEPS (apply) ==');
      const r = runDeps(repo, { apply: true, only: a.only, log, ...deps });
      for (const p of r.packages)
        log(
          `  ${p.name.padEnd(16)} ${p.status}${p.stamped ? ' -> stamped' : ''}${p.note ? `  ${p.note}` : ''}`
        );
      for (const e of r.errors) log(`  FAILED ${e}`);
      if (!r.ok) code = 1;
    }
  }
  return code;
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) process.exitCode = main(process.argv.slice(2));
