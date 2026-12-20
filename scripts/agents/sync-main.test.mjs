import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HEAD_GUARD_BLOCKED,
  PACKAGES,
  applyGc,
  collectCheck,
  depsStatus,
  findCollisions,
  formatCheckNotice,
  git as rawGit,
  main,
  parseWorktreeList,
  planGc,
  repoInfo,
  runDeps,
  stampCurrent,
  statePath,
  syncMain,
} from './sync-main.mjs';
import {
  hookCommand,
  main as installerMain,
  withHook,
  withoutHook,
} from './install-sync-main-hook.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(DIR, 'sync-main.mjs');
const INSTALLER = path.join(DIR, 'install-sync-main-hook.mjs');
const ALIGNED = () => 'ALIGNED';
const tmpRoots = [];

after(() => {
  for (const t of tmpRoots)
    fs.rmSync(t, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
});

function mkTmp(prefix = 'syncmain-') {
  const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  tmpRoots.push(t);
  return t;
}

function g(cwd, ...args) {
  const r = rawGit(cwd, args);
  assert.equal(r.status, 0, `git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function write(root, rel, content) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function identity(dir) {
  g(dir, 'config', 'user.name', 'Test');
  g(dir, 'config', 'user.email', 'test@example.invalid');
  g(dir, 'config', 'commit.gpgsign', 'false');
  g(dir, 'config', 'core.autocrlf', 'false');
}

function commitAll(dir, msg) {
  g(dir, 'add', '-A');
  g(dir, 'commit', '-q', '-m', msg);
}

/** origin (bare) + work (main checkout) + other (second clone used to move origin/main). */
function mkRepos() {
  const tmp = mkTmp();
  const origin = path.join(tmp, 'origin.git');
  const work = path.join(tmp, 'work');
  const other = path.join(tmp, 'other');
  g(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
  fs.mkdirSync(work);
  g(work, 'init', '-q', '-b', 'main');
  identity(work);
  write(work, 'README.md', 'hello\n');
  for (const pkg of PACKAGES) {
    for (const rel of [pkg.lockfile, ...pkg.manifests, ...pkg.schemas])
      write(work, rel, `${rel}\n`);
  }
  commitAll(work, 'initial');
  g(work, 'remote', 'add', 'origin', origin);
  g(work, 'push', '-q', '-u', 'origin', 'main');
  g(tmp, 'clone', '-q', origin, other);
  identity(other);
  return { tmp, origin, work, other };
}

function pushFromOther(repos, rel, content, msg = 'incoming') {
  g(repos.other, 'pull', '-q', '--ff-only', 'origin', 'main');
  write(repos.other, rel, content);
  commitAll(repos.other, msg);
  g(repos.other, 'push', '-q', 'origin', 'main');
}

function fakeNodeModules(work) {
  for (const pkg of PACKAGES)
    fs.mkdirSync(path.join(work, pkg.dir, 'node_modules'), { recursive: true });
}

function cli(args, opts = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    ...opts,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const capture = () => {
  const out = [];
  return { out, log: (m = '') => out.push(String(m)) };
};

// ------------------------------------------------------------------ pure helpers

test('parseWorktreeList reads locked, prunable and detached entries', () => {
  const list = parseWorktreeList(
    [
      'worktree D:/a',
      'HEAD 1111',
      'branch refs/heads/main',
      '',
      'worktree D:/b',
      'HEAD 2222',
      'detached',
      'locked initializing',
      '',
      'worktree D:/c',
      'HEAD 3333',
      'branch refs/heads/x',
      'prunable gitdir file points to non-existent location',
      '',
    ].join('\n')
  );
  assert.equal(list.length, 3);
  assert.deepEqual(
    [
      list[0].branch,
      list[1].detached,
      list[1].locked,
      list[1].lockReason,
      list[2].prunable,
    ],
    ['main', true, true, 'initializing', true]
  );
});

test('findCollisions matches exact paths, file/dir conflicts and ignores unrelated files', () => {
  assert.deepEqual(findCollisions(['a/b.txt', 'c.txt'], ['x.txt', 'C.txt']), [
    'C.txt',
  ]);
  assert.deepEqual(findCollisions(['dir'], ['dir/inner.txt']), [
    'dir/inner.txt',
  ]);
  assert.deepEqual(findCollisions(['dir/inner.txt'], ['dir']), ['dir']);
  assert.deepEqual(findCollisions(['a.txt'], ['b.txt']), []);
});

test('no package command is a bare install and every service generates explicitly after npm ci', () => {
  for (const pkg of PACKAGES) {
    for (const c of [...pkg.install, ...pkg.schemaOnly]) {
      if (c.args.includes('install'))
        assert.ok(
          c.args.includes('--frozen-lockfile'),
          `${pkg.name}: bare install`
        );
      assert.ok(!c.args.includes('--lockfile-only'));
    }
    if (pkg.name !== 'root') {
      assert.deepEqual(
        pkg.install.map((c) => c.args.join(' ')),
        [`--prefix ${pkg.name} ci`, `--prefix ${pkg.name} run prisma:generate`]
      );
      assert.deepEqual(
        pkg.schemaOnly.map((c) => c.args.join(' ')),
        [`--prefix ${pkg.name} run prisma:generate`]
      );
    }
  }
  assert.deepEqual(
    PACKAGES.map((p) => p.name),
    ['root', 'money-service', 'operation-service', 'railway-gateway']
  );
});

// ------------------------------------------------------------------ --check

test('--check is silent and exits 0 when everything is clean and stamped', () => {
  const r = mkRepos();
  fakeNodeModules(r.work);
  assert.equal(stampCurrent(r.work).ok, true);
  const res = cli(['--check', '--repo', r.work]);
  assert.equal(res.status, 0);
  assert.equal(res.stdout, '');
  const json = JSON.parse(cli(['--check', '--json', '--repo', r.work]).stdout);
  assert.deepEqual([json.applicable, json.ok, json.warnings], [true, true, []]);
});

test('--check reports UNSTAMPED when state.json does not exist and never installs', () => {
  const r = mkRepos();
  const res = cli(['--check', '--repo', r.work]);
  assert.equal(res.status, 0);
  assert.match(res.stdout, /deps root: UNSTAMPED/);
  assert.match(res.stdout, /deps railway-gateway: UNSTAMPED/);
  assert.equal(fs.existsSync(statePath(repoInfo(r.work).commonDir)), false);
});

test('--check warns about lockfile drift and schema drift', () => {
  const r = mkRepos();
  fakeNodeModules(r.work);
  stampCurrent(r.work);
  write(r.work, 'money-service/package-lock.json', 'changed\n');
  write(r.work, 'operation-service/prisma/schema.prisma', 'changed\n');
  const out = cli(['--check', '--repo', r.work]);
  assert.equal(out.status, 0);
  assert.match(out.stdout, /deps money-service: lockfile\/manifest changed/);
  assert.match(out.stdout, /deps operation-service: Prisma schema changed/);
  assert.doesNotMatch(out.stdout, /deps railway-gateway/);
});

test('--check warns about a stale worktree, a stale branch and an orphan directory', () => {
  const r = mkRepos();
  fakeNodeModules(r.work);
  stampCurrent(r.work);
  const wt = path.join(r.tmp, 'wt-stale');
  g(r.work, 'worktree', 'add', '-q', '-b', 'stale-wt', wt);
  g(r.work, 'branch', 'gone-merged');
  g(r.work, 'push', '-q', 'origin', 'gone-merged');
  g(r.work, 'branch', '--set-upstream-to=origin/gone-merged', 'gone-merged');
  g(r.origin, 'branch', '-q', '-D', 'gone-merged');
  g(r.work, 'fetch', '-q', '--prune', 'origin');
  fs.mkdirSync(path.join(r.work, '.claude', 'worktrees', 'leftover'), {
    recursive: true,
  });
  const out = cli(['--check', '--repo', r.work]);
  assert.equal(out.status, 0);
  assert.match(out.stdout, /stale worktree \(merged, clean\)/);
  assert.match(
    out.stdout,
    /stale branch \(merged, upstream gone\): gone-merged/
  );
  assert.match(out.stdout, /ORPHAN_DIR \(NEEDS_REVIEW\).*leftover/);
});

test('--check exits 0 silently outside this repository (no repo, and a different repo)', () => {
  const nowhere = mkTmp('syncmain-nowhere-');
  const a = cli(['--check'], { cwd: nowhere });
  assert.deepEqual([a.status, a.stdout, a.stderr], [0, '', '']);
  const r = mkRepos();
  const b = cli(['--check'], { cwd: r.work });
  assert.deepEqual([b.status, b.stdout, b.stderr], [0, '', '']);
});

// ------------------------------------------------------------------ --check actionable notice

const DIRECTIVE =
  'ACTION FOR AGENT: Briefly report these items to the user in your first reply';
const REC = {
  gc: /^ {2}- GC: run `node scripts\/agents\/sync-main\.mjs` \(dry-run\), then `node scripts\/agents\/sync-main\.mjs --apply --gc` after approval$/m,
  review: /^ {2}- Manual review \(never auto-removed, never rm -rf\)/m,
  deps: /^ {2}- Deps: run `node scripts\/agents\/sync-main\.mjs --apply --deps --only /m,
  unstamped: /^ {2}- Unstamped deps: verify `node_modules` match lockfiles/m,
  note: /^ {2}- Note: --check does not fetch origin\/main/m,
};

function recsPresent(stdout) {
  return Object.keys(REC).filter((k) => REC[k].test(stdout));
}

test('--check notice: clean and outside-repo stay completely silent, exit 0', () => {
  const r = mkRepos();
  fakeNodeModules(r.work);
  stampCurrent(r.work);
  const clean = cli(['--check', '--repo', r.work]);
  assert.deepEqual([clean.status, clean.stdout, clean.stderr], [0, '', '']);
  const out = cli(['--check'], { cwd: mkTmp('syncmain-nowhere-') });
  assert.deepEqual([out.status, out.stdout, out.stderr], [0, '', '']);
  assert.deepEqual(formatCheckNotice({ applicable: false }), []);
  assert.deepEqual(formatCheckNotice({ applicable: true, warnings: [] }), []);
});

test('--check notice: a stale branch gets the directive and only GC + note recommendations', () => {
  const r = mkRepos();
  fakeNodeModules(r.work);
  stampCurrent(r.work);
  g(r.work, 'branch', 'gone-merged');
  g(r.work, 'push', '-q', 'origin', 'gone-merged');
  g(r.work, 'branch', '--set-upstream-to=origin/gone-merged', 'gone-merged');
  g(r.origin, 'branch', '-q', '-D', 'gone-merged');
  g(r.work, 'fetch', '-q', '--prune', 'origin');
  const res = cli(['--check', '--repo', r.work]);
  assert.equal(res.status, 0);
  assert.match(
    res.stdout,
    /stale branch \(merged, upstream gone\): gone-merged/
  );
  assert.ok(res.stdout.includes(DIRECTIVE));
  assert.ok(
    res.stdout.includes('do NOT run --apply without explicit user approval')
  );
  assert.deepEqual(recsPresent(res.stdout), ['gc', 'note']);
});

test('--check notice: an ORPHAN_DIR gets only the manual-review recommendation (+ note)', () => {
  const r = mkRepos();
  fakeNodeModules(r.work);
  stampCurrent(r.work);
  fs.mkdirSync(path.join(r.work, '.claude', 'worktrees', 'leftover'), {
    recursive: true,
  });
  const res = cli(['--check', '--repo', r.work]);
  assert.match(res.stdout, /ORPHAN_DIR \(NEEDS_REVIEW\).*leftover/);
  assert.ok(res.stdout.includes(DIRECTIVE));
  assert.deepEqual(recsPresent(res.stdout), ['review', 'note']);
});

test('--check notice: a live-state worktree (reviewWorktrees) gets the manual-review recommendation only', () => {
  const lines = formatCheckNotice({
    applicable: true,
    ok: false,
    warnings: [
      'worktree NEEDS_REVIEW (merged, clean, but holds live checkpoint)',
    ],
    gc: {
      removeWorktrees: [],
      reviewWorktrees: ['/x/wt'],
      deleteBranches: [],
      orphanDirs: [],
    },
    deps: [],
  });
  assert.deepEqual(recsPresent(lines.join('\n')), ['review', 'note']);
});

test('--check notice: INSTALL/SCHEMA deps list the exact --only names, no GC/unstamped lines', () => {
  const r = mkRepos();
  fakeNodeModules(r.work);
  stampCurrent(r.work);
  write(r.work, 'money-service/package-lock.json', 'changed\n');
  write(r.work, 'operation-service/prisma/schema.prisma', 'changed\n');
  const res = cli(['--check', '--repo', r.work]);
  const json = JSON.parse(cli(['--check', '--json', '--repo', r.work]).stdout);
  const expected = json.deps
    .filter((d) => d.status === 'INSTALL' || d.status === 'SCHEMA')
    .map((d) => d.name)
    .join(',');
  assert.equal(expected, 'money-service,operation-service');
  assert.ok(res.stdout.includes(DIRECTIVE));
  assert.ok(res.stdout.includes(`--apply --deps --only ${expected}\``));
  assert.deepEqual(recsPresent(res.stdout), ['deps', 'note']);
});

test('--check notice: UNSTAMPED deps list the exact --only names for --stamp-current', () => {
  const r = mkRepos();
  const res = cli(['--check', '--repo', r.work]);
  const json = JSON.parse(cli(['--check', '--json', '--repo', r.work]).stdout);
  const expected = json.deps
    .filter((d) => d.status === 'UNSTAMPED')
    .map((d) => d.name)
    .join(',');
  assert.ok(expected.length > 0);
  assert.ok(res.stdout.includes(DIRECTIVE));
  assert.ok(res.stdout.includes(`--stamp-current --only ${expected}\``));
  assert.deepEqual(recsPresent(res.stdout), ['unstamped', 'note']);
});

test('--check --json stays valid and backward compatible (no notice text mixed in)', () => {
  const r = mkRepos();
  const res = cli(['--check', '--json', '--repo', r.work]);
  assert.equal(res.status, 0);
  assert.equal(res.stdout.includes('ACTION FOR AGENT'), false);
  const json = JSON.parse(res.stdout);
  assert.deepEqual(Object.keys(json).sort(), [
    'applicable',
    'deps',
    'gc',
    'ok',
    'warnings',
  ]);
  assert.deepEqual(Object.keys(json.gc).sort(), [
    'deleteBranches',
    'orphanDirs',
    'removeWorktrees',
    'reviewWorktrees',
  ]);
  assert.ok(
    json.deps.every((d) => ['name', 'status', 'changed'].every((k) => k in d))
  );
  assert.equal(json.ok, false);
});

// ------------------------------------------------------------------ --gc

function gcFixture() {
  const r = mkRepos();
  const p = (n) => path.join(r.tmp, n);
  g(r.work, 'worktree', 'add', '-q', '-b', 'wt-clean', p('wt-clean'));
  g(r.work, 'worktree', 'add', '-q', '-b', 'wt-locked', p('wt-locked'));
  g(r.work, 'worktree', 'lock', '--reason', 'testing', p('wt-locked'));
  g(r.work, 'worktree', 'add', '-q', '-b', 'wt-dirty', p('wt-dirty'));
  write(p('wt-dirty'), 'scratch.txt', 'untracked\n');
  g(r.work, 'worktree', 'add', '-q', '-b', 'wt-ahead', p('wt-ahead'));
  write(p('wt-ahead'), 'ahead.txt', 'x\n');
  commitAll(p('wt-ahead'), 'unmerged work');
  g(r.work, 'worktree', 'add', '-q', '-b', 'wt-missing', p('wt-missing'));
  fs.rmSync(p('wt-missing'), { recursive: true, force: true });
  // Branches with upstreams that vanish on origin.
  const track = (name, commitFirst) => {
    g(r.work, 'branch', name);
    if (commitFirst) {
      g(r.work, 'checkout', '-q', name);
      write(r.work, `${name}.txt`, 'x\n');
      commitAll(r.work, `${name} work`);
      g(r.work, 'checkout', '-q', 'main');
    }
    g(r.work, 'push', '-q', 'origin', name);
    g(r.work, 'branch', `--set-upstream-to=origin/${name}`, name);
  };
  track('merged-and-gone', false);
  track('gone-not-ancestor', true);
  track('backup/old', false);
  track('active-remote', false);
  for (const n of ['merged-and-gone', 'gone-not-ancestor', 'backup/old'])
    g(r.origin, 'branch', '-q', '-D', n);
  g(r.work, 'fetch', '-q', '--prune', 'origin');
  const orphan = path.join(r.work, '.claude', 'worktrees', 'orphan-dir');
  fs.mkdirSync(orphan, { recursive: true });
  write(orphan, 'keep.txt', 'precious\n');
  return { ...r, p, orphan };
}

test('--gc plan classifies every worktree, branch and orphan directory', () => {
  const f = gcFixture();
  const plan = planGc(f.work);
  const wt = Object.fromEntries(
    plan.worktrees.map((w) => [path.basename(w.path), w])
  );
  assert.equal(wt['wt-clean'].verdict, 'REMOVE');
  assert.match(wt['wt-locked'].reason, /^locked/);
  assert.equal(wt['wt-locked'].verdict, 'NEEDS_REVIEW');
  assert.match(wt['wt-dirty'].reason, /dirty/);
  assert.match(wt['wt-ahead'].reason, /not an ancestor/);
  assert.equal(wt['wt-missing'].reason, 'missing on disk');
  assert.equal(wt['wt-missing'].verdict, 'NEEDS_REVIEW');
  const br = Object.fromEntries(plan.branches.map((b) => [b.name, b.verdict]));
  assert.equal(br['merged-and-gone'], 'DELETE');
  assert.equal(br['gone-not-ancestor'], 'NEEDS_REVIEW');
  assert.equal(br['backup/old'], 'KEEP');
  assert.equal(br['active-remote'], 'KEEP');
  assert.equal(br.main, 'KEEP');
  assert.equal(br['wt-locked'], 'KEEP');
  assert.deepEqual(
    plan.orphanDirs.map((d) => path.basename(d)),
    ['orphan-dir']
  );
});

test('--gc dry-run changes nothing', () => {
  const f = gcFixture();
  const before =
    g(f.work, 'branch', '--format=%(refname:short)') +
    g(f.work, 'worktree', 'list', '--porcelain');
  const res = cli(['--gc', '--repo', f.work]);
  assert.equal(res.status, 0);
  assert.match(res.stdout, /worktree REMOVE\s+.*wt-clean/);
  assert.match(res.stdout, /ORPHAN_DIR \(NEEDS_REVIEW\)/);
  assert.equal(
    g(f.work, 'branch', '--format=%(refname:short)') +
      g(f.work, 'worktree', 'list', '--porcelain'),
    before
  );
  assert.ok(fs.existsSync(f.p('wt-clean')));
});

test('--gc --apply removes only the clean merged worktree and the merged-and-gone branch', () => {
  const f = gcFixture();
  const { out, log } = capture();
  const code = main(['--gc', '--apply', '--repo', f.work], { log });
  assert.equal(code, 0, out.join('\n'));
  assert.equal(
    fs.existsSync(f.p('wt-clean')),
    false,
    'clean merged worktree removed'
  );
  for (const keep of ['wt-locked', 'wt-dirty', 'wt-ahead'])
    assert.ok(fs.existsSync(f.p(keep)), `${keep} kept`);
  assert.ok(fs.existsSync(path.join(f.p('wt-dirty'), 'scratch.txt')));
  assert.ok(
    fs.existsSync(path.join(f.orphan, 'keep.txt')),
    'orphan dir never deleted'
  );
  const branches = g(f.work, 'branch', '--format=%(refname:short)').split(
    /\r?\n/
  );
  assert.equal(branches.includes('merged-and-gone'), false);
  for (const keep of [
    'gone-not-ancestor',
    'backup/old',
    'active-remote',
    'main',
    'wt-locked',
    'wt-dirty',
    'wt-ahead',
    'wt-clean',
  ]) {
    assert.ok(branches.includes(keep), `${keep} kept`);
  }
  const wts = parseWorktreeList(g(f.work, 'worktree', 'list', '--porcelain'));
  assert.ok(
    wts.some((w) => w.locked),
    'locked worktree still locked'
  );
  // The missing worktree is only handled by `git worktree prune` (record of a directory that is gone).
  assert.equal(
    wts.some((w) => path.basename(w.path) === 'wt-missing'),
    false
  );
});

// A clean, merged, unlocked worktree that holds live agent state. The files are gitignored here
// (like .claude/state/checkpoints on the real machines), so `git status` stays clean and `git worktree
// remove` would delete them without complaint.
for (const rel of [
  '.claude/state/checkpoints/latest.md',
  '.claude/state/active-tasks.md',
]) {
  test(`--gc classifies a clean merged worktree holding ${rel} as NEEDS_REVIEW and never removes it`, () => {
    const f = gcFixture();
    fs.appendFileSync(
      path.join(repoInfo(f.work).commonDir, 'info', 'exclude'),
      '\n.claude/state/checkpoints/\n.claude/state/active-tasks.md\n'
    );
    write(f.p('wt-clean'), rel, 'live state\n');
    assert.equal(
      g(f.p('wt-clean'), 'status', '--porcelain').trim(),
      '',
      'fixture: worktree is clean for git'
    );
    const plan = planGc(f.work);
    const wt = plan.worktrees.find((w) => path.basename(w.path) === 'wt-clean');
    assert.equal(wt.verdict, 'NEEDS_REVIEW');
    assert.match(wt.reason, /live agent state/);
    assert.ok(wt.reason.includes(rel), wt.reason);

    const dry = cli(['--gc', '--repo', f.work]);
    assert.match(
      dry.stdout,
      /worktree NEEDS_REVIEW\s+.*wt-clean.*live agent state/
    );
    const check = JSON.parse(
      cli(['--check', '--json', '--repo', f.work]).stdout
    );
    assert.deepEqual(
      check.gc.removeWorktrees.map((w) => path.basename(w)),
      []
    );
    assert.deepEqual(
      check.gc.reviewWorktrees.map((w) => path.basename(w)),
      ['wt-clean']
    );
    assert.ok(check.warnings.some((w) => /NEEDS_REVIEW.*wt-clean/.test(w)));

    const { out, log } = capture();
    assert.equal(
      main(['--gc', '--apply', '--repo', f.work], { log }),
      0,
      out.join('\n')
    );
    assert.ok(fs.existsSync(f.p('wt-clean')), 'worktree kept');
    assert.ok(fs.existsSync(path.join(f.p('wt-clean'), rel)), 'live file kept');
  });
}

test('applyGc re-checks live state: a checkpoint that appears after planning blocks the removal', () => {
  const f = gcFixture();
  const plan = planGc(f.work);
  assert.equal(
    plan.worktrees.find((w) => path.basename(w.path) === 'wt-clean').verdict,
    'REMOVE'
  );
  write(f.p('wt-clean'), '.claude/state/active-tasks.md', 'live\n');
  fs.appendFileSync(
    path.join(repoInfo(f.work).commonDir, 'info', 'exclude'),
    '\n.claude/state/active-tasks.md\n'
  );
  const res = applyGc(f.work, plan, () => {});
  assert.deepEqual(res.removedWorktrees, []);
  assert.match(res.failures.join(), /live agent state appeared/);
  assert.ok(
    fs.existsSync(path.join(f.p('wt-clean'), '.claude/state/active-tasks.md'))
  );
});

test('applyGc never uses force: a worktree that turns dirty after planning is not removed', () => {
  const f = gcFixture();
  const plan = planGc(f.work);
  write(f.p('wt-clean'), 'late.txt', 'late change\n');
  const res = applyGc(f.work, plan, () => {});
  assert.ok(fs.existsSync(path.join(f.p('wt-clean'), 'late.txt')));
  assert.equal(res.removedWorktrees.length, 0);
  assert.ok(res.failures.some((m) => m.includes('wt-clean')));
});

test('a branch is deleted only after its merged worktree is gone (not while checked out)', () => {
  const r = mkRepos();
  const wt = path.join(r.tmp, 'wt-both');
  g(r.work, 'worktree', 'add', '-q', '-b', 'both', wt);
  g(r.work, 'push', '-q', 'origin', 'both');
  g(r.work, 'branch', '--set-upstream-to=origin/both', 'both');
  g(r.origin, 'branch', '-q', '-D', 'both');
  g(r.work, 'fetch', '-q', '--prune', 'origin');
  const keepAll = planGc(r.work);
  assert.equal(keepAll.worktrees[0].verdict, 'REMOVE');
  assert.equal(
    keepAll.branches.find((b) => b.name === 'both').verdict,
    'DELETE'
  );
  const res = applyGc(r.work, keepAll, () => {});
  assert.deepEqual(
    [res.removedWorktrees.length, res.deletedBranches],
    [1, ['both']]
  );
});

// ------------------------------------------------------------------ --sync

test('--sync fast-forwards a clean, non-colliding main and keeps unrelated local files', () => {
  const r = mkRepos();
  write(r.work, 'local-notes.txt', 'mine\n');
  pushFromOther(r, 'docs/new.md', 'incoming\n');
  const before = g(r.work, 'rev-parse', 'HEAD');
  const dry = syncMain(r.work, { headGuard: ALIGNED });
  assert.equal(dry.ok, true);
  assert.equal(
    g(r.work, 'rev-parse', 'HEAD'),
    before,
    'dry-run does not fetch or merge'
  );
  const res = syncMain(r.work, {
    apply: true,
    headGuard: ALIGNED,
    log: () => {},
  });
  assert.equal(res.ok, true, res.stops.join('\n'));
  assert.equal(res.moved, true);
  assert.equal(
    g(r.work, 'rev-parse', 'HEAD'),
    g(r.work, 'rev-parse', 'origin/main')
  );
  assert.ok(fs.existsSync(path.join(r.work, 'docs', 'new.md')));
  assert.equal(
    fs.readFileSync(path.join(r.work, 'local-notes.txt'), 'utf8'),
    'mine\n'
  );
});

test('--sync dry-run reports a fast-forward from the last fetched origin/main without moving HEAD', () => {
  const r = mkRepos();
  pushFromOther(r, 'docs/new.md', 'incoming\n');
  g(r.work, 'fetch', '-q', 'origin');
  const before = g(r.work, 'rev-parse', 'HEAD');
  const dry = syncMain(r.work, { headGuard: ALIGNED });
  assert.equal(dry.behind, 1);
  assert.match(dry.notes.join('\n'), /would fast-forward 1 commit/);
  assert.equal(g(r.work, 'rev-parse', 'HEAD'), before);
});

test('--sync STOPs on a dirty collision and leaves every file alone', () => {
  const r = mkRepos();
  pushFromOther(r, 'README.md', 'incoming change\n');
  write(r.work, 'README.md', 'my local edit\n');
  const before = g(r.work, 'rev-parse', 'HEAD');
  const res = syncMain(r.work, { apply: true, headGuard: ALIGNED });
  assert.equal(res.ok, false);
  assert.deepEqual(res.collisions, ['README.md']);
  assert.match(res.stops.join('\n'), /collides: README\.md/);
  assert.equal(g(r.work, 'rev-parse', 'HEAD'), before);
  assert.equal(
    fs.readFileSync(path.join(r.work, 'README.md'), 'utf8'),
    'my local edit\n'
  );
});

test('--sync STOPs when an untracked local file collides with an incoming new file', () => {
  const r = mkRepos();
  pushFromOther(r, 'notes/plan.md', 'incoming\n');
  write(r.work, 'notes/plan.md', 'local untracked\n');
  const res = syncMain(r.work, { apply: true, headGuard: ALIGNED });
  assert.equal(res.ok, false);
  assert.deepEqual(res.collisions, ['notes/plan.md']);
  assert.equal(
    fs.readFileSync(path.join(r.work, 'notes', 'plan.md'), 'utf8'),
    'local untracked\n'
  );
});

test('--sync STOPs on a diverged main', () => {
  const r = mkRepos();
  write(r.work, 'local-commit.txt', 'x\n');
  commitAll(r.work, 'local only');
  pushFromOther(r, 'remote.txt', 'y\n');
  const before = g(r.work, 'rev-parse', 'HEAD');
  const res = syncMain(r.work, { apply: true, headGuard: ALIGNED });
  assert.equal(res.ok, false);
  assert.match(res.stops.join('\n'), /diverged/);
  assert.equal(g(r.work, 'rev-parse', 'HEAD'), before);
});

test('--sync refuses inside a linked worktree', () => {
  const r = mkRepos();
  const wt = path.join(r.tmp, 'wt-sync');
  g(r.work, 'worktree', 'add', '-q', '-b', 'side', wt);
  assert.match(
    syncMain(wt, { apply: true, headGuard: ALIGNED }).stops.join(),
    /linked worktree/
  );
});

test('--sync refuses on a branch other than main', () => {
  const r = mkRepos();
  g(r.work, 'checkout', '-q', '-b', 'topic');
  assert.match(
    syncMain(r.work, { apply: true, headGuard: ALIGNED }).stops.join(),
    /not main/
  );
});

test('--sync refuses while a merge is in progress', () => {
  const r = mkRepos();
  fs.writeFileSync(
    path.join(repoInfo(r.work).gitDir, 'MERGE_HEAD'),
    `${g(r.work, 'rev-parse', 'HEAD')}\n`
  );
  assert.match(
    syncMain(r.work, { apply: true, headGuard: ALIGNED }).stops.join(),
    /in progress.*MERGE_HEAD/
  );
});

test('--sync refuses for every blocked head-guard verdict and accepts the others', () => {
  const r = mkRepos();
  pushFromOther(r, 'x.txt', 'x\n');
  for (const verdict of HEAD_GUARD_BLOCKED) {
    const before = g(r.work, 'rev-parse', 'origin/main');
    const res = syncMain(r.work, { apply: true, headGuard: () => verdict });
    assert.equal(res.ok, false, verdict);
    assert.match(res.stops.join(), new RegExp(verdict));
    assert.equal(
      g(r.work, 'rev-parse', 'origin/main'),
      before,
      'refused before any fetch'
    );
  }
  assert.equal(
    syncMain(r.work, { apply: true, headGuard: () => 'AHEAD', log: () => {} })
      .ok,
    true
  );
});

test('--sync prints the computer 2 realign reminder when HEAD moves on computer 1', () => {
  const r = mkRepos();
  fs.writeFileSync(
    path.join(repoInfo(r.work).commonDir, 'realign-computer-id'),
    '1\n'
  );
  pushFromOther(r, 'x.txt', 'x\n');
  const res = syncMain(r.work, {
    apply: true,
    headGuard: ALIGNED,
    log: () => {},
  });
  const text = res.notes.join('\n');
  assert.match(text, /INPUTS-from-computer-1\.md/);
  assert.match(text, /Computer 2 must realign/);
  assert.match(text, /do NOT run --sync on computer 2/);
});

test('--sync apply from the CLI aborts the remaining steps when the sync is refused', () => {
  const r = mkRepos();
  g(r.work, 'checkout', '-q', '-b', 'topic');
  const { out, log } = capture();
  assert.equal(
    main(['--apply', '--repo', r.work], { log, deps: { headGuard: ALIGNED } }),
    1
  );
  assert.match(out.join('\n'), /aborting the remaining steps/);
  assert.doesNotMatch(out.join('\n'), /== GC|== DEPS/);
});

// ------------------------------------------------------------------ --deps

function recorder(failOn = null) {
  const calls = [];
  const runner = (cmd, args) => {
    const line = `${cmd} ${args.join(' ')}`;
    calls.push(line);
    return { status: failOn && line.includes(failOn) ? 1 : 0 };
  };
  return { calls, runner };
}

function stampedRepo() {
  const r = mkRepos();
  fakeNodeModules(r.work);
  assert.equal(stampCurrent(r.work).ok, true);
  return r;
}

const statusOf = (r) =>
  Object.fromEntries(
    depsStatus(r.work, repoInfo(r.work).commonDir).map((s) => [
      s.name,
      s.status,
    ])
  );

test('deps status separates lockfile/manifest changes from schema-only changes', () => {
  const r = stampedRepo();
  assert.deepEqual(Object.values(statusOf(r)), [
    'CLEAN',
    'CLEAN',
    'CLEAN',
    'CLEAN',
  ]);
  write(r.work, 'money-service/package.json', 'bumped\n');
  write(r.work, 'operation-service/prisma/schema.prisma', 'new model\n');
  write(r.work, 'packages/types/package.json', 'types changed\n');
  assert.deepEqual(statusOf(r), {
    root: 'INSTALL',
    'money-service': 'INSTALL',
    'operation-service': 'SCHEMA',
    'railway-gateway': 'CLEAN',
  });
});

test('deps lockfile change runs npm ci THEN an explicit prisma:generate and stamps', () => {
  const r = stampedRepo();
  write(r.work, 'money-service/package-lock.json', 'new lock\n');
  const { calls, runner } = recorder();
  const res = runDeps(r.work, { apply: true, runner, log: () => {} });
  assert.equal(res.ok, true);
  assert.deepEqual(calls, [
    'npm --prefix money-service ci',
    'npm --prefix money-service run prisma:generate',
  ]);
  assert.equal(statusOf(r)['money-service'], 'CLEAN');
});

test('deps schema-only change runs prisma:generate only', () => {
  const r = stampedRepo();
  write(r.work, 'railway-gateway/prisma/schema.prisma', 'new model\n');
  const { calls, runner } = recorder();
  assert.equal(
    runDeps(r.work, { apply: true, runner, log: () => {} }).ok,
    true
  );
  assert.deepEqual(calls, ['npm --prefix railway-gateway run prisma:generate']);
  assert.equal(statusOf(r)['railway-gateway'], 'CLEAN');
});

test('deps does NOT stamp when the generate step fails, and stops before it when ci fails', () => {
  const r = stampedRepo();
  write(r.work, 'money-service/package-lock.json', 'new lock\n');
  let rec = recorder('prisma:generate');
  let res = runDeps(r.work, { apply: true, runner: rec.runner, log: () => {} });
  assert.equal(res.ok, false);
  assert.equal(rec.calls.length, 2);
  assert.equal(statusOf(r)['money-service'], 'INSTALL', 'still drifted');
  rec = recorder(' ci');
  res = runDeps(r.work, { apply: true, runner: rec.runner, log: () => {} });
  assert.equal(res.ok, false);
  assert.deepEqual(rec.calls, ['npm --prefix money-service ci']);
  assert.equal(statusOf(r)['money-service'], 'INSTALL');
});

test('deps stamps per package: a failing package does not block or unstamp the others', () => {
  const r = stampedRepo();
  write(r.work, 'money-service/package-lock.json', 'new lock\n');
  write(r.work, 'operation-service/package-lock.json', 'new lock\n');
  const rec = recorder('--prefix money-service ci');
  const res = runDeps(r.work, {
    apply: true,
    runner: rec.runner,
    log: () => {},
  });
  assert.equal(res.ok, false);
  assert.deepEqual(statusOf(r), {
    root: 'CLEAN',
    'money-service': 'INSTALL',
    'operation-service': 'CLEAN',
    'railway-gateway': 'CLEAN',
  });
});

test('deps root install needs pnpm 10 and uses the frozen lockfile', () => {
  const r = stampedRepo();
  write(r.work, 'pnpm-lock.yaml', 'new lock\n');
  let rec = recorder();
  let res = runDeps(r.work, {
    apply: true,
    runner: rec.runner,
    pnpmVersion: () => '12.15.0',
    log: () => {},
  });
  assert.equal(res.ok, false);
  assert.deepEqual(rec.calls, []);
  assert.match(res.errors.join(), /pnpm 10 is required \(found 12\.15\.0\)/);
  rec = recorder();
  res = runDeps(r.work, {
    apply: true,
    runner: rec.runner,
    pnpmVersion: () => '10.34.9',
    log: () => {},
  });
  assert.equal(res.ok, true);
  assert.deepEqual(rec.calls, ROOT_INSTALL_CALLS);
});

const ROOT_INSTALL_CALLS = [
  'pnpm install --frozen-lockfile',
  'pnpm run prisma:generate',
  'pnpm --filter @trading-alerts/types run build',
];

test('deps root install runs prisma:generate and the types build explicitly after the frozen install, then stamps', () => {
  // ignore-scripts=true in a user .npmrc makes pnpm skip the root postinstall.
  const r = stampedRepo();
  write(r.work, 'pnpm-lock.yaml', 'new lock\n');
  const rec = recorder();
  const res = runDeps(r.work, {
    apply: true,
    runner: rec.runner,
    pnpmVersion: () => '10.34.9',
    log: () => {},
  });
  assert.equal(res.ok, true);
  assert.deepEqual(rec.calls, ROOT_INSTALL_CALLS);
  assert.equal(statusOf(r).root, 'CLEAN');
});

test('deps root does NOT stamp when any step of its install sequence fails, and stops there', () => {
  const r = stampedRepo();
  write(r.work, 'pnpm-lock.yaml', 'new lock\n');
  for (const [failOn, ran] of [
    ['install --frozen-lockfile', 1],
    ['run prisma:generate', 2],
    ['@trading-alerts/types run build', 3],
  ]) {
    const rec = recorder(failOn);
    const res = runDeps(r.work, {
      apply: true,
      runner: rec.runner,
      pnpmVersion: () => '10.34.9',
      log: () => {},
    });
    assert.equal(res.ok, false, failOn);
    assert.deepEqual(rec.calls, ROOT_INSTALL_CALLS.slice(0, ran), failOn);
    assert.equal(statusOf(r).root, 'INSTALL', `${failOn}: still drifted`);
    assert.match(res.errors.join(), /root: .*\(not stamped\)/);
  }
});

test('deps dry-run and UNSTAMPED never run a command', () => {
  const r = stampedRepo();
  write(r.work, 'money-service/package-lock.json', 'new lock\n');
  const dry = recorder();
  runDeps(r.work, { apply: false, runner: dry.runner });
  assert.deepEqual(dry.calls, []);
  const fresh = mkRepos();
  const rec = recorder();
  const res = runDeps(fresh.work, {
    apply: true,
    runner: rec.runner,
    log: () => {},
  });
  assert.deepEqual(rec.calls, []);
  assert.ok(
    res.packages.every(
      (p) => p.status === 'UNSTAMPED' && /never auto-installed/.test(p.note)
    )
  );
});

test('--stamp-current refuses on drift or without node_modules, --force overrides drift only', () => {
  const r = mkRepos();
  assert.equal(stampCurrent(r.work).stamped.length, 0, 'no node_modules');
  fakeNodeModules(r.work);
  assert.deepEqual(stampCurrent(r.work, { only: ['root'] }).stamped, ['root']);
  write(r.work, 'pnpm-lock.yaml', 'new lock\n');
  const refused = stampCurrent(r.work, { only: ['root'] });
  assert.equal(refused.ok, false);
  assert.match(refused.skipped.join(), /drift/);
  assert.deepEqual(
    stampCurrent(r.work, { only: ['root'], force: true }).stamped,
    ['root']
  );
  assert.equal(statusOf(r).root, 'CLEAN');
});

test('state.json lives in the git common dir, also when resolved from a linked worktree', () => {
  const r = mkRepos();
  const wt = path.join(r.tmp, 'wt-state');
  g(r.work, 'worktree', 'add', '-q', '-b', 'state-wt', wt);
  const main_ = repoInfo(r.work);
  const linked = repoInfo(wt);
  assert.equal(linked.linked, true);
  assert.equal(statePath(linked.commonDir), statePath(main_.commonDir));
  assert.match(
    statePath(main_.commonDir).replace(/\\/g, '/'),
    /\/\.git\/deps-sync\/state\.json$/
  );
  assert.equal(
    collectCheck(wt).deps.length,
    0,
    'deps are skipped in a linked worktree'
  );
});

// ------------------------------------------------------------------ hook installer

function mkHome(settings) {
  const home = mkTmp('syncmain-home-');
  if (settings !== undefined)
    write(home, '.claude/settings.json', JSON.stringify(settings, null, 2));
  return home;
}
const readSettings = (home) =>
  JSON.parse(
    fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8')
  );
const backups = (home) =>
  fs
    .readdirSync(path.join(home, '.claude'))
    .filter((n) => n.includes('.before-sync-main-'));
const installer = (home, flag) =>
  spawnSync(process.execPath, [INSTALLER, flag, '--home', home], {
    encoding: 'utf8',
  });

const EXISTING = {
  model: 'sonnet',
  permissions: { allow: ['Bash(git status)'] },
  hooks: {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [
          {
            type: 'command',
            command: 'node "x/head-guard/head-guard.mjs" --claude',
          },
        ],
      },
    ],
    SessionStart: [
      {
        matcher: '',
        hooks: [{ type: 'command', command: 'echo other-session-hook' }],
      },
    ],
  },
};

test('installer --show is read-only and --install backs up, adds one entry, keeps everything else', () => {
  const home = mkHome(structuredClone(EXISTING));
  const file = path.join(home, '.claude', 'settings.json');
  const original = fs.readFileSync(file, 'utf8');
  const show = installer(home, '--show');
  assert.equal(show.status, 0);
  assert.match(show.stdout, /SessionStart entries for sync-main: 0/);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.equal(backups(home).length, 0);

  const inst = installer(home, '--install');
  assert.equal(inst.status, 0, inst.stderr);
  const after = readSettings(home);
  assert.equal(backups(home).length, 1);
  assert.equal(
    fs.readFileSync(path.join(home, '.claude', backups(home)[0]), 'utf8'),
    original
  );
  assert.deepEqual(after.permissions, EXISTING.permissions);
  assert.equal(after.model, 'sonnet');
  assert.deepEqual(after.hooks.PreToolUse, EXISTING.hooks.PreToolUse);
  assert.deepEqual(after.hooks.SessionStart[0], EXISTING.hooks.SessionStart[0]);
  assert.equal(after.hooks.SessionStart.length, 2);
  assert.equal(after.hooks.SessionStart[1].hooks[0].command, hookCommand());
  assert.match(hookCommand(), /sync-main\.mjs" --check$/);
});

test('installer --install is idempotent (no second entry, no extra backup)', () => {
  const home = mkHome(structuredClone(EXISTING));
  installer(home, '--install');
  const once = fs.readFileSync(
    path.join(home, '.claude', 'settings.json'),
    'utf8'
  );
  const again = installer(home, '--install');
  assert.match(again.stdout, /settings: unchanged/);
  assert.equal(
    fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'),
    once
  );
  assert.equal(backups(home).length, 1);
  assert.equal(readSettings(home).hooks.SessionStart.length, 2);
});

test('installer --remove takes only its own entry away and keeps a backup per write', () => {
  const home = mkHome(structuredClone(EXISTING));
  installer(home, '--install');
  const rm = installer(home, '--remove');
  assert.equal(rm.status, 0);
  assert.deepEqual(readSettings(home), EXISTING);
  assert.equal(
    backups(home).length,
    2,
    'the install backup is not overwritten by the remove backup'
  );
  assert.match(installer(home, '--remove').stdout, /settings: unchanged/);
});

test('installer creates settings.json when missing and removes empty hook containers on --remove', () => {
  const home = mkHome();
  assert.equal(installer(home, '--install').status, 0);
  assert.equal(backups(home).length, 0, 'nothing to back up');
  assert.equal(readSettings(home).hooks.SessionStart.length, 1);
  installer(home, '--remove');
  assert.deepEqual(readSettings(home), {});
});

test('installer refuses invalid JSON without touching the file', () => {
  const home = mkTmp('syncmain-home-');
  write(home, '.claude/settings.json', '{ not json');
  const r = installer(home, '--install');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not valid JSON/);
  assert.equal(
    fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'),
    '{ not json'
  );
  assert.equal(backups(home).length, 0);
});

test('installer pure helpers keep foreign groups that share a group with our hook', () => {
  const shared = {
    hooks: {
      SessionStart: [
        {
          matcher: '',
          hooks: [{ command: 'echo keep' }, { command: hookCommand() }],
        },
      ],
    },
  };
  assert.deepEqual(withoutHook(shared).hooks.SessionStart[0].hooks, [
    { command: 'echo keep' },
  ]);
  assert.equal(withHook(shared).hooks.SessionStart.length, 2);
  assert.equal(
    installerMain(['--bogus'], () => {}),
    1
  );
});
